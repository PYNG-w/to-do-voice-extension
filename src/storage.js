/**
 * storage.js — the ONLY module that touches chrome.storage.
 *
 * Everything (tasks + settings) lives in chrome.storage.local on the user's
 * machine. Nothing is ever synced or sent anywhere from here.
 */

const TASKS_KEY = "tasks";
const SETTINGS_KEY = "settings";
const UI_KEY = "ui"; // small UI flags, e.g. dismissed banner

/** Default settings. The API key is always empty until the user pastes one. */
export function defaultSettings() {
  return {
    provider: "groq",
    apiKey: "",
    chatModel: "openai/gpt-oss-120b",
    sttModel: "whisper-large-v3",
    voiceLang: "auto", // "auto" | "ur" | "en"
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    userName: "",
  };
}

/* ---------------------------- Settings ---------------------------- */

export async function getSettings() {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...defaultSettings(), ...(data[SETTINGS_KEY] || {}) };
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

/** Call cb(settings) whenever settings change. */
export function onSettingsChanged(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[SETTINGS_KEY]) {
      cb({ ...defaultSettings(), ...(changes[SETTINGS_KEY].newValue || {}) });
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

/* ---------------------------- UI flags ---------------------------- */

export async function getUiState() {
  const data = await chrome.storage.local.get(UI_KEY);
  return data[UI_KEY] || {};
}

export async function saveUiState(partial) {
  const current = await getUiState();
  await chrome.storage.local.set({ [UI_KEY]: { ...current, ...partial } });
}
