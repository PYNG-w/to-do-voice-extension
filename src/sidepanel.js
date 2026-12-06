/**
 * sidepanel.js — compact Pyng view for Chrome's side panel.
 *
 * Mic + quick add + today's open tasks (todo/doing) with a done checkbox and
 * Edit / Snooze / Delete icons (inline editor, Undo toast).
 * All logic is shared: storage.js, tasks.js, editor.js, rows.js, recorder.js, format.js.
 * Opened by the Alt+Shift+P shortcut, which also asks it to start recording.
 */

import * as store from "./storage.js";
import { hasKey } from "./providers.js";
import { localDate } from "./parser.js";
import { formatTime, nowLine } from "./time.js";
import { editFormHtml, patchFromForm, focusEditor } from "./editor.js";
import { rowActionsHtml, createToast, deleteWithUndo, snoozeWithUndo } from "./rows.js";
import * as actions from "./tasks.js";
import { createVoiceCapture, micPermission } from "./recorder.js";
import { escapeHtml, friendlyDate, isOverdue, greetingWord, todaysOpenTasks } from "./format.js";

const $ = (sel) => document.querySelector(sel);

const state = {
  tasks: [],
  settings: store.defaultSettings(),
  busy: false,
  editingId: null, // task open in the inline editor
};

const toast = createToast($("#toast"));
const taskById = (id) => state.tasks.find((t) => t.id === id);
const rowEl = (id) => $(`.panel-item[data-id="${CSS.escape(id)}"]`);

/* ----------------------------- Status ----------------------------- */
let statusTimer = null;
function showStatus(message, type = "info", sticky = false) {
  const el = $("#status");
  el.textContent = message;
  el.className = "status" + (type === "info" ? "" : " " + type);
  clearTimeout(statusTimer);
  if (!sticky && message) statusTimer = setTimeout(() => showStatus(""), type === "error" ? 9000 : 4000);
}

function setBusy(busy, message) {
  state.busy = busy;
  $("#micBtn").classList.toggle("busy", busy);
  if (message) showStatus(message, "info", busy);
}

/* ----------------------------- Render ----------------------------- */
function render() {
  const name = state.settings.userName ? `, ${state.settings.userName}` : "";
  $("#greeting").textContent = `${greetingWord()}${name}`;
  $("#nowLine").textContent = nowLine(state.settings);

  const items = todaysOpenTasks(state.tasks);
  $("#count").textContent = items.length;
  // Don't wipe an open inline editor; the list redraws when it closes.
  if (state.editingId && items.some((t) => t.id === state.editingId)) return;
  state.editingId = null;
  $("#list").innerHTML = items.length
    ? items.map(itemHtml).join("")
    : `<li class="empty">All clear for today ✨</li>`;
}

function itemHtml(task) {
  if (task.id === state.editingId) {
    return `<li class="panel-item editing" data-id="${escapeHtml(task.id)}">${editFormHtml(task)}</li>`;
  }
  const late = isOverdue(task) ? "overdue" : "";
  const meta = [];
  if (task.status === "doing") meta.push(`<span class="doing">Doing</span>`);
  if (task.date && task.date !== localDate()) meta.push(`<span class="${late}">${escapeHtml(friendlyDate(task.date))}</span>`);
  if (task.time) meta.push(`<span class="${late}">${escapeHtml(formatTime(task.time, state.settings))}</span>`);
  if (task.category) meta.push(`<span class="tag">${escapeHtml(task.category)}</span>`);
  return `
    <li class="panel-item" data-id="${escapeHtml(task.id)}">
      <input type="checkbox" aria-label="Mark “${escapeHtml(task.title)}” done" />
      <div class="body">
        <div class="title" dir="auto"><span class="dot ${escapeHtml(task.priority)}"></span>${escapeHtml(task.title)}</div>
        ${meta.length ? `<div class="meta">${meta.join("")}</div>` : ""}
      </div>
      ${rowActionsHtml(task)}
    </li>`;
}

async function reload() {
  state.tasks = await store.getTasks();
  render();
}

/* ----------------------- Edit / snooze / delete --------------------- */
function openEditor(id) {
  state.editingId = id;
  render();
  focusEditor($("#list"));
}

function closeEditor(id = state.editingId) {
  state.editingId = null;
  render();
  if (id) rowEl(id)?.querySelector('[data-action="edit"]')?.focus();
}

async function saveEditor(form) {
  const patch = patchFromForm(form);
  if (!patch) return form.querySelector("input[name=title]").focus();
  state.editingId = null;
  await actions.editTask(form.dataset.id, patch);
  await reload();
  rowEl(form.dataset.id)?.querySelector('[data-action="edit"]')?.focus();
}

async function deleteTask(id) {
  if (id === state.editingId) state.editingId = null;
  if ((await deleteWithUndo([id], toast)).length) await reload();
}

async function snooze(id) {
  const task = taskById(id);
  if (!task || !(await snoozeWithUndo(task, state.settings, toast))) return;
  await reload();
  rowEl(id)?.querySelector('[data-action="snooze"]')?.focus();
}

/* ----------------------- Mic permission card ---------------------- */
async function refreshMicCard() {
  const perm = await micPermission();
  $("#micCard").hidden = perm === "granted" || perm === "unknown";
  return perm;
}

function openWelcome() {
  chrome.runtime.sendMessage({ type: "open-welcome" });
}

/* ------------------------------ Adding ----------------------------- */
async function addFromText(text) {
  const input = text.trim();
  if (!input || state.busy) return;
  setBusy(true, hasKey(state.settings) ? "Thinking…" : "");
  try {
    const { tasks, error } = await actions.addFromText(input, state.settings);
    $("#taskInput").value = "";
    if (error) showStatus(`${error.message} Saved as a plain task.`, "error");
    else showStatus(`Added: ${tasks.map((t) => t.title).join(", ")}`, "ok");
  } catch (err) {
    showStatus("Couldn't save the task: " + err.message, "error");
  } finally {
    setBusy(false);
  }
}

/* ------------------------------- Voice ----------------------------- */
const voice = createVoiceCapture({
  canvas: $("#wave"),
  onStateChange(s) {
    const recording = s === "recording";
    $("#micBtn").classList.toggle("recording", recording);
    $("#micBtn").setAttribute("aria-label", recording ? "Stop recording" : "Start voice input");
    $("#micTimer").hidden = !recording;
    if (s === "transcribing") setBusy(true, "Transcribing…");
  },
  onInterim: (text) => ($("#taskInput").value = text),
  onTick: (sec) => ($("#micTimer").textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`),
});

async function startVoice() {
  if (voice.isActive() || state.busy) return;
  // The side panel can't show Chrome's permission prompt, so check first.
  const perm = await refreshMicCard();
  if (perm === "prompt" || perm === "denied") {
    showStatus("Allow the microphone first (button above), then try again.", "error");
    return;
  }
  showStatus("Listening… press the mic or Alt+Shift+P to stop.", "info", true);
  let text;
  try {
    text = await voice.start(state.settings);
  } catch (err) {
    setBusy(false);
    showStatus(err.message, "error");
    if (err.code === "mic_denied") refreshMicCard();
    return;
  }
  setBusy(false);
  $("#taskInput").value = text;
  await addFromText(text);
}

function toggleVoice() {
  if (voice.isActive()) voice.stop();
  else startVoice();
}

/** Shortcut pressed: start recording, or stop if already recording. */
async function handleQuickCapture() {
  if (await store.takeQuickCapture()) toggleVoice();
}

/* ------------------------------ Events ----------------------------- */
function setupEvents() {
  $("#addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    addFromText($("#taskInput").value);
  });
  $("#micBtn").addEventListener("click", toggleVoice);
  $("#allowMicBtn").addEventListener("click", openWelcome);
  $("#openAppBtn").addEventListener("click", () => chrome.runtime.sendMessage({ type: "open-app" }));

  $("#list").addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    const id = el?.closest(".panel-item")?.dataset.id;
    if (!id) return;
    switch (el.dataset.action) {
      case "edit": return openEditor(id);
      case "snooze": return snooze(id);
      case "delete": return deleteTask(id);
      case "cancel-edit": return closeEditor(id);
    }
  });
  $("#list").addEventListener("submit", (e) => {
    const form = e.target.closest("[data-edit-form]");
    if (!form) return;
    e.preventDefault();
    saveEditor(form);
  });
  $("#list").addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.editingId && e.target.closest("[data-edit-form]")) {
      e.preventDefault();
      closeEditor();
    }
  });

  $("#list").addEventListener("change", async (e) => {
    if (e.target.type !== "checkbox") return;
    const id = e.target.closest(".panel-item")?.dataset.id;
    if (id) await actions.setTaskStatus(id, "done"); // onTasksChanged re-renders
  });

  // Live sync with the app tab, context menu and welcome page.
  store.onTasksChanged((tasks) => {
    state.tasks = tasks;
    render();
  });
  store.onSettingsChanged((settings) => {
    state.settings = settings;
    render();
  });
  store.onQuickCapture(handleQuickCapture);

  // Hide the mic card as soon as permission is granted (e.g. on the welcome page).
  navigator.permissions
    .query({ name: "microphone" })
    .then((status) => (status.onchange = refreshMicCard))
    .catch(() => {});
  // Fallback: re-check whenever the panel regains focus.
  window.addEventListener("focus", refreshMicCard);

  setInterval(render, 30 * 1000); // keeps the clock line and overdue state fresh
}

/* ------------------------------- Boot ------------------------------ */
async function init() {
  state.settings = await store.getSettings();
  state.tasks = await store.getTasks();
  setupEvents();
  render();
  await refreshMicCard();
  await handleQuickCapture(); // opened by the shortcut? start recording
}

init();
