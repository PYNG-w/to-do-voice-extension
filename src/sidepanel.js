/**
 * sidepanel.js — compact Pyng view for Chrome's side panel.
 *
 * Mic + quick add + today's open tasks (todo/doing) with a done checkbox.
 * All logic is shared: storage.js, tasks.js, recorder.js, format.js.
 * Opened by the Alt+Shift+P shortcut, which also asks it to start recording.
 */

import * as store from "./storage.js";
import { hasKey } from "./providers.js";
import { localDate } from "./parser.js";
import * as actions from "./tasks.js";
import { createVoiceCapture, micPermission } from "./recorder.js";
import { escapeHtml, friendlyDate, isOverdue, compareTasks, shortDate, greetingWord } from "./format.js";

const $ = (sel) => document.querySelector(sel);

const state = {
  tasks: [],
  settings: store.defaultSettings(),
  busy: false,
};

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
/** Today's open tasks: undated, due today, or overdue. */
function todaysOpenTasks() {
  const today = localDate();
  return state.tasks
    .filter((t) => t.status !== "done" && (!t.date || t.date <= today))
    .sort(compareTasks);
}

function render() {
  const name = state.settings.userName ? `, ${escapeHtml(state.settings.userName)}` : "";
  $("#greeting").innerHTML = `${greetingWord()}${name} <span class="date">· ${escapeHtml(shortDate())}</span>`;

  const items = todaysOpenTasks();
  $("#count").textContent = items.length;
  $("#list").innerHTML = items.length
    ? items.map(itemHtml).join("")
    : `<li class="empty">All clear for today ✨</li>`;
}

function itemHtml(task) {
  const late = isOverdue(task) ? "overdue" : "";
  const meta = [];
  if (task.status === "doing") meta.push(`<span class="doing">Doing</span>`);
  if (task.date && task.date !== localDate()) meta.push(`<span class="${late}">${escapeHtml(friendlyDate(task.date))}</span>`);
  if (task.time) meta.push(`<span class="${late}">${escapeHtml(task.time)}</span>`);
  if (task.category) meta.push(`<span class="tag">${escapeHtml(task.category)}</span>`);
  return `
    <li class="panel-item" data-id="${escapeHtml(task.id)}">
      <input type="checkbox" aria-label="Mark “${escapeHtml(task.title)}” done" />
      <div class="body">
        <div class="title" dir="auto"><span class="dot ${escapeHtml(task.priority)}"></span>${escapeHtml(task.title)}</div>
        ${meta.length ? `<div class="meta">${meta.join("")}</div>` : ""}
      </div>
    </li>`;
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

  setInterval(render, 60 * 1000);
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
