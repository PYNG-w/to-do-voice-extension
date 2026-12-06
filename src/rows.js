/**
 * rows.js — task-row helpers shared by the popup and the side panel.
 *
 *   rowActionsHtml(task)                    → Edit / Snooze / Delete icon buttons
 *   const toast = createToast(el)           → toast.show(msg, { action, onAction, type, sticky })
 *   deleteWithUndo(ids, toast, message)     → delete now, "Undo" for 5 s
 *   snoozeWithUndo(task, settings, toast)   → +1 h (next 15 min), "Snoozed to 4:15 PM · Undo"
 *
 * Buttons carry data-action="edit" | "snooze" | "delete"; each view wires the clicks.
 */

import * as actions from "./tasks.js";
import { localDate } from "./parser.js";
import { whenLabel } from "./format.js";

export const UNDO_MS = 5000;
const SNOOZE_MIN = 60;
const SNOOZE_ROUND = 15;

const svg = (body) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const ICONS = {
  edit: svg(`<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>`),
  snooze: svg(`<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>`),
  delete: svg(`<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>`),
};

/** Can this task be snoozed from a row? Needs a date and a time, and not done. */
export const canSnooze = (task) => task.status !== "done" && Boolean(task.date && task.time);

/** Icon buttons for the right side of a row. Done tasks only get Delete. */
export function rowActionsHtml(task) {
  const btn = (action, label, extra = "") =>
    `<button type="button" class="icon-action${extra}" data-action="${action}" aria-label="${label}" title="${label}">${ICONS[action]}</button>`;
  const buttons = [];
  if (task.status !== "done") buttons.push(btn("edit", "Edit task"));
  if (canSnooze(task)) buttons.push(btn("snooze", "Snooze 1 hour"));
  buttons.push(btn("delete", "Delete task", " danger"));
  return `<div class="task-actions">${buttons.join("")}</div>`;
}

/**
 * A toast in `el`, which must contain [data-toast-text] and [data-toast-action].
 * Keep `el` in the DOM (role="status") so screen readers hear each message.
 */
export function createToast(el) {
  const text = el.querySelector("[data-toast-text]");
  const button = el.querySelector("[data-toast-action]");
  let timer = null;
  let onAction = null;

  function hide() {
    clearTimeout(timer);
    onAction = null;
    el.classList.remove("show");
    text.textContent = "";
  }

  button.addEventListener("click", () => {
    const fn = onAction;
    hide();
    fn?.();
  });

  return {
    /** Show a message; { action: "Undo", onAction, sticky, type: "error", duration }. */
    show(message, { action, onAction: fn, sticky = false, type = "info", duration = 4000 } = {}) {
      clearTimeout(timer);
      text.textContent = message;
      button.hidden = !action;
      button.textContent = action || "";
      onAction = fn || null;
      el.classList.toggle("error", type === "error");
      el.classList.toggle("show", Boolean(message));
      if (message && !sticky) timer = setTimeout(hide, action ? UNDO_MS : type === "error" ? 8000 : duration);
    },
    hide,
    get visible() {
      return el.classList.contains("show");
    },
    get hasAction() {
      return Boolean(onAction);
    },
  };
}

/** Delete now; "Undo" puts the tasks (and their reminders) back. Returns the removed tasks. */
export async function deleteWithUndo(ids, toast, message = "Task deleted") {
  const removed = await actions.removeTasks(ids);
  if (removed.length) toast.show(message, { action: "Undo", onAction: () => actions.restoreTasks(removed) });
  return removed;
}

/** Snooze 1 hour (rounded up to the next 15 min); "Undo" restores the old date/time and reminder. */
export async function snoozeWithUndo(task, settings, toast) {
  if (!canSnooze(task)) return null;
  const before = { date: task.date, time: task.time };
  const updated = await actions.snoozeTask(task.id, SNOOZE_MIN, { fromTaskTime: true, roundTo: SNOOZE_ROUND });
  if (!updated) return null;
  const label = whenLabel(updated, settings, { withDate: updated.date !== localDate() });
  toast.show(`Snoozed to ${label}`, { action: "Undo", onAction: () => actions.editTask(task.id, before) });
  return updated;
}
