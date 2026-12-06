/**
 * background.js — MV3 service worker (ES module).
 *
 * Jobs:
 *  1. The toolbar icon opens the popup (manifest default_popup); the popup asks
 *     this worker to open/focus the full board, optionally on its Settings.
 *  2. Alt+Shift+P → open the side panel and ask it to start recording.
 *  3. Context menus: "Add to Pyng" on selected text; "Open Pyng side panel" on the icon.
 *  4. Reminders: alarm → notification (stays until handled) with "Mark done" /
 *     "Snooze <10 min|30 min|1 hour>"; missed-reminder catch-up after Chrome was
 *     closed; optional morning summary.
 *     Sounds: reminders are silent notifications plus Pyng's own tone, played
 *     in an offscreen document (workers have no audio); optional re-ring every
 *     30 s (max 3) until the user responds.
 *  5. Toolbar badge: open tasks today, red when anything is overdue.
 *  6. On install → welcome page + menus; on install/update/startup → migrate
 *     tasks (per-task reminders) and rebuild alarms.
 *  7. Messages from pages: open the app tab / welcome page; send a test reminder.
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
  migrateSettings,
} from "./storage.js";
import { addFromText, setTaskStatus, snoozeFor, markReminded, migrateTasks } from "./tasks.js";
import {
  rebuildReminders,
  alarmName,
  taskIdFromAlarm,
  taskTimestamp,
  missedReminders,
  scheduleMorningSummary,
  MORNING_ALARM,
} from "./reminders.js";
import { tasksInView, viewCounts } from "./format.js";
import { formatTime, moment } from "./time.js";
import { TONE_NAMES } from "./sounds.js";

const APP_URL = chrome.runtime.getURL("src/app.html");
const WELCOME_URL = chrome.runtime.getURL("src/welcome.html");
// Absolute chrome-extension:// URLs: a relative path here would resolve against
// src/ (this worker's folder), and Chrome rejects a notification whose icon can't load.
const ICON_URL = chrome.runtime.getURL("icons/icon128.png");
const OFFSCREEN_URL = chrome.runtime.getURL("src/offscreen.html");

const MENU_ADD = "add-to-pyng";
const MENU_PANEL = "open-side-panel";
const COMMAND_QUICK = "open-quick-capture";
const TICK_ALARM = "pyng-tick"; // every minute: badge + "last seen"
const LATE_MS = 2 * 60 * 1000; // an alarm this late, or a gap this long, means Chrome wasn't running
const SNOOZE_LABEL = { 10: "10 min", 30: "30 min", 60: "1 hour" };
const snoozeMinutes = (settings) => (SNOOZE_LABEL[settings?.notifSnooze] ? Number(settings.notifSnooze) : 10);
const RING_PREFIX = "pyng-ring:"; // pyng-ring:<taskId>:<n> — "keep ringing" repeats
const RING_EVERY_MS = 30 * 1000;
const RING_MAX = 3;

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

/**
 * Show a notification. Never throws: a failure is logged (and returned) so a
 * bad notification can't fail silently or break the caller.
 * Returns { ok: true, id } or { ok: false, error }.
 */
async function notify(id, title, message, extra = {}) {
  const options = { type: "basic", iconUrl: ICON_URL, title, message, priority: 1, ...extra };
  try {
    return { ok: true, id: await chrome.notifications.create(id, options) };
  } catch (err) {
    const error = err?.message || String(err);
    console.error(`Pyng: notification "${id}" ("${title}") failed: ${error}. iconUrl=${options.iconUrl}`);
    return { ok: false, error };
  }
}

/** A task reminder: stays on screen until handled, with Mark done / Snooze buttons. */
function notifyReminder(id, message, settings) {
  return notify(id, "Pyng reminder", message, {
    priority: 2,
    silent: true, // Pyng plays its own sound (playSound)
    requireInteraction: true, // stays on screen until Mark done / Snooze / dismiss
    buttons: [{ title: "Mark done" }, { title: `Snooze ${SNOOZE_LABEL[snoozeMinutes(settings)]}` }],
  });
}

/* ------------------------------ Sound ------------------------------ */
let creatingOffscreen = null;
let playing = 0;

/** Open the offscreen audio page, or reuse it if it's already open. */
async function ensureOffscreen() {
  const open = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [OFFSCREEN_URL] });
  if (open.length) return;
  creatingOffscreen ||= chrome.offscreen
    .createDocument({ url: OFFSCREEN_URL, reasons: ["AUDIO_PLAYBACK"], justification: "Play Pyng reminder sounds" })
    .finally(() => (creatingOffscreen = null));
  await creatingOffscreen;
}

/**
 * Play the chosen reminder tone (Settings → Sound), then close the offscreen
 * page once nothing else is playing. Never throws.
 */
async function playSound(settings) {
  if (settings.sound === false) return;
  playing++;
  try {
    await ensureOffscreen();
    await chrome.runtime.sendMessage({ target: "offscreen", type: "play-tone", tone: settings.soundTone, volume: settings.soundVolume });
  } catch (err) {
    console.warn("Pyng: couldn't play the reminder sound:", err?.message || err);
  } finally {
    if (--playing === 0) chrome.offscreen.closeDocument().catch(() => {});
  }
}

/* "Keep ringing until I respond": ring again every 30 s, at most 3 times. */
function scheduleRing(taskId, n) {
  return chrome.alarms.create(`${RING_PREFIX}${taskId}:${n}`, { when: Date.now() + RING_EVERY_MS });
}

/** Stop re-ringing for a task (Mark done, Snooze, closed, done elsewhere, deleted). */
async function stopRinging(taskId) {
  const all = await chrome.alarms.getAll();
  await Promise.all(all.filter((a) => a.name.startsWith(`${RING_PREFIX}${taskId}:`)).map((a) => chrome.alarms.clear(a.name)));
}

async function ringAgain(ringName) {
  const [, taskId, n] = /^pyng-ring:(.+):(\d+)$/.exec(ringName) || [];
  if (!taskId) return;
  const [tasks, settings, shown] = await Promise.all([
    getTasks(),
    getSettings(),
    new Promise((resolve) => chrome.notifications.getAll((all) => resolve(all || {}))),
  ]);
  const task = tasks.find((t) => t.id === taskId);
  // Only while the notification is still up and nothing has been done about it.
  if (!task || task.status === "done" || !shown[alarmName(taskId)] || !settings.keepRinging) return;
  await playSound(settings);
  if (Number(n) < RING_MAX) await scheduleRing(taskId, Number(n) + 1);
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
  await markReminded(missed.map((t) => t.id)); // they won't ring again at the task's time
  const titles = missed.map((t) => t.title);
  const shown = titles.slice(0, 3).join(" · ") + (titles.length > 3 ? ` (+${titles.length - 3} more)` : "");
  const result = await notify(`missed-${now}`, `You missed ${missed.length} reminder${missed.length === 1 ? "" : "s"}`, shown, { priority: 2, silent: true });
  if (result.ok) await playSound(settings);
}

async function showTaskReminder(alarm, id) {
  await checkMissed();
  if (alarm.scheduledTime <= coveredUntil || Date.now() - alarm.scheduledTime > LATE_MS) return; // in the catch-up
  const [tasks, settings] = await Promise.all([getTasks(), getSettings()]);
  const task = tasks.find((t) => t.id === id);
  if (!task || task.status === "done") return;
  await markReminded([id]);

  // "in 10 min (7:00 AM)", "at 7:00 AM", "was due 6:00 AM" or "was due Yesterday 6:00 PM".
  const at = taskTimestamp(task);
  const now = Date.now();
  const minsLeft = at ? Math.round((at - now) / 60000) : 0;
  let when = "";
  if (at && minsLeft >= 1) when = minsLeft < 120 ? `in ${minsLeft} min (${moment(at, settings)})` : `at ${moment(at, settings)}`;
  else if (at && minsLeft <= -1) when = `was due ${moment(at, settings)}`;
  else if (task.time) when = formatTime(task.time, settings);
  const result = await notifyReminder(alarm.name, task.title + (when ? ` · ${when}` : ""), settings);
  if (!result.ok) return;
  await playSound(settings);
  if (settings.keepRinging && settings.sound !== false) await scheduleRing(id, 1);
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
  if (alarm.name.startsWith(RING_PREFIX)) return ringAgain(alarm.name);
  const id = taskIdFromAlarm(alarm.name);
  if (id) await showTaskReminder(alarm, id);
});

// Reminder buttons: 0 = Mark done, 1 = Snooze.
chrome.notifications.onButtonClicked.addListener(async (notifId, index) => {
  const id = taskIdFromAlarm(notifId);
  chrome.notifications.clear(notifId);
  if (notifId.startsWith(TEST_PREFIX)) {
    const minutes = snoozeMinutes(await getSettings());
    await notify(`${TEST_PREFIX}ok-${Date.now()}`, "Pyng: buttons work ✓",
      index === 0 ? "“Mark done” works. Nothing was changed." : `“Snooze” works: it would remind you again in ${SNOOZE_LABEL[minutes]}. Nothing was changed.`);
    return;
  }
  if (!id) return;
  await stopRinging(id);
  if (index === 0) await setTaskStatus(id, "done");
  if (index === 1) await snoozeFor(id, snoozeMinutes(await getSettings())); // from now; the task's own time stays
});

// Clicking a notification's body opens the popup (or the board if Chrome won't).
chrome.notifications.onClicked.addListener((notifId) => {
  chrome.notifications.clear(notifId);
  const id = taskIdFromAlarm(notifId);
  if (id) stopRinging(id);
  openPopupOrApp();
});

// Dismissed (×, or cleared because the task was done/deleted): stop re-ringing.
chrome.notifications.onClosed.addListener((notifId) => {
  const id = taskIdFromAlarm(notifId);
  if (id) stopRinging(id);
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

/** Reminder notifications stay until handled: close those whose task is done or deleted. */
function clearStaleNotifications(tasks) {
  const open = new Set(tasks.filter((t) => t.status !== "done").map((t) => alarmName(t.id)));
  chrome.notifications.getAll((shown) => {
    for (const id of Object.keys(shown || {})) {
      if (taskIdFromAlarm(id) && !open.has(id)) {
        chrome.notifications.clear(id);
        stopRinging(taskIdFromAlarm(id));
      }
    }
  });
}

onTasksChanged((tasks) => {
  updateBadge(tasks);
  clearStaleNotifications(tasks);
});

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
  await migrateSettings(); // 1.4.0: times show 12-hour unless 24h is chosen again
  await migrateTasks(); // older tasks get remind = { mode: "default" }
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
const TEST_PREFIX = "pyng-test-";

/**
 * Settings → "Send test notification": a sample reminder, exactly like a real
 * one (stays on screen, Mark done / Snooze buttons), so users can check their
 * OS notification settings. Its buttons change nothing. Plays the chosen
 * sound too (if Sound is on).
 */
async function sendTestNotification(sound = {}) {
  // The Settings form's sound choices (maybe not saved yet) win over the saved ones.
  const settings = { ...(await getSettings()) };
  if (typeof sound.sound === "boolean") settings.sound = sound.sound;
  if (TONE_NAMES.includes(sound.soundTone)) settings.soundTone = sound.soundTone;
  if (Number.isFinite(sound.soundVolume)) settings.soundVolume = Math.min(100, Math.max(0, sound.soundVolume));
  const level = await chrome.notifications.getPermissionLevel().catch(() => "unknown");
  const result = await notifyReminder(
    `${TEST_PREFIX}${Date.now()}`,
    "Test reminder · if you can read this, reminders work. Try the buttons.",
    settings
  );
  if (result.ok) playSound(settings); // don't hold the answer until the tone ends
  return { ...result, level, sound: settings.sound !== false };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only accept messages from our own pages; the offscreen page's are not for us.
  if (sender.id !== chrome.runtime.id || msg?.target === "offscreen") return;
  if (msg?.type === "open-app") openApp({ settings: msg.settings === true });
  if (msg?.type === "open-welcome") openOrFocus(WELCOME_URL);
  if (msg?.type === "test-notification") {
    sendTestNotification(msg.sound || {}).then(sendResponse);
    return true; // answer asynchronously
  }
});
