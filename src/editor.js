/**
 * editor.js — the inline task editor, shared by the board and the popup.
 *
 *   el.innerHTML = editFormHtml(task);      // <form data-edit-form> …
 *   const patch = patchFromForm(form);      // → fields for tasks.editTask(), or null
 *
 * Buttons carry data-action="save-edit" (submit) | "delete" | "cancel-edit";
 * each view wires those up itself. Enter submits (saves) natively.
 */

import { escapeHtml } from "./format.js";

const PRIORITIES = [
  ["high", "High"],
  ["medium", "Medium"],
  ["low", "Low"],
];

export function editFormHtml(task) {
  const opt = ([v, label]) => `<option value="${v}" ${task.priority === v ? "selected" : ""}>${label}</option>`;
  return `
    <form class="edit-form" data-edit-form data-id="${escapeHtml(task.id)}">
      <input class="full" name="title" dir="auto" value="${escapeHtml(task.title)}" required maxlength="200" aria-label="Title" />
      <input type="date" name="date" value="${escapeHtml(task.date || "")}" aria-label="Date" />
      <input type="time" name="time" value="${escapeHtml(task.time || "")}" aria-label="Time" />
      <select name="priority" aria-label="Priority">${PRIORITIES.map(opt).join("")}</select>
      <input name="category" value="${escapeHtml(task.category || "")}" placeholder="Category" maxlength="30" aria-label="Category" />
      <div class="row-actions">
        <button type="button" class="btn btn-small btn-danger" data-action="delete">Delete</button>
        <span class="spacer"></span>
        <button type="button" class="btn btn-small" data-action="cancel-edit">Cancel</button>
        <button type="submit" class="btn btn-small btn-primary" data-action="save-edit">Save</button>
      </div>
    </form>`;
}

/** Read the editor's fields. Returns a patch for tasks.editTask(), or null if the title is empty. */
export function patchFromForm(form) {
  const fd = new FormData(form);
  const title = String(fd.get("title") || "").trim();
  if (!title) return null;
  const priority = String(fd.get("priority") || "medium");
  return {
    title: title.slice(0, 200),
    date: fd.get("date") || null,
    time: fd.get("time") || null,
    priority: PRIORITIES.some(([v]) => v === priority) ? priority : "medium",
    category: String(fd.get("category") || "").trim().toLowerCase().slice(0, 30) || "general",
  };
}

/** Focus the title field of a freshly rendered editor (cursor at the end). */
export function focusEditor(root = document) {
  const input = root.querySelector("[data-edit-form] input[name=title]");
  if (!input) return;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
