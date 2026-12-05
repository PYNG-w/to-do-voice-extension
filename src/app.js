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
import { planDay, localDate, normalizeImportedTask } from "./parser.js";
import * as actions from "./tasks.js";
import { createVoiceCapture } from "./recorder.js";
import { escapeHtml, friendlyDate, isOverdue, compareTasks, shortDate, greetingWord } from "./format.js";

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
  plan.disabled = !keyed || state.busy;
  plan.title = keyed ? "Let AI schedule today's open tasks" : "Add a Groq API key in Settings to use Plan my day";
}

/* ------------------------------------------------------------------ */
/* Board rendering                                                     */
/* ------------------------------------------------------------------ */
function matchesFilter(task) {
  const today = localDate();
  switch (state.filter) {
    case "today":
      return !task.date || task.date === today ||
        (task.status === "done" && task.completedAt && localDate(new Date(task.completedAt)) === today);
    case "upcoming":
      return Boolean(task.date) && task.date > today;
    case "overdue":
      return isOverdue(task);
    default:
      return true;
  }
}

function cardHtml(task) {
  if (state.editingId === task.id) return editFormHtml(task);
  const idx = STATUSES.indexOf(task.status);
  const done = task.status === "done";
  const late = isOverdue(task) ? "overdue" : "";

  const marker = done
    ? `<span class="check" aria-label="Done">✓</span>`
    : `<span class="dot ${escapeHtml(task.priority)}" title="${escapeHtml(task.priority)} priority"></span>`;

  const meta = [];
  if (task.date && task.date !== localDate()) meta.push(`<span class="${late}">${escapeHtml(friendlyDate(task.date))}</span>`);
  if (task.time) meta.push(`<span class="${late}">${escapeHtml(task.time)}</span>`);
  if (task.category) meta.push(`<span class="tag">${escapeHtml(task.category)}</span>`);

  return `
    <li class="card ${done ? "done" : ""}" draggable="true" data-id="${escapeHtml(task.id)}">
      <div class="card-main">${marker}<span class="card-title" dir="auto">${escapeHtml(task.title)}</span></div>
      ${meta.length ? `<div class="card-meta">${meta.join("")}</div>` : ""}
      <div class="card-actions">
        <button class="icon-btn" data-action="left" title="Move left" ${idx === 0 ? "disabled" : ""}>←</button>
        <button class="icon-btn" data-action="right" title="Move right" ${idx === 2 ? "disabled" : ""}>→</button>
        <button class="icon-btn" data-action="edit" title="Edit">✎</button>
        <button class="icon-btn delete" data-action="delete" title="Delete">🗑</button>
      </div>
    </li>`;
}

function editFormHtml(task) {
  const opt = (v) => `<option value="${v}" ${task.priority === v ? "selected" : ""}>${v}</option>`;
  return `
    <li class="card" data-id="${escapeHtml(task.id)}">
      <form class="edit-form" data-edit-form>
        <input class="full" name="title" dir="auto" value="${escapeHtml(task.title)}" required aria-label="Title" />
        <input type="date" name="date" value="${escapeHtml(task.date || "")}" aria-label="Date" />
        <input type="time" name="time" value="${escapeHtml(task.time || "")}" aria-label="Time" />
        <select name="priority" aria-label="Priority">${opt("high")}${opt("medium")}${opt("low")}</select>
        <input name="category" value="${escapeHtml(task.category || "")}" placeholder="category" aria-label="Category" />
        <div class="row-actions">
          <button type="button" class="btn btn-small" data-action="cancel-edit">Cancel</button>
          <button type="submit" class="btn btn-small btn-primary">Save</button>
        </div>
      </form>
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
  document.querySelector("[data-edit-form] input[name=title]")?.focus();
}

function render() {
  renderGreeting();
  renderAiButtons();
  // Don't wipe an open inline editor; redraw once it closes.
  if (state.editingId && state.tasks.some((t) => t.id === state.editingId)) state.boardStale = true;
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

async function addFromText(text) {
  const input = text.trim();
  if (!input || state.busy) return;
  setBusy(true, hasKey(state.settings) ? "Thinking…" : "");
  try {
    const { tasks, usedAI, error } = await actions.addFromText(input, state.settings);
    await reload();
    $("#taskInput").value = "";
    if (error) showStatus(`${error.message} Saved your text as a task instead.`, "error");
    else showStatus(usedAI ? `Added ${tasks.length} task${tasks.length === 1 ? "" : "s"}.` : "Task added.", "ok");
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
  await addFromText(text);
}

/* ------------------------------------------------------------------ */
/* Plan my day                                                         */
/* ------------------------------------------------------------------ */
async function planMyDay() {
  if (!hasKey(state.settings) || state.busy) return;
  const today = localDate();
  const open = state.tasks.filter((t) => t.status !== "done" && (!t.date || t.date === today));
  if (!open.length) {
    showStatus("No open tasks for today to plan.", "info");
    return;
  }
  setBusy(true, "Planning your day…");
  try {
    const plan = await planDay(open, state.settings);
    await actions.applyPlan(plan, today);
    await reload();
    showStatus(`Scheduled ${plan.size} task${plan.size === 1 ? "" : "s"}.`, "ok");
  } catch (err) {
    showStatus(err.message, "error");
  } finally {
    setBusy(false);
  }
}

/* ------------------------------------------------------------------ */
/* What I did today                                                    */
/* ------------------------------------------------------------------ */
function doneToday() {
  const today = localDate();
  return state.tasks
    .filter((t) => t.status === "done" && t.completedAt && localDate(new Date(t.completedAt)) === today)
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt));
}

function openDoneLog() {
  const items = doneToday();
  $("#doneList").innerHTML = items.length
    ? items.map((t) => `<li dir="auto">${escapeHtml(t.title)}</li>`).join("")
    : `<li class="muted">Nothing completed yet today. You've got this!</li>`;
  $("#copyDoneBtn").disabled = !items.length;
  $("#doneDialog").showModal();
}

async function copyDoneLog() {
  const date = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const text = `Done today (${date}):\n` + doneToday().map((t) => `✓ ${t.title}`).join("\n");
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
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : data?.tasks;
    if (!Array.isArray(list)) throw new Error("No tasks array found in that file.");
    const incoming = list.map(normalizeImportedTask).filter(Boolean);
    if (!incoming.length) throw new Error("That file has no valid tasks.");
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
  $("#setName").value = s.userName;
  $("#setKey").value = s.apiKey;
  $("#setKey").type = "password";
  $("#toggleKeyBtn").textContent = "Show";
  $("#setChatModel").value = s.chatModel;
  $("#setSttModel").value = s.sttModel;
  $("#setVoiceLang").value = s.voiceLang;
  $("#settingsDialog").showModal();
}

async function saveSettingsFromForm() {
  state.settings = await store.saveSettings({
    userName: $("#setName").value.trim().slice(0, 40),
    apiKey: $("#setKey").value.trim(),
    chatModel: $("#setChatModel").value.trim() || store.defaultSettings().chatModel,
    sttModel: $("#setSttModel").value,
    voiceLang: $("#setVoiceLang").value,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  $("#setKey").value = ""; // don't leave the key sitting in the DOM
  await renderBanner();
  render();
  showStatus("Settings saved.", "ok");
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

  // Card actions (event delegation)
  $(".board").addEventListener("click", async (e) => {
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
      case "edit": state.editingId = id; return renderBoard();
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
    const id = form.closest(".card").dataset.id;
    const fd = new FormData(form);
    const title = String(fd.get("title") || "").trim();
    if (!title) return;
    await actions.editTask(id, {
      title: title.slice(0, 200),
      date: fd.get("date") || null,
      time: fd.get("time") || null,
      priority: fd.get("priority"),
      category: String(fd.get("category") || "").trim().toLowerCase().slice(0, 30) || "general",
    });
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
    renderBanner();
    render();
  });

  // Keep greeting / overdue state fresh while the tab stays open.
  setInterval(render, 60 * 1000);
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */
async function init() {
  state.settings = await store.getSettings();
  state.tasks = await store.getTasks();
  setupEvents();
  setupDragAndDrop();
  await renderBanner();
  render();
  $("#taskInput").focus();
}

init();
