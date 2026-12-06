/**
 * editor.js — the inline task editor (board, popup, side panel) and the
 * shared time field.
 *
 *   initTimeFields(settings)                 // once per page, and again when settings change
 *   el.innerHTML = editFormHtml(task, settings);   // <form data-edit-form> …
 *   if (editorClick(e)) return;              // first thing in the view's click handler
 *   const patch = patchFromForm(form);       // → fields for tasks.editTask(), or null
 *
 * Buttons carry data-action="save-edit" (submit) | "delete" | "cancel-edit";
 * each view wires those up itself. Enter submits (saves) natively.
 *
 * Time fields are text inputs, not <input type="time">: Chrome draws native
 * time inputs in the OS locale ("08:15"), ignoring Pyng's 12h/24h setting.
 * They accept "8:15 pm", "20:15", "8pm"… and suggest every 15 minutes.
 */

import { escapeHtml } from "./format.js";
import { localDate, normalizeRemind } from "./parser.js";
import { formatTime, parseTimeInput, timeOptions, localMs, hhmmOf } from "./time.js";

const PRIORITIES = [
  ["high", "High"],
  ["medium", "Medium"],
  ["low", "Low"],
];

/* ---------------------------- Time field --------------------------- */
const LIST_ID = "pyng-times";
let fieldSettings = null;

/** A time text field. `value` is stored "HH:MM" (or empty). */
export function timeFieldHtml({ name, value = "", settings, label, required = false, cls = "" }) {
  const sample = formatTime("14:30", settings);
  return `<input type="text" class="time-field ${cls}" name="${name}" data-time-field list="${LIST_ID}"
    value="${escapeHtml(value ? formatTime(value, settings) : "")}" placeholder="${sample}" inputmode="text"
    autocomplete="off" spellcheck="false" maxlength="10" aria-label="${escapeHtml(label)}" ${required ? "required" : ""} />`;
}

/** Read a time field: "HH:MM", "" (empty) or null (not a time). */
export const readTimeField = (input) => parseTimeInput(input?.value);

/** Fill a time field from stored "HH:MM". */
export function setTimeField(input, hhmm, settings = fieldSettings) {
  input.value = hhmm ? formatTime(hhmm, settings) : "";
  input.setCustomValidity("");
}

/**
 * Set up time fields for this page: the shared suggestion list (in the user's
 * 12h/24h format) and validation. Call again when settings change.
 */
export function initTimeFields(settings) {
  const first = fieldSettings === null;
  fieldSettings = settings;
  let list = document.getElementById(LIST_ID);
  if (!list) {
    list = document.createElement("datalist");
    list.id = LIST_ID;
    document.body.append(list);
  }
  list.innerHTML = timeOptions(settings).map((o) => `<option value="${o.label}"></option>`).join("");
  if (!first) return;

  // Invalid text blocks the form's submit; on blur, tidy "830pm" into "8:30 PM".
  document.addEventListener("input", (e) => {
    const input = e.target.closest?.("[data-time-field]");
    if (!input) return;
    input.setCustomValidity(readTimeField(input) === null ? "Enter a time like 8:15 AM" : "");
    const form = input.closest("[data-edit-form]");
    if (form) updateRemindHint(form);
  });
  document.addEventListener("change", (e) => {
    const input = e.target.closest?.("[data-time-field]");
    const hhmm = input && readTimeField(input);
    if (hhmm) setTimeField(input, hhmm);
  });
}

/* --------------------------- Remind chips -------------------------- */
// [key, label]; "b<minutes>" = that many minutes before the task's time.
const CHIPS = [
  ["none", "None"],
  ["at", "At time"],
  ["b10", "10 min before"],
  ["b60", "1 hr before"],
  ["b1440", "1 day before"],
  ["custom", "Custom"],
];
const NEEDS_TIME = (key) => key === "at" || /^b\d+$/.test(key);

/** remind object → chip key ("default" stays "default"). */
function keyOf(remind) {
  if (remind.mode === "before") return `b${remind.minutes}`;
  return remind.mode;
}

/** Which chip looks pressed for a "default" reminder: the one matching Settings, if any. */
function defaultKey(settings) {
  const min = Number(settings?.remindBefore) || 0;
  return min === 0 ? "at" : `b${min}`;
}

function remindHtml(task, settings) {
  const remind = normalizeRemind(task.remind);
  const key = keyOf(remind);
  const shown = key === "default" ? defaultKey(settings) : key;
  // Custom fields start at the custom time, else the task's date/time if still ahead,
  // else the next whole hour.
  let start = new Date();
  start.setHours(start.getHours() + 1, 0, 0, 0);
  const taskAt = localMs(task.date, task.time);
  if (remind.mode === "custom") start = new Date(remind.at);
  else if (taskAt !== null && taskAt > Date.now()) start = new Date(taskAt);
  const date = localDate(start);
  const time = hhmmOf(start);
  const custom = shown === "custom";
  const chips = CHIPS.map(
    ([k, label]) =>
      `<button type="button" class="chip" data-remind="${k}" aria-pressed="${k === shown}">${label}</button>`
  ).join("");
  return `
      <div class="remind-row full" role="group" aria-label="Remind me">
        <span class="remind-label">Remind me</span>
        <input type="hidden" name="remind" value="${escapeHtml(key)}" />
        ${chips}
      </div>
      <div class="remind-custom full" data-remind-custom ${custom ? "" : "hidden"}>
        <input type="date" name="remindDate" value="${escapeHtml(date)}" aria-label="Reminder date" ${custom ? "required" : ""} />
        ${timeFieldHtml({ name: "remindTime", value: time, settings, label: "Reminder time", required: custom })}
      </div>
      <small class="remind-hint full" data-remind-hint hidden></small>`;
}

/** The hint under the chips: default source, or why an offset can't ring. */
function updateRemindHint(form) {
  const hint = form.querySelector("[data-remind-hint]");
  if (!hint) return;
  const key = form.elements.remind.value;
  const hasTime = Boolean(readTimeField(form.elements.time));
  let text = "";
  if (key === "default") text = hasTime ? "Using your default from Settings." : "";
  else if (NEEDS_TIME(key) && !hasTime) text = "Add a time above so this can ring, or pick Custom.";
  hint.textContent = text;
  hint.hidden = !text;
}

/**
 * Handle clicks inside an editor (the Remind me chips). Returns true if it
 * handled the click, so the view can stop there.
 */
export function editorClick(e) {
  const chip = e.target.closest?.("[data-remind]");
  const form = chip?.closest("[data-edit-form]");
  if (!form) return false;
  const key = chip.dataset.remind;
  form.elements.remind.value = key;
  for (const c of form.querySelectorAll("[data-remind]")) c.setAttribute("aria-pressed", String(c === chip));
  const box = form.querySelector("[data-remind-custom]");
  const custom = key === "custom";
  box.hidden = !custom;
  for (const input of box.querySelectorAll("input")) input.required = custom;
  updateRemindHint(form);
  if (custom) box.querySelector("input")?.focus();
  return true;
}

/* ------------------------------ Editor ----------------------------- */
export function editFormHtml(task, settings) {
  const opt = ([v, label]) => `<option value="${v}" ${task.priority === v ? "selected" : ""}>${label}</option>`;
  return `
    <form class="edit-form" data-edit-form data-id="${escapeHtml(task.id)}">
      <input class="full" name="title" dir="auto" value="${escapeHtml(task.title)}" required maxlength="200" aria-label="Title" />
      <input type="date" name="date" value="${escapeHtml(task.date || "")}" aria-label="Date" />
      ${timeFieldHtml({ name: "time", value: task.time || "", settings, label: "Time" })}
      <select name="priority" aria-label="Priority">${PRIORITIES.map(opt).join("")}</select>
      <input name="category" value="${escapeHtml(task.category || "")}" placeholder="Category" maxlength="30" aria-label="Category" />
      ${remindHtml(task, settings)}
      <div class="row-actions">
        <button type="button" class="btn btn-small btn-danger" data-action="delete">Delete</button>
        <span class="spacer"></span>
        <button type="button" class="btn btn-small" data-action="cancel-edit">Cancel</button>
        <button type="submit" class="btn btn-small btn-primary" data-action="save-edit">Save</button>
      </div>
    </form>`;
}

/** The remind object the editor's chips describe (null = leave unchanged). */
function remindFromForm(form) {
  const key = String(form.elements.remind?.value || "default");
  if (key === "none" || key === "at" || key === "default") return { mode: key };
  const before = /^b(\d+)$/.exec(key);
  if (before) return normalizeRemind({ mode: "before", minutes: Number(before[1]) });
  if (key === "custom") {
    const at = localMs(form.elements.remindDate.value, readTimeField(form.elements.remindTime));
    return at === null ? null : { mode: "custom", at: new Date(at).toISOString() };
  }
  return null;
}

/** Read the editor's fields. Returns a patch for tasks.editTask(), or null if the title is empty. */
export function patchFromForm(form) {
  const fd = new FormData(form);
  const title = String(fd.get("title") || "").trim();
  if (!title) return null;
  const priority = String(fd.get("priority") || "medium");
  const patch = {
    title: title.slice(0, 200),
    date: fd.get("date") || null,
    time: readTimeField(form.elements.time) || null,
    priority: PRIORITIES.some(([v]) => v === priority) ? priority : "medium",
    category: String(fd.get("category") || "").trim().toLowerCase().slice(0, 30) || "general",
  };
  const remind = remindFromForm(form);
  if (remind) patch.remind = remind;
  return patch;
}

/** Focus the title field of a freshly rendered editor (cursor at the end), and set its hint. */
export function focusEditor(root = document) {
  const form = root.querySelector("[data-edit-form]");
  if (!form) return;
  updateRemindHint(form);
  const input = form.elements.title;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
