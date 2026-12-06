/**
 * popup.js — the toolbar popup (400 × 600): a compact task manager.
 *
 * Voice-first capture (hero mic card; "Type instead" reveals the text row) · tabs Today · Upcoming · Overdue · Done · task rows
 * with a status button, inline editor (with "Remind me" chips), a reminder bell, and
 * Edit / Snooze / Delete icons (⏰ only when due; it opens inline snooze chips) · Undo toasts.
 *
 * All logic is shared: storage.js, tasks.js, editor.js, rows.js, recorder.js (+ waveform.js),
 * providers.js, format.js (views), time.js. Live sync via chrome.storage.onChanged.
 *
 * A popup closes the moment the user clicks away, so:
 *  - focus starts on the mic, never the text input; "/" opens the text row;
 *  - the text row's open/closed state is remembered in chrome.storage.local;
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
import { editFormHtml, patchFromForm, focusEditor, editorClick, initTimeFields } from "./editor.js";
import { rowActionsHtml, bellHtml, createToast, deleteWithUndo, createSnoozeMenu, snoozeMenuHtml } from "./rows.js";
import { nowLine, msToNextMinute } from "./time.js";
import { captureText } from "./capture.js";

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

/* ------------------------------ Snooze ----------------------------- */
const snoozer = createSnoozeMenu({
  container: $("#list"),
  rowSelector: ".pp-row",
  getTask: (id) => taskById(id),
  getSettings: () => state.settings,
  toast,
  renderList: () => renderList(),
  async afterSnooze(id) {
    await reload();
    // The ⏰ may be gone now (not due any more); keep focus somewhere sensible.
    ($(`.pp-row[data-id="${CSS.escape(id)}"] [data-action="snooze"]`) ||
      $(`.pp-row[data-id="${CSS.escape(id)}"] .pp-title`) ||
      $(`#tab-${state.view}`))?.focus();
  },
});

/** keepToast: the result toast already replaced "Thinking…"; leave it up. */
function setBusy(busy, message, { keepToast = false } = {}) {
  state.busy = busy;
  $("#micBtn").classList.toggle("busy", busy);
  $("#addBtn").disabled = busy;
  renderPlanButton();
  if (message) toast.show(message, { sticky: busy });
  else if (!busy && !keepToast && toast.visible && !toast.hasAction) toast.hide();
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
    return `<li class="pp-row editing" data-id="${escapeHtml(task.id)}">${editFormHtml(task, state.settings)}</li>`;
  }
  const next = STATUS_LABEL[actions.nextStatus(task.status)];
  const when = whenLabel(task, state.settings, { withDate: state.view !== "today" });
  const meta = [];
  if (task.status === "doing") meta.push(`<span class="doing">Doing</span>`);
  if (when) meta.push(`<span class="${isOverdue(task) ? "overdue" : ""}">${escapeHtml(when)}</span>`);
  const bell = bellHtml(task, state.settings);
  if (bell) meta.push(bell);
  meta.push(
    `<span class="dot ${escapeHtml(task.priority)}" role="img" aria-label="${escapeHtml(task.priority)} priority" title="${escapeHtml(task.priority)} priority"></span>`
  );
  if (task.category) meta.push(`<span class="tag">${escapeHtml(task.category)}</span>`);

  // While ⏰ is open, the snooze chips take the meta line's place (full width, under the title).
  const snoozing = snoozer.openId === task.id;
  return `
    <li class="pp-row ${escapeHtml(task.status)}${snoozing ? " snoozing" : ""}" data-id="${escapeHtml(task.id)}">
      <button type="button" class="pp-status" data-action="cycle"
        aria-label="Status: ${STATUS_LABEL[task.status]}. Change to ${next}" title="${STATUS_TIP[task.status]}">${STATUS_ICON[task.status] || STATUS_ICON.todo}</button>
      <div class="pp-main">
        <button type="button" class="pp-title" data-action="edit" dir="auto" title="Edit">${escapeHtml(task.title)}</button>
        ${snoozing ? "" : `<div class="pp-meta">${meta.join("")}</div>`}
      </div>
      ${rowActionsHtml(task, state.settings)}
      ${snoozing ? snoozeMenuHtml(task, state.settings) : ""}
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
  // Don't wipe an open inline editor or snooze menu; redraw once it closes.
  if ((state.editingId && taskById(state.editingId)) || (snoozer.openId && taskById(snoozer.openId))) state.stale = true;
  else {
    state.editingId = null;
    renderList();
  }
}

function setView(view, focusTab = false) {
  if (!VIEWS.includes(view)) view = "today";
  state.view = view;
  state.editingId = null;
  snoozer.close();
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
async function addFromText(text, { voice = false } = {}) {
  const input = text.trim();
  if (!input || state.busy) return;
  setBusy(true, hasKey(state.settings) ? "Thinking…" : "");
  try {
    const used = await captureText(input, { settings: state.settings, toast, voice, onChange: reload });
    setBusy(false, "", { keepToast: true });
    if (used) setInput("");
  } catch (err) {
    setBusy(false);
    toast.show("Couldn't save the task: " + err.message, { type: "error" }); // draft stays for another try
  }
}

/* ------------------------------- Voice ----------------------------- */
const card = $("#voiceCard");
const formatTimer = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

function setHero(s) {
  const recording = s === "recording";
  card.classList.toggle("is-recording", recording);
  card.classList.toggle("is-transcribing", s === "transcribing");
  $("#heroTitle").textContent = recording ? "Listening…" : s === "transcribing" ? "Transcribing…" : "Tap to speak";
  $("#micBtn").setAttribute("aria-label", recording ? "Stop recording" : "Start voice capture");
  $("#micBtn").title = recording ? "Stop" : "Speak (English, Urdu or both)";
}

const voice = createVoiceCapture({
  canvas: $("#wave"),
  maxMs: MAX_POPUP_RECORDING_MS,
  onStateChange(s) {
    setHero(s);
    if (s === "transcribing") setBusy(true);
  },
  onInterim: (text) => setInput(text),
  onTick: (sec) => ($("#micTimer").textContent = formatTimer(sec)),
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
  $("#micTimer").textContent = formatTimer(0);
  setHero("recording"); // lay out the waveform before it starts drawing
  let text;
  try {
    text = await voice.start(state.settings);
  } catch (err) {
    setBusy(false);
    toast.show(err.message, { type: "error" });
    return;
  } finally {
    setHero("idle");
  }
  setBusy(false);
  setInput(text);
  await addFromText(text, { voice: true });
}

/* ----------------------------- Type row ---------------------------- */
const typeRow = $("#typeRow");
const isTypeOpen = () => typeRow.classList.contains("open");

/** Show/hide the text row. `persist` saves the choice; `focus` moves focus into it. */
function setTypeOpen(open, { persist = true, focus = false } = {}) {
  typeRow.classList.toggle("open", open);
  typeRow.inert = !open;
  $("#typeToggle").setAttribute("aria-expanded", String(open));
  if (persist) store.saveUiState({ popupTypeOpen: open });
  if (open && focus) $("#taskInput").focus({ preventScroll: true });
}

/** True while the user is typing in a field (so "/" types a slash there). */
function isTypingTarget(el) {
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/* ------------------------------ Delete ----------------------------- */
async function deleteTasks(ids, message) {
  if (ids.includes(state.editingId)) state.editingId = null;
  const removed = await deleteWithUndo(ids, toast, message);
  if (removed.length) await reload();
}

async function clearDone() {
  const ids = tasksInView(state.tasks, "done").map((t) => t.id);
  if (ids.length) await deleteTasks(ids, `Cleared ${ids.length} done task${ids.length === 1 ? "" : "s"}`);
}

/* --------------------------- Inline editor ------------------------- */
function openEditor(id) {
  snoozer.close();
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
  // Native <button>: Space and Enter on the focused mic both fire "click" → toggle recording.
  $("#micBtn").addEventListener("click", toggleMic);
  $("#typeToggle").addEventListener("click", () => {
    const open = !isTypeOpen();
    setTypeOpen(open, { focus: open });
  });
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
    if (editorClick(e)) return; // "Remind me" chips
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

  // Global keys: "/" opens + focuses the text row; Escape closes the inline editor, else the text row.
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)) {
      e.preventDefault();
      setTypeOpen(true, { focus: true });
      return;
    }
    if (e.key !== "Escape") return;
    if (state.editingId) {
      e.preventDefault();
      closeEditor();
    } else if (isTypeOpen()) {
      e.preventDefault();
      const wasInside = typeRow.contains(document.activeElement);
      setTypeOpen(false);
      if (wasInside) $("#typeToggle").focus();
    }
  });

  // Live sync with the app tab, side panel, context menu, notifications and welcome page.
  store.onTasksChanged((tasks) => {
    state.tasks = tasks;
    render();
  });
  store.onSettingsChanged((settings) => {
    state.settings = settings;
    initTimeFields(settings);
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
  let tab, ui, draft;
  [state.settings, state.tasks, tab, ui, draft] = await Promise.all([
    store.getSettings(),
    store.getTasks(),
    store.getPopupTab(),
    store.getUiState(),
    store.getDraft(),
  ]);
  state.view = VIEWS.includes(tab) ? tab : "today";
  initTimeFields(state.settings);
  $("#taskInput").value = draft;
  // Restore the text row without animating it in (and show it if there's an unsent draft).
  const section = typeRow.closest(".pp-capture");
  section.classList.add("no-anim");
  setTypeOpen(!!ui.popupTypeOpen || !!draft.trim(), { persist: false });
  section.offsetHeight; // flush layout, then re-enable the animation
  section.classList.remove("no-anim");
  setupEvents();
  render();
  $("#micBtn").focus(); // voice-first: never autofocus the text input

}

init();
