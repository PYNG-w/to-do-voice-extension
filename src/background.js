/**
 * background.js — MV3 service worker (ES module).
 *
 * Jobs:
 *  1. The toolbar icon opens the popup (manifest default_popup); the popup asks
 *     this worker to open/focus the full board, optionally on its Settings.
 *  2. Alt+Shift+P → open the side panel and ask it to start recording.
 *  3. Context menus: "Add to Pyng" on selected text; "Open Pyng side panel" on the icon.
 *  4. Reminders: alarm → notification with "Mark done" / "Snooze 10 min";
 *     missed-reminder catch-up after Chrome was closed; optional morning summary.
 *  5. Toolbar badge: open tasks today, red when anything is overdue.
 *  6. On install → welcome page + menus; on install/startup → rebuild alarms.
 *  7. Messages from pages: open the app tab / welcome page.
 *
 * Imports only DOM-free modules (storage, tasks, parser, providers, reminders).
 */

import {
  getTasks,
  getSettings,
  requestQuickCapture,
  onTasksChanged,
  onSettingsChanged,
  getLastSeen,
  saveLastSeen,
} from "./storage.js";
import { addFromText, setTaskStatus, snoozeTask } from "./tasks.js";
import {
  rebuildReminders,
  taskIdFromAlarm,
  taskTimestamp,
  missedReminders,
  scheduleMorningSummary,
  MORNING_ALARM,
} from "./reminders.js";
import { tasksInView, viewCounts } from "./format.js";
import { formatTime } from "./time.js";

const APP_URL = chrome.runtime.getURL("src/app.html");
const WELCOME_URL = chrome.runtime.getURL("src/welcome.html");
const ICON_URL = chrome.runtime.getURL("icons/icon128.png");

const MENU_ADD = "add-to-pyng";
const MENU_PANEL = "open-side-panel";
const COMMAND_QUICK = "open-quick-capture";
const TICK_ALARM = "pyng-tick"; // every minute: badge + "last seen"
const LATE_MS = 2 * 60 * 1000; // an alarm this late, or a gap this long, means Chrome wasn't running
const SNOOZE_MIN = 10;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/**
 * Focus an already-open extension page, or open it in a new tab.
 * `hash` (e.g. "#settings") is applied to the page either way.
 */
// runtime.getContexts finds our own pages without needing the "tabs" permission.
async function openOrFocus(url, hash = "") {
  let existing = null;
  try {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
    existing = contexts.find((c) => c.tabId >= 0 && c.documentUrl?.split("#")[0] === url) || null;
  } catch {
    existing = null; // older Chrome: just open a new tab
  }
  if (existing) {
    // Changing only the hash doesn't reload the page; it fires "hashchange".
    await chrome.tabs.update(existing.tabId, hash ? { active: true, url: url + hash } : { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: url + hash });
  }
}

const openApp = ({ settings = false } = {}) => openOrFocus(APP_URL, settings ? "#settings" : "");

/**
 * Open the side panel for a window. MUST be called synchronously from a
 * user-gesture listener (no await before it), or Chrome rejects it.
 */
function openSidePanel(windowId) {
  chrome.sidePanel
    .open({ windowId: windowId ?? chrome.windows.WINDOW_ID_CURRENT })
    .catch((err) => console.warn("Pyng: couldn't open side panel:", err?.message));
}

function notify(id, title, message, extra = {}) {
  chrome.notifications.create(id, { type: "basic", iconUrl: ICON_URL, title, message, priority: 1, ...extra });
}

/** Open the toolbar popup if Chrome allows it here, otherwise the board. */
async function openPopupOrApp() {
  try {
    if (!chrome.action.openPopup) throw new Error("no openPopup");
    await chrome.action.openPopup();
  } catch {
    await openApp();
  }
}

/* ------------------------------------------------------------------ */
/* 2. Keyboard shortcut → side panel + start recording                 */
/* ------------------------------------------------------------------ */
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== COMMAND_QUICK) return;
  openSidePanel(tab?.windowId); // synchronous: keeps the user gesture
  requestQuickCapture(); // the panel picks this up on load or via onChanged
});

/* ------------------------------------------------------------------ */
/* 3. Context menus                                                    */
/* ------------------------------------------------------------------ */
function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_ADD, title: "Add to Pyng", contexts: ["selection"] });
    chrome.contextMenus.create({ id: MENU_PANEL, title: "Open Pyng side panel", contexts: ["action"] });
  });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_PANEL) {
    openSidePanel(tab?.windowId); // synchronous: keeps the user gesture
    return;
  }
  if (info.menuItemId === MENU_ADD) addSelection(info.selectionText);
});

/** Parse selected text (AI or plain) and confirm with a notification. */
async function addSelection(selectionText) {
  const text = String(selectionText || "").trim().slice(0, 2000);
  if (!text) return;
  const id = "added-" + Date.now();
  try {
    const settings = await getSettings();
    const { tasks, error } = await addFromText(text, settings);
    const titles = tasks.map((t) => t.title);
    const shown = titles.slice(0, 3).join(" · ") + (titles.length > 3 ? ` (+${titles.length - 3} more)` : "");
    notify(
      id,
      error ? "Added to Pyng (as a plain task)" : "Added to Pyng",
      `Added: ${shown}` + (error ? `\n${error.message}` : "")
    );
  } catch (err) {
    notify(id, "Pyng couldn't add that", err?.message || "Unknown error");
  }
}

/* ------------------------------------------------------------------ */
/* 4. Reminders                                                        */
/* ------------------------------------------------------------------ */

/*
 * Missed reminders. lastSeenAt is saved every minute while Chrome runs. If
 * the gap since then is longer than LATE_MS, Chrome (or the computer) was
 * off: show ONE notification for every reminder that fell into the gap, and
 * skip those reminders' own late alarms (coveredUntil).
 */
let coveredUntil = 0;
let checking = null;

function checkMissed() {
  checking ||= runMissedCheck().finally(() => (checking = null));
  return checking;
}

async function runMissedCheck() {
  const now = Date.now();
  const last = await getLastSeen();
  await saveLastSeen(now);
  if (!last || now - last <= LATE_MS) return;
  coveredUntil = now;
  const [tasks, settings] = await Promise.all([getTasks(), getSettings()]);
  const missed = missedReminders(tasks, settings, last, now);
  if (!missed.length) return;
  const titles = missed.map((t) => t.title);
  const shown = titles.slice(0, 3).join(" · ") + (titles.length > 3 ? ` (+${titles.length - 3} more)` : "");
  notify(`missed-${now}`, `You missed ${missed.length} reminder${missed.length === 1 ? "" : "s"}`, shown, { priority: 2 });
}

async function showTaskReminder(alarm, id) {
  await checkMissed();
  if (alarm.scheduledTime <= coveredUntil || Date.now() - alarm.scheduledTime > LATE_MS) return; // in the catch-up
  const [tasks, settings] = await Promise.all([getTasks(), getSettings()]);
  const task = tasks.find((t) => t.id === id);
  if (!task || task.status === "done") return;

  const at = taskTimestamp(task);
  const minsLeft = at ? Math.round((at - Date.now()) / 60000) : 0;
  const time = task.time ? formatTime(task.time, settings) : "";
  const when = minsLeft >= 1 ? `in ${minsLeft} min${time ? ` (${time})` : ""}` : time;
  notify(alarm.name, "Pyng reminder", task.title + (when ? ` · ${when}` : ""), {
    priority: 2,
    buttons: [{ title: "Mark done" }, { title: `Snooze ${SNOOZE_MIN} min` }],
  });
}

async function showMorningSummary(alarm) {
  if (Date.now() - alarm.scheduledTime > 2 * 60 * 60 * 1000) return; // way too late to be a morning summary
  const [tasks, settings] = await Promise.all([getTasks(), getSettings()]);
  const open = tasksInView(tasks, "today").filter((t) => t.status !== "done");
  if (!open.length) return;
  const first = open.find((t) => t.time);
  notify(
    `morning-${Date.now()}`,
    "Your day in Pyng",
    `${open.length} task${open.length === 1 ? "" : "s"} today` + (first ? ` · first at ${formatTime(first.time, settings)}` : "")
  );
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === TICK_ALARM) {
    await checkMissed();
    await updateBadge();
    return;
  }
  if (alarm.name === MORNING_ALARM) return showMorningSummary(alarm);
  const id = taskIdFromAlarm(alarm.name);
  if (id) await showTaskReminder(alarm, id);
});

// Reminder buttons: 0 = Mark done, 1 = Snooze.
chrome.notifications.onButtonClicked.addListener(async (notifId, index) => {
  const id = taskIdFromAlarm(notifId);
  chrome.notifications.clear(notifId);
  if (!id) return;
  if (index === 0) await setTaskStatus(id, "done");
  if (index === 1) await snoozeTask(id, SNOOZE_MIN);
});

// Clicking a notification's body opens the popup (or the board if Chrome won't).
chrome.notifications.onClicked.addListener((notifId) => {
  chrome.notifications.clear(notifId);
  openPopupOrApp();
});

/* ------------------------------------------------------------------ */
/* 5. Toolbar badge                                                    */
/* ------------------------------------------------------------------ */
const BADGE_RED = "#DC2626";
const BADGE_GREY = "#3A3A42";

async function updateBadge(tasks) {
  const counts = viewCounts(tasks || (await getTasks()));
  const overdue = counts.overdue > 0;
  // Open tasks today; "!" if nothing is left today but something earlier is overdue.
  const text = counts.today ? String(counts.today) : overdue ? "!" : "";
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: overdue ? BADGE_RED : BADGE_GREY });
  await chrome.action.setBadgeTextColor?.({ color: "#FFFFFF" });
}

async function ensureTick() {
  if (!(await chrome.alarms.get(TICK_ALARM))) await chrome.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
}

onTasksChanged((tasks) => updateBadge(tasks));

onSettingsChanged((next, prev) => {
  if (next.remindBefore !== prev.remindBefore) rebuildReminders();
  if (next.morningSummary !== prev.morningSummary || next.morningTime !== prev.morningTime) {
    scheduleMorningSummary(next);
  }
});

/* ------------------------------------------------------------------ */
/* 6. Install / startup                                                */
/* ------------------------------------------------------------------ */
async function boot() {
  await checkMissed(); // before anything else updates "last seen"
  await Promise.all([rebuildReminders(), getSettings().then(scheduleMorningSummary), ensureTick(), updateBadge()]);
}

chrome.runtime.onInstalled.addListener((details) => {
  createMenus();
  boot();
  if (details.reason === "install") chrome.tabs.create({ url: WELCOME_URL });
});
chrome.runtime.onStartup.addListener(boot);

/* ------------------------------------------------------------------ */
/* 7. Messages from extension pages                                    */
/* ------------------------------------------------------------------ */
chrome.runtime.onMessage.addListener((msg, sender) => {
  // Only accept messages from our own pages.
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === "open-app") openApp({ settings: msg.settings === true });
  if (msg?.type === "open-welcome") openOrFocus(WELCOME_URL);
});
