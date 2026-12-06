/**
 * popup.js — the toolbar popup (400 × 600): a compact task manager.
 *
 * Capture (mic / type) · tabs Today · Upcoming · Overdue · Done · task rows
 * with a status button, inline editor and Edit / Snooze / Delete icons · Undo toasts.
 *
 * All logic is shared: storage.js, tasks.js, editor.js, rows.js, recorder.js (+ waveform.js),
 * providers.js, format.js (views), time.js. Live sync via chrome.storage.onChanged.
 *
 * A popup closes the moment the user clicks away, so:
 *  - the input (typed text or a partial transcript) is kept as a draft, and the
 *    last tab is remembered, in chrome.storage.session;
 *  - recordings auto-stop at 60 s;
 *  - Chrome can't show the mic permission prompt here, so without permission
 *    the mic button opens the welcome page instead.
 */

import * as store from "./storage.js";
import { hasKey } from "./providers.js";
import * as actions from "./tasks.js";
import { createVoiceCapture, micPermission } from "./recorder.js";
import { escapeHtml, isOverdue, tasksInView, viewCounts, whenLabel } from "./format.js";
import { editFormHtml, patchFromForm, focusEditor } from "./editor.js";
import { rowActionsHtml, createToast, deleteWithUndo, snoozeWithUndo } from "./rows.js";
import { nowLine, msToNextMinute } from "./time.js";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const MAX_POPUP_RECORDING_MS = 60 * 1000;
const VIEWS = ["today", "upcoming", "overdue", "done"];
const STATUS_LABEL = { todo: "To do", doing: "Doing", done: "Done" };
const STATUS_TIP = { todo: "Mark as doing", doing: "Mark as done", done: "Mark as to do" }; // what a click does
const EMPTY = {
  today: "Nothing for today. Tap the mic and say your plan.",
  upcoming: "Nothing coming up. Try “kal subah 10 baje gym”.",
  overdue: "Nothing overdue. Nice work!",
  done: "Nothing finished yet today.",
};

const state = {
  tasks: [],
  settings: store.defaultSettings(),
  view: "today",
  busy: false,
  editingId: null,
  stale: false, // tasks changed while the inline editor was open
};

const taskById = (id) => state.tasks.find((t) => t.id === id);

/** Re-read tasks right after our own write (onTasksChanged also covers other views). */
async function reload() {
  state.tasks = await store.getTasks();
  render();
}

/* ------------------------------ Toast ------------------------------ */
const toast = createToast($("#toast"));

function setBusy(busy, message) {
  state.busy = busy;
  $("#micBtn").classList.toggle("busy", busy);
  $("#addBtn").disabled = busy;
  renderPlanButton();
  if (message) toast.show(message, { sticky: busy });
  else if (!busy && toast.visible && !toast.hasAction) toast.hide();
}

/* ----------------------------- Render ----------------------------- */
function renderClock() {
  $("#nowLine").textContent = nowLine(state.settings);
}

function renderPlanButton() {
  const keyed = hasKey(state.settings);
  const btn = $("#planBtn");
  // aria-disabled (not disabled) so the tooltip still shows on hover.
  btn.setAttribute("aria-disabled", String(!keyed || state.busy));
  btn.title = keyed ? "Let AI schedule today's open tasks" : "Add a free Groq API key in Settings to use Plan my day";
}

function renderTabs() {
  const counts = viewCounts(state.tasks);
  for (const tab of $$(".pp-tab")) {
    const view = tab.dataset.view;
    const selected = view === state.view;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    const badge = tab.querySelector(".pp-count");
    badge.textContent = counts[view];
    badge.classList.toggle("alert", view === "overdue" && counts.overdue > 0);
  }
  $("#list").setAttribute("aria-labelledby", `tab-${state.view}`);
  const doneShown = state.view === "done" && counts.done > 0;
  $("#doneBar").hidden = !doneShown;
  if (doneShown) $("#doneSummary").textContent = `${counts.done} finished today`;
}

/** Status icons: empty circle · half-filled lime circle · lime check. */
const STATUS_ICON = {
  todo: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`,
  doing: `<svg class="lime" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 5.5a6.5 6.5 0 0 1 0 13z" fill="currentColor"/></svg>`,
  done: `<svg class="lime" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="currentColor"/><path d="M7.8 12.3l2.8 2.8 5.6-5.8" fill="none" stroke="#0A0A0B" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

function rowHtml(task) {
  if (task.id === state.editingId) {
    return `<li class="pp-row editing" data-id="${escapeHtml(task.id)}">${editFormHtml(task)}</li>`;
  }
  const next = STATUS_LABEL[actions.nextStatus(task.status)];
  const when = whenLabel(task, state.settings, { withDate: state.view !== "today" });
  const meta = [];
  if (task.status === "doing") meta.push(`<span class="doing">Doing</span>`);
  if (when) meta.push(`<span class="${isOverdue(task) ? "overdue" : ""}">${escapeHtml(when)}</span>`);
  meta.push(
    `<span class="dot ${escapeHtml(task.priority)}" role="img" aria-label="${escapeHtml(task.priority)} priority" title="${escapeHtml(task.priority)} priority"></span>`
  );
  if (task.category) meta.push(`<span class="tag">${escapeHtml(task.category)}</span>`);

  return `
    <li class="pp-row ${escapeHtml(task.status)}" data-id="${escapeHtml(task.id)}">
      <button type="button" class="pp-status" data-action="cycle"
        aria-label="Status: ${STATUS_LABEL[task.status]}. Change to ${next}" title="${STATUS_TIP[task.status]}">${STATUS_ICON[task.status] || STATUS_ICON.todo}</button>
      <div class="pp-main">
        <button type="button" class="pp-title" data-action="edit" dir="auto" title="Edit">${escapeHtml(task.title)}</button>
        <div class="pp-meta">${meta.join("")}</div>
      </div>
      ${rowActionsHtml(task)}
    </li>`;
}

function renderList() {
  state.stale = false;
  const items = tasksInView(state.tasks, state.view);
  $("#list").innerHTML = items.length
    ? items.map(rowHtml).join("")
    : `<li class="pp-empty">${escapeHtml(EMPTY[state.view])}</li>`;
}

function render() {
  renderClock();
  renderPlanButton();
  renderTabs();
  // Don't wipe an open inline editor; redraw once it closes.
  if (state.editingId && taskById(state.editingId)) state.stale = true;
  else {
    state.editingId = null;
    renderList();
  }
}

function setView(view, focusTab = false) {
  if (!VIEWS.includes(view)) view = "today";
  state.view = view;
  state.editingId = null;
  store.savePopupTab(view);
  render();
  $("#list").scrollTop = 0;
  if (focusTab) $(`#tab-${view}`).focus();
}

/* ------------------------------ Draft ------------------------------ */
function setInput(text) {
  $("#taskInput").value = text;
  store.saveDraft(text);
}

/* ------------------------------ Adding ----------------------------- */
async function addFromText(text) {
  const input = text.trim();
  if (!input || state.busy) return;
  setBusy(true, hasKey(state.settings) ? "Thinking…" : "");
  try {
    const { tasks, error } = await actions.addFromText(input, state.settings);
    setInput("");
    setBusy(false);
    if (error) toast.show(`${error.message} Saved as a plain task.`, { type: "error" });
    else toast.show(`Added: ${tasks.map((t) => t.title).join(", ")}`);
  } catch (err) {
    setBusy(false);
    toast.show("Couldn't save the task: " + err.message, { type: "error" }); // draft stays for another try
  }
}

/* ------------------------------- Voice ----------------------------- */
const capture = $("#addForm");

const voice = createVoiceCapture({
  canvas: $("#wave"),
  maxMs: MAX_POPUP_RECORDING_MS,
  onStateChange(s) {
    const recording = s === "recording";
    capture.classList.toggle("is-recording", recording);
    capture.classList.toggle("is-transcribing", s === "transcribing");
    $("#micBtn").setAttribute("aria-label", recording ? "Stop recording" : "Start voice input");
    $("#micBtn").title = recording ? "Stop" : "Speak (English, Urdu or both)";
    if (s === "transcribing") {
      $("#recLabel").textContent = "Transcribing…";
      setBusy(true);
    }
  },
  onInterim: (text) => setInput(text),
  onTick: (sec) => ($("#micTimer").textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`),
});

async function toggleMic() {
  if (voice.isActive()) return voice.stop();
  if (state.busy) return;

  // Popups can't show Chrome's permission prompt: send the user to the setup page.
  const perm = await micPermission();
  if (perm === "prompt" || perm === "denied") {
    await chrome.runtime.sendMessage({ type: "open-welcome" }).catch(() => {});
    window.close();
    return;
  }

  toast.hide();
  capture.classList.add("is-recording"); // lay out the waveform before it starts drawing
  $("#micTimer").textContent = "0:00";
  let text;
  try {
    text = await voice.start(state.settings);
  } catch (err) {
    setBusy(false);
    toast.show(err.message, { type: "error" });
    return;
  } finally {
    capture.classList.remove("is-recording", "is-transcribing");
    $("#recLabel").textContent = "Listening…";
  }
  setBusy(false);
  setInput(text);
  await addFromText(text);
}

/* ------------------------- Delete / snooze ------------------------- */
async function deleteTasks(ids, message) {
  if (ids.includes(state.editingId)) state.editingId = null;
  const removed = await deleteWithUndo(ids, toast, message);
  if (removed.length) await reload();
}

async function clearDone() {
  const ids = tasksInView(state.tasks, "done").map((t) => t.id);
  if (ids.length) await deleteTasks(ids, `Cleared ${ids.length} done task${ids.length === 1 ? "" : "s"}`);
}

async function snooze(id) {
  const task = taskById(id);
  if (!task || !(await snoozeWithUndo(task, state.settings, toast))) return;
  await reload();
  // The row may have moved (or left this tab); keep focus somewhere sensible.
  ($(`.pp-row[data-id="${CSS.escape(id)}"] [data-action="snooze"]`) || $(`#tab-${state.view}`))?.focus();
}

/* --------------------------- Inline editor ------------------------- */
function openEditor(id) {
  state.editingId = id;
  renderList();
  focusEditor($("#list"));
  $(`.pp-row[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });
}

function closeEditor(focusId = state.editingId) {
  state.editingId = null;
  renderList();
  if (focusId) $(`.pp-row[data-id="${CSS.escape(focusId)}"] .pp-title`)?.focus();
}

async function saveEditor(form) {
  const patch = patchFromForm(form);
  if (!patch) return form.querySelector("input[name=title]").focus();
  const id = form.dataset.id;
  state.editingId = null;
  await actions.editTask(id, patch);
  await reload();
  $(`.pp-row[data-id="${CSS.escape(id)}"] .pp-title`)?.focus();
}

/* ---------------------------- Plan my day -------------------------- */
async function planMyDay() {
  if (state.busy) return;
  if (!hasKey(state.settings)) {
    toast.show("Add a free Groq API key in Settings to use Plan my day.");
    return;
  }
  setBusy(true, "Planning your day…");
  try {
    const count = await actions.planToday(state.tasks, state.settings);
    setBusy(false);
    toast.show(count ? `Scheduled ${count} task${count === 1 ? "" : "s"}.` : "No open tasks for today to plan.");
  } catch (err) {
    setBusy(false);
    toast.show(err.message, { type: "error" });
  }
}

/* ---------------------------- Navigation --------------------------- */
async function openApp(settings = false) {
  await chrome.runtime.sendMessage({ type: "open-app", settings }).catch(() => {});
  window.close();
}

/* ------------------------------ Events ----------------------------- */
function setupEvents() {
  $("#addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    addFromText($("#taskInput").value);
  });
  $("#taskInput").addEventListener("input", (e) => store.saveDraft(e.target.value));
  $("#micBtn").addEventListener("click", toggleMic);
  $("#planBtn").addEventListener("click", planMyDay);
  $("#openAppBtn").addEventListener("click", () => openApp(false));
  $("#settingsBtn").addEventListener("click", () => openApp(true));
  $("#clearDoneBtn").addEventListener("click", clearDone);

  // Tabs: click, ←/→, Home/End.
  const tabs = $(".pp-tabs");
  tabs.addEventListener("click", (e) => {
    const tab = e.target.closest(".pp-tab");
    if (tab) setView(tab.dataset.view);
  });
  tabs.addEventListener("keydown", (e) => {
    const i = VIEWS.indexOf(state.view);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: VIEWS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setView(VIEWS[(to + VIEWS.length) % VIEWS.length], true);
  });

  // Rows (event delegation).
  const list = $("#list");
  list.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const id = el.closest(".pp-row")?.dataset.id;
    if (!id) return;
    switch (el.dataset.action) {
      case "cycle": {
        await actions.cycleStatus(id);
        await reload();
        $(`.pp-row[data-id="${CSS.escape(id)}"] .pp-status`)?.focus();
        return;
      }
      case "edit": return openEditor(id);
      case "snooze": return snooze(id);
      case "cancel-edit": return closeEditor(id);
      case "delete": return deleteTasks([id], "Task deleted");
    }
  });
  list.addEventListener("submit", (e) => {
    const form = e.target.closest("[data-edit-form]");
    if (!form) return;
    e.preventDefault();
    saveEditor(form);
  });
  list.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.editingId && e.target.closest("[data-edit-form]")) {
      e.preventDefault();
      closeEditor();
    }
  });

  // Live sync with the app tab, side panel, context menu, notifications and welcome page.
  store.onTasksChanged((tasks) => {
    state.tasks = tasks;
    render();
  });
  store.onSettingsChanged((settings) => {
    state.settings = settings;
    render();
  });

  // Clock: tick on the minute (also flips tasks to overdue).
  setTimeout(function tick() {
    render();
    setTimeout(tick, msToNextMinute());
  }, msToNextMinute());
}

/* ------------------------------- Boot ------------------------------ */
async function init() {
  let tab;
  [state.settings, state.tasks, tab] = await Promise.all([store.getSettings(), store.getTasks(), store.getPopupTab()]);
  state.view = VIEWS.includes(tab) ? tab : "today";
  $("#taskInput").value = await store.getDraft();
  setupEvents();
  render();
  $("#taskInput").focus();
}

init();
