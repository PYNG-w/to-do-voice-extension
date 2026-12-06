/**
 * app.js — UI logic for the Pyng app tab (the full board).
 *
 * Renders the board, handles buttons, drag & drop, inline editing and modals.
 * Shared logic lives elsewhere:
 *   storage.js (data + live sync) · tasks.js (task actions) · parser.js (AI parsing)
 *   recorder.js (voice) · format.js (escaping, dates) · providers.js (key check)
 */

import * as store from "./storage.js";
import { hasKey } from "./providers.js";
import { localDate, tasksFromImport } from "./parser.js";
import * as actions from "./tasks.js";
import { createVoiceCapture } from "./recorder.js";
import { escapeHtml, friendlyDate, isOverdue, compareTasks, shortDate, greetingWord, doneToday, inView } from "./format.js";
import { editFormHtml, patchFromForm, focusEditor, editorClick, initTimeFields, setTimeField, readTimeField } from "./editor.js";
import { bellHtml, canSnooze, createToast, createSnoozeMenu, snoozeMenuHtml, ICONS } from "./rows.js";
import { formatTime } from "./time.js";
import { captureText } from "./capture.js";
import { playTone, TONE_NAMES } from "./sounds.js";

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */
const state = {
  tasks: [],
  settings: store.defaultSettings(),
  filter: "today",
  editingId: null,
  boardStale: false, // tasks changed elsewhere while the inline editor was open
  busy: false,
};

const { STATUSES } = actions;

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

let statusTimer = null;
/** Show a status line. type: "info" | "ok" | "error". */
function showStatus(message, type = "info", sticky = false) {
  const el = $("#status");
  el.textContent = message;
  el.className = "status" + (type === "info" ? "" : " " + type);
  clearTimeout(statusTimer);
  if (!sticky && message) statusTimer = setTimeout(() => showStatus(""), type === "error" ? 9000 : 4000);
}

function openWelcome() {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/welcome.html") });
}

/* ------------------------------------------------------------------ */
/* Header + banner                                                     */
/* ------------------------------------------------------------------ */
function renderGreeting() {
  const name = state.settings.userName ? `, ${escapeHtml(state.settings.userName)}` : "";
  $("#greeting").innerHTML = `${greetingWord()}${name} <span class="date">· ${escapeHtml(shortDate())}</span>`;
}

async function renderBanner() {
  const ui = await store.getUiState();
  $("#keyBanner").hidden = hasKey(state.settings) || Boolean(ui.bannerDismissed);
}

function renderAiButtons() {
  const keyed = hasKey(state.settings);
  const plan = $("#planBtn");
  // aria-disabled (not disabled) so the tooltip still shows on hover.
  plan.setAttribute("aria-disabled", String(!keyed || state.busy));
  plan.title = keyed ? "Let AI schedule today's open tasks" : "Add a Groq API key in Settings to use Plan my day";
}

/* ------------------------------------------------------------------ */
/* Toast + snooze menu (shared with the popup and side panel: rows.js)  */
/* ------------------------------------------------------------------ */
const toast = createToast($("#toast"));

const snoozer = createSnoozeMenu({
  container: $(".board"),
  rowSelector: ".card",
  getTask: (id) => state.tasks.find((t) => t.id === id),
  getSettings: () => state.settings,
  toast,
  renderList: () => renderBoard(),
  async afterSnooze(id) {
    await reload();
    const card = $(`.card[data-id="${CSS.escape(id)}"]`);
    (card?.querySelector('[data-action="snooze"]') || card?.querySelector('[data-action="edit"]'))?.focus();
  },
});

/* ------------------------------------------------------------------ */
/* Board rendering                                                     */
/* ------------------------------------------------------------------ */
function matchesFilter(task) {
  return inView(task, state.filter); // today | upcoming | overdue | done | all (format.js)
}

function cardHtml(task) {
  if (state.editingId === task.id) return `<li class="card editing" data-id="${escapeHtml(task.id)}">${editFormHtml(task, state.settings)}</li>`;
  const idx = STATUSES.indexOf(task.status);
  const done = task.status === "done";
  const late = isOverdue(task) ? "overdue" : "";

  const marker = done
    ? `<span class="check" aria-label="Done">✓</span>`
    : `<span class="dot ${escapeHtml(task.priority)}" title="${escapeHtml(task.priority)} priority"></span>`;

  const meta = [];
  if (task.date && task.date !== localDate()) meta.push(`<span class="${late}">${escapeHtml(friendlyDate(task.date))}</span>`);
  if (task.time) meta.push(`<span class="${late}">${escapeHtml(formatTime(task.time, state.settings))}</span>`);
  const bell = bellHtml(task, state.settings);
  if (bell) meta.push(bell);
  if (task.category) meta.push(`<span class="tag">${escapeHtml(task.category)}</span>`);

  const snoozing = snoozer.openId === task.id;
  const below = snoozing
    ? `<div class="card-snooze">${snoozeMenuHtml(task, state.settings)}</div>`
    : meta.length
      ? `<div class="card-meta">${meta.join("")}</div>`
      : "";
  const snoozeBtn = canSnooze(task, state.settings)
    ? `<button class="icon-btn" data-action="snooze" title="Snooze reminder" aria-label="Snooze reminder" aria-expanded="${snoozing}">${ICONS.snooze}</button>`
    : "";

  return `
    <li class="card ${done ? "done" : ""}" draggable="${!snoozing}" data-id="${escapeHtml(task.id)}">
      <div class="card-main">${marker}<span class="card-title" dir="auto">${escapeHtml(task.title)}</span></div>
      ${below}
      <div class="card-actions">
        <button class="icon-btn" data-action="left" title="Move left" ${idx === 0 ? "disabled" : ""}>←</button>
        <button class="icon-btn" data-action="right" title="Move right" ${idx === 2 ? "disabled" : ""}>→</button>
        <button class="icon-btn" data-action="edit" title="Edit">✎</button>
        ${snoozeBtn}
        <button class="icon-btn delete" data-action="delete" title="Delete">🗑</button>
      </div>
    </li>`;
}

function renderBoard() {
  state.boardStale = false;
  const visible = state.tasks.filter(matchesFilter).sort(compareTasks);
  for (const status of STATUSES) {
    const list = visible.filter((t) => t.status === status);
    const ul = document.querySelector(`[data-list="${status}"]`);
    ul.innerHTML = list.length ? list.map(cardHtml).join("") : `<li class="empty">Nothing here</li>`;
    document.querySelector(`[data-count="${status}"]`).textContent = list.length;
  }
  focusEditor($(".board"));
}

function render() {
  renderGreeting();
  renderAiButtons();
  // Don't wipe an open inline editor or snooze menu; redraw once it closes.
  const open = (id) => id && state.tasks.some((t) => t.id === id);
  if (open(state.editingId) || open(snoozer.openId)) state.boardStale = true;
  else {
    state.editingId = null;
    renderBoard();
  }
}

function closeEditor() {
  state.editingId = null;
  renderBoard();
}

/** Re-read tasks after our own write (onTasksChanged also covers other views). */
async function reload() {
  state.tasks = await store.getTasks();
  render();
}

/* ------------------------------------------------------------------ */
/* Add from text (typed or transcribed)                                */
/* ------------------------------------------------------------------ */
function setBusy(busy, message) {
  state.busy = busy;
  $("#addBtn").disabled = busy;
  $("#micBtn").classList.toggle("busy", busy);
  renderAiButtons();
  if (message) showStatus(message, "info", busy);
}

async function addFromText(text, { voice = false } = {}) {
  const input = text.trim();
  if (!input || state.busy) return;
  setBusy(true, hasKey(state.settings) ? "Thinking…" : "");
  try {
    const used = await captureText(input, { settings: state.settings, toast, voice, onChange: reload });
    showStatus("");
    if (used) $("#taskInput").value = "";
  } catch (err) {
    showStatus("Couldn't save the task: " + err.message, "error");
  } finally {
    setBusy(false);
  }
}

/* ------------------------------------------------------------------ */
/* Voice (recorder.js does the work; this just drives the UI)          */
/* ------------------------------------------------------------------ */
const voice = createVoiceCapture({
  canvas: $("#wave"),
  onStateChange(s) {
    const btn = $("#micBtn");
    const recording = s === "recording";
    btn.classList.toggle("recording", recording);
    btn.setAttribute("aria-label", recording ? "Stop recording" : "Start voice input");
    btn.title = recording ? "Stop" : "Speak";
    $("#micTimer").hidden = !recording;
    if (s === "transcribing") setBusy(true, "Transcribing…");
  },
  onInterim: (text) => ($("#taskInput").value = text),
  onTick: (sec) => ($("#micTimer").textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`),
});

async function toggleMic() {
  if (voice.isActive()) return voice.stop();
  if (state.busy) return;
  const keyed = hasKey(state.settings);
  showStatus(keyed ? "Listening… tap the mic again to stop." : "Listening (browser speech, no key)… tap the mic to stop.", "info", true);
  let text;
  try {
    text = await voice.start(state.settings);
  } catch (err) {
    setBusy(false);
    showStatus(err.message, "error", err.code === "mic_denied");
    return;
  }
  setBusy(false);
  $("#taskInput").value = text; // show the transcript, then auto-parse it
  await addFromText(text, { voice: true });
}

/* ------------------------------------------------------------------ */
/* Plan my day                                                         */
/* ------------------------------------------------------------------ */
async function planMyDay() {
  if (state.busy) return;
  if (!hasKey(state.settings)) {
    showStatus("Add a Groq API key in Settings to use Plan my day.", "info");
    return;
  }
  setBusy(true, "Planning your day…");
  try {
    const count = await actions.planToday(state.tasks, state.settings);
    await reload();
    if (count) showStatus(`Scheduled ${count} task${count === 1 ? "" : "s"}.`, "ok");
    else showStatus("No open tasks for today to plan.", "info");
  } catch (err) {
    showStatus(err.message, "error");
  } finally {
    setBusy(false);
  }
}

/* ------------------------------------------------------------------ */
/* What I did today                                                    */
/* ------------------------------------------------------------------ */
function openDoneLog() {
  const items = doneToday(state.tasks);
  $("#doneList").innerHTML = items.length
    ? items.map((t) => `<li dir="auto">${escapeHtml(t.title)}</li>`).join("")
    : `<li class="muted">Nothing completed yet today. You've got this!</li>`;
  $("#copyDoneBtn").disabled = !items.length;
  $("#doneDialog").showModal();
}

async function copyDoneLog() {
  const date = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const text = `Done today (${date}):\n` + doneToday(state.tasks).map((t) => `✓ ${t.title}`).join("\n");
  try {
    await navigator.clipboard.writeText(text);
    $("#copyDoneBtn").textContent = "Copied!";
    setTimeout(() => ($("#copyDoneBtn").textContent = "Copy"), 1500);
  } catch {
    showStatus("Couldn't copy to clipboard.", "error");
  }
}

/* ------------------------------------------------------------------ */
/* Export / Import (tasks only; settings + API key are never exported) */
/* ------------------------------------------------------------------ */
function exportTasks() {
  const payload = { app: "pyng", version: 1, exportedAt: new Date().toISOString(), tasks: state.tasks };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pyng-tasks-${localDate()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showStatus(`Exported ${state.tasks.length} tasks.`, "ok");
}

async function importTasks(file) {
  if (!file) return;
  try {
    const incoming = tasksFromImport(JSON.parse(await file.text()));
    await actions.mergeTasks(incoming);
    await reload();
    showStatus(`Imported ${incoming.length} task${incoming.length === 1 ? "" : "s"}.`, "ok");
  } catch (err) {
    showStatus("Import failed: " + err.message, "error");
  } finally {
    $("#importFile").value = "";
  }
}

/* ------------------------------------------------------------------ */
/* Settings modal                                                      */
/* ------------------------------------------------------------------ */
function openSettings() {
  const s = state.settings;
  $("#testNotifResult").textContent = "";
  $("#setName").value = s.userName;
  $("#setKey").value = s.apiKey;
  $("#setKey").type = "password";
  $("#toggleKeyBtn").textContent = "Show";
  $("#setChatModel").value = s.chatModel;
  $("#setSttModel").value = s.sttModel;
  $("#setVoiceLang").value = s.voiceLang;
  $("#setTimeFormat").value = s.timeFormat;
  $("#setRemindBefore").value = String(s.remindBefore);
  $("#setNotifSnooze").value = String(s.notifSnooze);
  $("#setMorning").checked = Boolean(s.morningSummary);
  setTimeField($("#setMorningTime"), s.morningTime, s);
  $("#setMorningTime").disabled = !s.morningSummary;
  $("#setSound").checked = s.sound !== false;
  $("#setSoundTone").value = TONE_NAMES.includes(s.soundTone) ? s.soundTone : "ping";
  $("#setSoundVolume").value = String(s.soundVolume ?? 70);
  $("#setKeepRinging").checked = Boolean(s.keepRinging);
  $("#setConfirmSound").checked = s.confirmSound !== false;
  syncSoundFields();
  if (!$("#settingsDialog").open) $("#settingsDialog").showModal();
}

/** A number from a <select>, if it's one of the allowed values. */
function oneOf(value, allowed, fallback) {
  const n = Number(value);
  return allowed.includes(n) ? n : fallback;
}

async function saveSettingsFromForm() {
  state.settings = await store.saveSettings({
    userName: $("#setName").value.trim().slice(0, 40),
    apiKey: $("#setKey").value.trim(),
    chatModel: $("#setChatModel").value.trim() || store.defaultSettings().chatModel,
    sttModel: $("#setSttModel").value,
    voiceLang: $("#setVoiceLang").value,
    timeFormat: $("#setTimeFormat").value === "24h" ? "24h" : "12h",
    remindBefore: oneOf($("#setRemindBefore").value, [0, 5, 10, 30, 60], 0),
    notifSnooze: oneOf($("#setNotifSnooze").value, [10, 30, 60], 10),
    morningSummary: $("#setMorning").checked,
    morningTime: readTimeField($("#setMorningTime")) || "09:00",
    sound: $("#setSound").checked,
    soundTone: TONE_NAMES.includes($("#setSoundTone").value) ? $("#setSoundTone").value : "ping",
    soundVolume: Math.min(100, Math.max(0, Math.round(Number($("#setSoundVolume").value) || 0))),
    keepRinging: $("#setKeepRinging").checked,
    confirmSound: $("#setConfirmSound").checked,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  $("#setKey").value = ""; // don't leave the key sitting in the DOM
  await renderBanner();
  render();
  showStatus("Settings saved.", "ok");
}

/* Settings → Sound: tone and volume only matter while the sound is on. */
function syncSoundFields() {
  const on = $("#setSound").checked;
  for (const id of ["#setSoundTone", "#setSoundVolume", "#setKeepRinging"]) $(id).disabled = !on;
  $("#soundVolumeOut").value = `${$("#setSoundVolume").value}%`;
}

/** "Test sound" plays the tone and volume currently in the form (saved or not). */
function testSound() {
  playTone($("#setSoundTone").value, $("#setSoundVolume").value).catch((err) => showStatus("Couldn't play sound: " + err.message, "error"));
}

/**
 * Settings → "Send test notification": the service worker shows a sample
 * reminder (with Mark done / Snooze) right away. Says what happened, so
 * users can tell an OS setting problem from a Pyng one.
 */
async function sendTestNotification() {
  const out = $("#testNotifResult");
  const btn = $("#testNotifBtn");
  btn.disabled = true;
  out.textContent = "Sending…";
  try {
    const sound = { sound: $("#setSound").checked, soundTone: $("#setSoundTone").value, soundVolume: Number($("#setSoundVolume").value) };
    const res = await chrome.runtime.sendMessage({ type: "test-notification", sound });
    if (!res?.ok) out.textContent = `Chrome couldn't show it: ${res?.error || "no answer from the background worker"}.`;
    else if (res.level === "denied") out.textContent = "Sent, but notifications are blocked for Pyng in Chrome.";
    else out.textContent = `Sent${res.sound ? " with sound" : ""}. Don't see it? Check your system's notification settings (Pyng guide → Troubleshooting).`;
  } catch (err) {
    out.textContent = "Couldn't reach the background worker: " + err.message;
  } finally {
    btn.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* Drag & drop between columns                                         */
/* ------------------------------------------------------------------ */
function setupDragAndDrop() {
  const board = $(".board");
  board.addEventListener("dragstart", (e) => {
    const card = e.target.closest?.(".card[draggable=true]");
    if (!card) return;
    e.dataTransfer.setData("text/plain", card.dataset.id);
    e.dataTransfer.effectAllowed = "move";
    card.classList.add("dragging");
  });
  board.addEventListener("dragend", (e) => e.target.classList?.remove("dragging"));

  $$(".column").forEach((col) => {
    col.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      col.classList.add("drag-over");
    });
    col.addEventListener("dragleave", (e) => {
      if (!col.contains(e.relatedTarget)) col.classList.remove("drag-over");
    });
    col.addEventListener("drop", async (e) => {
      e.preventDefault();
      col.classList.remove("drag-over");
      const id = e.dataTransfer.getData("text/plain");
      if (!id) return;
      await actions.setTaskStatus(id, col.dataset.status);
      await reload();
    });
  });
}

/* ------------------------------------------------------------------ */
/* Event wiring                                                        */
/* ------------------------------------------------------------------ */
function setupEvents() {
  $("#addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    addFromText($("#taskInput").value);
  });
  $("#micBtn").addEventListener("click", toggleMic);

  // Filters
  $$(".filter").forEach((btn) =>
    btn.addEventListener("click", () => {
      $$(".filter").forEach((b) => b.classList.toggle("active", b === btn));
      state.filter = btn.dataset.filter;
      closeEditor();
    })
  );

  // Card actions (event delegation). "snooze…" is handled by the snooze menu.
  $(".board").addEventListener("click", async (e) => {
    if (editorClick(e)) return; // "Remind me" chips
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const id = btn.closest(".card")?.dataset.id;
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    const idx = STATUSES.indexOf(task.status);
    switch (btn.dataset.action) {
      case "left": await actions.setTaskStatus(id, STATUSES[idx - 1]); break;
      case "right": await actions.setTaskStatus(id, STATUSES[idx + 1]); break;
      case "delete": await actions.removeTask(id); break;
      case "edit": snoozer.close(); state.editingId = id; return renderBoard();
      case "cancel-edit": return closeEditor();
      default: return;
    }
    await reload();
  });

  // Inline edit save
  $(".board").addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-edit-form]");
    if (!form) return;
    e.preventDefault();
    const patch = patchFromForm(form);
    if (!patch) return;
    await actions.editTask(form.dataset.id, patch);
    state.editingId = null;
    await reload();
  });
  $(".board").addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.editingId) closeEditor();
  });

  // Actions
  $("#planBtn").addEventListener("click", planMyDay);
  $("#doneLogBtn").addEventListener("click", openDoneLog);
  $("#copyDoneBtn").addEventListener("click", copyDoneLog);
  $("#closeDoneBtn").addEventListener("click", () => $("#doneDialog").close());
  $("#exportBtn").addEventListener("click", exportTasks);
  $("#importBtn").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", (e) => importTasks(e.target.files[0]));

  // Settings
  $("#settingsBtn").addEventListener("click", openSettings);
  $("#bannerSettingsBtn").addEventListener("click", openSettings);
  $("#bannerDismissBtn").addEventListener("click", async () => {
    await store.saveUiState({ bannerDismissed: true });
    renderBanner();
  });
  $("#toggleKeyBtn").addEventListener("click", () => {
    const input = $("#setKey");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    $("#toggleKeyBtn").textContent = show ? "Hide" : "Show";
  });
  $("#testNotifBtn").addEventListener("click", sendTestNotification);
  $("#setSound").addEventListener("change", syncSoundFields);
  $("#setSoundVolume").addEventListener("input", syncSoundFields);
  $("#testSoundBtn").addEventListener("click", testSound);
  $("#setMorning").addEventListener("change", (e) => ($("#setMorningTime").disabled = !e.target.checked));
  $("#settingsCancel").addEventListener("click", () => $("#settingsDialog").close());
  $("#openWelcomeBtn").addEventListener("click", () => {
    $("#settingsDialog").close();
    openWelcome();
  });
  $("#settingsForm").addEventListener("submit", (e) => {
    if (e.submitter?.value === "save") saveSettingsFromForm();
  });
  $("#settingsDialog").addEventListener("close", () => ($("#setKey").value = ""));

  // Live sync: changes from the side panel, context menu or welcome page.
  store.onTasksChanged((tasks) => {
    state.tasks = tasks;
    render();
  });
  store.onSettingsChanged((settings) => {
    state.settings = settings;
    initTimeFields(settings);
    renderBanner();
    render();
  });

  // The popup's gear button opens this tab at #settings.
  window.addEventListener("hashchange", openSettingsFromHash);

  // Keep greeting / overdue state fresh while the tab stays open.
  setInterval(render, 60 * 1000);
}

function openSettingsFromHash() {
  if (location.hash !== "#settings") return;
  history.replaceState(null, "", location.pathname); // so a reload doesn't reopen it
  openSettings();
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */
async function init() {
  state.settings = await store.getSettings();
  state.tasks = await store.getTasks();
  initTimeFields(state.settings);
  setupEvents();
  setupDragAndDrop();
  await renderBanner();
  render();
  $("#taskInput").focus();
  openSettingsFromHash();
}

init();
