/**
 * background.js — MV3 service worker (ES module).
 *
 * Jobs:
 *  1. Toolbar icon click → open the app tab (or focus it if already open).
 *  2. Alt+Shift+P → open the side panel and ask it to start recording.
 *  3. Context menus: "Add to Pyng" on selected text; "Open Pyng side panel" on the icon.
 *  4. Alarm fires → show a Chrome notification with the task title.
 *  5. On install → welcome page + menus; on install/startup → rebuild alarms.
 *  6. Messages from pages: open the app tab / welcome page.
 *
 * Imports only DOM-free modules (storage, tasks, parser, providers, reminders).
 */

import { getTasks, getSettings, requestQuickCapture } from "./storage.js";
import { addFromText } from "./tasks.js";
import { rebuildReminders, taskIdFromAlarm } from "./reminders.js";

const APP_URL = chrome.runtime.getURL("src/app.html");
const WELCOME_URL = chrome.runtime.getURL("src/welcome.html");
const ICON_URL = chrome.runtime.getURL("icons/icon128.png");

const MENU_ADD = "add-to-pyng";
const MENU_PANEL = "open-side-panel";
const COMMAND_QUICK = "open-quick-capture";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Focus an already-open extension page, or open it in a new tab. */
// runtime.getContexts finds our own pages without needing the "tabs" permission.
async function openOrFocus(url) {
  let existing = null;
  try {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"], documentUrls: [url] });
    existing = contexts.find((c) => c.tabId >= 0) || null;
  } catch {
    existing = null; // older Chrome: just open a new tab
  }
  if (existing) {
    await chrome.tabs.update(existing.tabId, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
}

const openApp = () => openOrFocus(APP_URL);

/**
 * Open the side panel for a window. MUST be called synchronously from a
 * user-gesture listener (no await before it), or Chrome rejects it.
 */
function openSidePanel(windowId) {
  chrome.sidePanel
    .open({ windowId: windowId ?? chrome.windows.WINDOW_ID_CURRENT })
    .catch((err) => console.warn("Pyng: couldn't open side panel:", err?.message));
}

function notify(id, title, message) {
  chrome.notifications.create(id, { type: "basic", iconUrl: ICON_URL, title, message, priority: 1 });
}

/* ------------------------------------------------------------------ */
/* 1. Toolbar icon → app tab (mic prompts don't work in popups)        */
/* ------------------------------------------------------------------ */
chrome.action.onClicked.addListener(openApp);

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
/* 4. Alarm → reminder notification                                    */
/* ------------------------------------------------------------------ */
chrome.alarms.onAlarm.addListener(async (alarm) => {
  const id = taskIdFromAlarm(alarm.name);
  if (!id) return;
  const task = (await getTasks()).find((t) => t.id === id);
  if (!task || task.status === "done") return;

  chrome.notifications.create(alarm.name, {
    type: "basic",
    iconUrl: ICON_URL,
    title: "Pyng reminder",
    message: task.title + (task.time ? ` · ${task.time}` : ""),
    priority: 2,
  });
});

// Clicking any Pyng notification brings the board forward.
chrome.notifications.onClicked.addListener((notifId) => {
  chrome.notifications.clear(notifId);
  openApp();
});

/* ------------------------------------------------------------------ */
/* 5. Install / startup                                                */
/* ------------------------------------------------------------------ */
chrome.runtime.onInstalled.addListener((details) => {
  createMenus();
  rebuildReminders();
  if (details.reason === "install") chrome.tabs.create({ url: WELCOME_URL });
});
chrome.runtime.onStartup.addListener(() => rebuildReminders());

/* ------------------------------------------------------------------ */
/* 6. Messages from extension pages                                    */
/* ------------------------------------------------------------------ */
chrome.runtime.onMessage.addListener((msg, sender) => {
  // Only accept messages from our own pages.
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === "open-app") openApp();
  if (msg?.type === "open-welcome") openOrFocus(WELCOME_URL);
});
