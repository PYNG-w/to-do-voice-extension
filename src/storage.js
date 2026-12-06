/**
 * storage.js — the ONLY module that touches chrome.storage.
 *
 * Everything (tasks + settings) lives in chrome.storage.local on the user's
 * machine. Nothing is ever synced or sent anywhere from here.
 */

const TASKS_KEY = "tasks";
const SETTINGS_KEY = "settings";
const UI_KEY = "ui"; // small UI flags, e.g. dismissed banner

// Bumped when stored settings need a one-off upgrade (see upgradeSettings).
export const SETTINGS_VERSION = 2;

/** Default settings. The API key is always empty until the user pastes one. */
export function defaultSettings() {
  return {
    settingsVersion: SETTINGS_VERSION,
    provider: "groq",
    apiKey: "",
    chatModel: "openai/gpt-oss-120b",
    sttModel: "whisper-large-v3",
    voiceLang: "auto", // "auto" | "ur" | "en"
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    userName: "",
    timeFormat: "12h", // "12h" | "24h" (display only)
    remindBefore: 0, // default reminder, minutes before a task's time: 0 | 5 | 10 | 30 | 60
    notifSnooze: 10, // a notification's Snooze button: 10 | 30 | 60 minutes
    morningSummary: false,
    morningTime: "09:00",
    sound: true, // play a sound when a reminder fires
    soundTone: "ping", // "chime" | "ping" | "alarm" (sounds.js)
    soundVolume: 70, // 0–100
    keepRinging: false, // ring again every 30 s (max 3 times) until handled
    confirmSound: true, // soft sound in the page when a voice task/command succeeds
  };
}

/**
 * Stored settings → full settings with defaults, upgraded once:
 *  v2 (Pyng 1.4): time format goes back to 12-hour for everyone; a 24-hour
 *  choice counts only if it was made after this update.
 */
export function upgradeSettings(stored) {
  const settings = { ...defaultSettings(), ...(stored || {}) };
  if (!(Number(stored?.settingsVersion) >= SETTINGS_VERSION)) {
    settings.timeFormat = "12h";
    settings.settingsVersion = SETTINGS_VERSION;
  }
  return settings;
}

/* ---------------------------- Settings ---------------------------- */

export async function getSettings() {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  return upgradeSettings(data[SETTINGS_KEY]);
}

/** Save the upgrade (if any) so it happens once. Called by the service worker on install/update. */
export async function migrateSettings() {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  if (Number(data[SETTINGS_KEY]?.settingsVersion) >= SETTINGS_VERSION) return false;
  await chrome.storage.local.set({ [SETTINGS_KEY]: upgradeSettings(data[SETTINGS_KEY]) });
  return true;
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

/* ------------------------------ Tasks ----------------------------- */

export async function getTasks() {
  const data = await chrome.storage.local.get(TASKS_KEY);
  return Array.isArray(data[TASKS_KEY]) ? data[TASKS_KEY] : [];
}

export async function saveTasks(tasks) {
  await chrome.storage.local.set({ [TASKS_KEY]: tasks });
  return tasks;
}

/** Append one or more tasks and return the full updated list. */
export async function addTasks(newTasks) {
  const tasks = await getTasks();
  tasks.push(...newTasks);
  return saveTasks(tasks);
}

/** Patch a single task by id. Returns the updated task (or null). */
export async function updateTask(id, patch) {
  const tasks = await getTasks();
  const idx = tasks.findIndex((t) => t.id === id);
  if (idx === -1) return null;
  tasks[idx] = { ...tasks[idx], ...patch };
  await saveTasks(tasks);
  return tasks[idx];
}

export async function deleteTask(id) {
  const tasks = await getTasks();
  return saveTasks(tasks.filter((t) => t.id !== id));
}

/* --------------------------- Live sync ---------------------------- */
/*
 * Every view (app tab, side panel, welcome page) subscribes to these so a
 * change made anywhere (another view, the context menu) re-renders everywhere.
 */

/** Call cb(tasks) whenever the task list changes. */
export function onTasksChanged(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[TASKS_KEY]) {
      const next = changes[TASKS_KEY].newValue;
      cb(Array.isArray(next) ? next : []);
    }
  });
}

/** Call cb(settings, previousSettings) whenever settings change. */
export function onSettingsChanged(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[SETTINGS_KEY]) {
      const { newValue, oldValue } = changes[SETTINGS_KEY];
      cb(upgradeSettings(newValue), upgradeSettings(oldValue));
    }
  });
}

/* ------------------------- Quick capture -------------------------- */
/*
 * The keyboard shortcut opens the side panel and asks it to start recording.
 * The request is a timestamp in chrome.storage.session (memory only, cleared
 * when the browser closes), so it works whether the panel was already open
 * (onChanged) or is just loading (takeQuickCapture on boot).
 */
const QUICK_KEY = "quickCaptureAt";

export async function requestQuickCapture() {
  await chrome.storage.session.set({ [QUICK_KEY]: Date.now() });
}

/** Consume a pending request. True if one was made in the last maxAgeMs. */
export async function takeQuickCapture(maxAgeMs = 15000) {
  const data = await chrome.storage.session.get(QUICK_KEY);
  const at = data[QUICK_KEY];
  if (!at) return false;
  await chrome.storage.session.remove(QUICK_KEY);
  return Date.now() - at < maxAgeMs;
}

/** Call cb() when a new quick-capture request arrives. */
export function onQuickCapture(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes[QUICK_KEY]?.newValue) cb();
  });
}

/* ------------------------- Popup draft ---------------------------- */
/*
 * The toolbar popup closes as soon as the user clicks away. Whatever is in
 * its input (typed, or a partial transcript) is kept here, in memory only
 * (chrome.storage.session), and restored the next time the popup opens.
 */
const DRAFT_KEY = "popupDraft";

export async function getDraft() {
  const data = await chrome.storage.session.get(DRAFT_KEY);
  return typeof data[DRAFT_KEY] === "string" ? data[DRAFT_KEY] : "";
}

export async function saveDraft(text) {
  const value = String(text || "").slice(0, 2000);
  if (value.trim()) await chrome.storage.session.set({ [DRAFT_KEY]: value });
  else await chrome.storage.session.remove(DRAFT_KEY);
}

/* ------------------------- Popup tab ------------------------------ */
const POPUP_TAB_KEY = "popupTab"; // memory only, like the draft

export async function getPopupTab() {
  const data = await chrome.storage.session.get(POPUP_TAB_KEY);
  return data[POPUP_TAB_KEY] || "today";
}

export async function savePopupTab(tab) {
  await chrome.storage.session.set({ [POPUP_TAB_KEY]: tab });
}

/* -------------------------- Last seen ----------------------------- */
/*
 * When the service worker last ran (updated every minute while Chrome is
 * open). On startup, reminders due between this and now were missed.
 */
const LAST_SEEN_KEY = "lastSeenAt";

export async function getLastSeen() {
  const data = await chrome.storage.local.get(LAST_SEEN_KEY);
  return Number(data[LAST_SEEN_KEY]) || 0;
}

export async function saveLastSeen(ms = Date.now()) {
  await chrome.storage.local.set({ [LAST_SEEN_KEY]: ms });
}

/* ---------------------------- UI flags ---------------------------- */

export async function getUiState() {
  const data = await chrome.storage.local.get(UI_KEY);
  return data[UI_KEY] || {};
}

export async function saveUiState(partial) {
  const current = await getUiState();
  await chrome.storage.local.set({ [UI_KEY]: { ...current, ...partial } });
}
