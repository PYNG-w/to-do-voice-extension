/**
 * rows.js — task-row helpers shared by the popup, the board and the side panel.
 *
 *   rowActionsHtml(task, settings)          → Edit / Snooze / Delete icon buttons
 *   bellHtml(task, settings)                → "🔔 6:50 AM" while a reminder is still to ring
 *   const toast = createToast(el)           → toast.show(msg, { action, onAction, type, sticky })
 *   deleteWithUndo(ids, toast, message)     → delete now, "Undo" for 5 s
 *   const snoozer = createSnoozeMenu({…})   → the ⏰ button's inline chips (see below)
 *
 * Buttons carry data-action="edit" | "snooze" | "delete"; each view wires
 * edit/delete. createSnoozeMenu handles everything "snooze".
 */

import * as actions from "./tasks.js";
import { localDate } from "./parser.js";
import { isOverdue, escapeHtml } from "./format.js";
import { reminderDue, nextReminderAt, taskTimestamp } from "./reminders.js";
import { moment, formatTime, hhmmOf, localMs } from "./time.js";
import { timeFieldHtml, readTimeField } from "./editor.js";

export const UNDO_MS = 5000;
const MIN = 60 * 1000;
const DUE_SOON_MS = 5 * MIN; // the ⏰ button shows from 5 minutes before

const svg = (body, size = 18) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  edit: svg(`<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>`),
  snooze: svg(`<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>`),
  delete: svg(`<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>`),
  bell: svg(`<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>`, 12),
};

/**
 * Show ⏰ only when it matters: not done, and its reminder or its own time is
 * due within 5 minutes (or already past), or it's overdue.
 */
export function canSnooze(task, settings, now = Date.now()) {
  if (task.status === "done") return false;
  const soon = now + DUE_SOON_MS;
  const due = reminderDue(task, settings);
  const at = taskTimestamp(task);
  return (due !== null && due <= soon) || (at !== null && at <= soon) || isOverdue(task);
}

/** Icon buttons for the right side of a row. Done tasks only get Delete. */
export function rowActionsHtml(task, settings) {
  const btn = (action, label, extra = "") =>
    `<button type="button" class="icon-action${extra}" data-action="${action}" aria-label="${label}" title="${label}">${ICONS[action]}</button>`;
  const buttons = [];
  if (task.status !== "done") buttons.push(btn("edit", "Edit task"));
  if (canSnooze(task, settings)) buttons.push(btn("snooze", "Snooze reminder"));
  buttons.push(btn("delete", "Delete task", " danger"));
  return `<div class="task-actions">${buttons.join("")}</div>`;
}

/** Bell + reminder time for the meta line, while the reminder is still to ring. "" otherwise. */
export function bellHtml(task, settings) {
  const at = nextReminderAt(task, settings);
  if (at === null) return "";
  const label = moment(at, settings);
  return `<span class="bell" title="Reminder: ${escapeHtml(label)}">${ICONS.bell}<span class="visually-hidden">Reminder </span>${escapeHtml(label)}</span>`;
}

/**
 * A toast in `el`, which must contain [data-toast-text] and [data-toast-action].
 * Keep `el` in the DOM (role="status") so screen readers hear each message.
 */
export function createToast(el) {
  const text = el.querySelector("[data-toast-text]");
  const button = el.querySelector("[data-toast-action]");
  // "Which task?" buttons go in a box after the action button (made here; no HTML needed).
  const choiceBox = document.createElement("div");
  choiceBox.className = "toast-choices";
  choiceBox.hidden = true;
  el.append(choiceBox);
  let timer = null;
  let onAction = null;

  function hide() {
    clearTimeout(timer);
    onAction = null;
    el.classList.remove("show");
    text.textContent = "";
    choiceBox.replaceChildren();
    choiceBox.hidden = true;
  }

  button.addEventListener("click", () => {
    const fn = onAction;
    hide();
    fn?.();
  });

  return {
    /**
     * Show a message (newlines start new lines).
     * { action: "Undo", onAction, sticky, type: "error", duration,
     *   choices: [{ label, onChoose }] }  — choices stay up for 20 s; action then acts as "Cancel".
     */
    show(message, { action, onAction: fn, sticky = false, type = "info", duration = 4000, choices = [] } = {}) {
      clearTimeout(timer);
      text.textContent = message;
      button.hidden = !action;
      button.textContent = action || "";
      onAction = fn || null;
      choiceBox.replaceChildren(
        ...choices.map(({ label, onChoose }) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = label;
          b.title = label;
          b.addEventListener("click", () => {
            hide();
            onChoose();
          });
          return b;
        })
      );
      choiceBox.hidden = !choices.length;
      el.classList.toggle("error", type === "error");
      el.classList.toggle("show", Boolean(message));
      const ms = choices.length ? 20000 : action ? UNDO_MS : type === "error" ? 8000 : duration;
      if (message && !sticky) timer = setTimeout(hide, ms);
      if (choices.length) choiceBox.querySelector("button").focus({ preventScroll: true });
    },
    hide,
    get visible() {
      return el.classList.contains("show");
    },
    get hasAction() {
      return Boolean(onAction) || !choiceBox.hidden;
    },
  };
}

/** Delete now; "Undo" puts the tasks (and their reminders) back. Returns the removed tasks. */
export async function deleteWithUndo(ids, toast, message = "Task deleted") {
  const removed = await actions.removeTasks(ids);
  if (removed.length) toast.show(message, { action: "Undo", onAction: () => actions.restoreTasks(removed) });
  return removed;
}

/* ------------------------------ Snooze ----------------------------- */

/** "9:00 PM" → "9 PM" for chip labels ("21:00" stays as is). */
const shortTime = (hhmm, settings) => formatTime(hhmm, settings).replace(":00 ", " ");

/**
 * Snooze choices, all counted from now: 10 min · 1 hour · Tonight 9 PM
 * (until 8 PM) · Tomorrow 9 AM. Each is { key, label, at (ms) }.
 */
export function snoozeOptions(settings, now = new Date()) {
  const minute = Math.ceil(now.getTime() / MIN) * MIN;
  const opts = [
    { key: "10m", label: "10 min", at: minute + 10 * MIN },
    { key: "1h", label: "1 hour", at: minute + 60 * MIN },
  ];
  if (now.getHours() < 20) {
    const tonight = new Date(now);
    tonight.setHours(21, 0, 0, 0);
    opts.push({ key: "tonight", label: `Tonight ${shortTime("21:00", settings)}`, at: tonight.getTime() });
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  opts.push({ key: "tomorrow", label: `Tomorrow ${shortTime("09:00", settings)}`, at: tomorrow.getTime() });
  return opts;
}

/** The chips that replace a row's meta line while its ⏰ menu is open. */
export function snoozeMenuHtml(task, settings) {
  const next = new Date();
  next.setHours(next.getHours() + 1, 0, 0, 0);
  const chips = snoozeOptions(settings)
    .map((o) => `<button type="button" class="chip" data-action="snooze-to" data-key="${o.key}">${escapeHtml(o.label)}</button>`)
    .join("");
  return `
    <div class="snooze-menu" role="group" aria-label="Snooze reminder for ${escapeHtml(task.title)}">
      ${chips}
      <button type="button" class="chip" data-action="snooze-pick" aria-expanded="false">Pick time…</button>
      <form class="snooze-pick" data-snooze-form hidden>
        <input type="date" name="date" value="${localDate()}" min="${localDate()}" required aria-label="Snooze until date" />
        ${timeFieldHtml({ name: "time", value: hhmmOf(next), settings, label: "Snooze until time", required: true })}
        <button type="submit" class="btn btn-small btn-primary">Set</button>
      </form>
    </div>`;
}

/** Snooze the reminder to `at` (ms) from now on; toast "Reminder snoozed to 6:30 AM · Undo". */
export async function snoozeWithUndo(task, at, settings, toast) {
  const before = task.remind || { mode: "default" };
  const updated = await actions.snoozeReminder(task.id, at);
  if (!updated) {
    toast.show("Pick a time in the future.", { type: "error" });
    return null;
  }
  const label = moment(Date.parse(updated.remind.at), settings);
  toast.show(`Reminder snoozed to ${label}`, {
    action: "Undo",
    onAction: () => actions.editTask(task.id, { remind: before }),
  });
  return updated;
}

/**
 * The ⏰ menu for one list. Clicking ⏰ swaps that row's meta line for the
 * snooze chips (the view's row renderer checks `snoozer.openId`). A chip, or
 * "Pick time…" + Set, snoozes; Escape or a click elsewhere closes it.
 *
 *   container   element whose rows carry data-id (event delegation)
 *   rowSelector e.g. ".pp-row"
 *   getTask(id), getSettings(), toast
 *   renderList() redraw the rows now (bypassing the view's "editor open" guard)
 *   afterSnooze(id) reload + put focus somewhere sensible
 */
export function createSnoozeMenu({ container, rowSelector, getTask, getSettings, toast, renderList, afterSnooze }) {
  let openId = null;
  const rowOf = (id) => container.querySelector(`${rowSelector}[data-id="${CSS.escape(id)}"]`);
  const idOf = (el) => el?.closest?.(rowSelector)?.dataset.id;

  function open(id) {
    openId = id;
    renderList();
    rowOf(id)?.querySelector(".snooze-menu .chip")?.focus();
  }

  function close({ focus = false } = {}) {
    if (!openId) return;
    const id = openId;
    openId = null;
    renderList();
    if (focus) rowOf(id)?.querySelector('[data-action="snooze"]')?.focus();
  }

  async function snoozeTo(id, at) {
    const task = getTask(id);
    openId = null;
    if (task) await snoozeWithUndo(task, at, getSettings(), toast);
    await afterSnooze(id);
  }

  container.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-action]");
    const id = idOf(el);
    if (!id) return;
    switch (el.dataset.action) {
      case "snooze":
        if (openId === id) close({ focus: true });
        else open(id);
        return;
      case "snooze-to": {
        const opt = snoozeOptions(getSettings()).find((o) => o.key === el.dataset.key);
        if (opt) snoozeTo(id, opt.at);
        return;
      }
      case "snooze-pick": {
        const form = el.parentElement.querySelector("[data-snooze-form]");
        form.hidden = !form.hidden;
        el.setAttribute("aria-expanded", String(!form.hidden));
        if (!form.hidden) form.elements.time.focus();
        return;
      }
    }
  });

  container.addEventListener("submit", (e) => {
    const form = e.target.closest?.("[data-snooze-form]");
    if (!form) return;
    e.preventDefault();
    const at = localMs(form.elements.date.value, readTimeField(form.elements.time));
    if (at === null || at <= Date.now()) {
      form.elements.time.setCustomValidity("Pick a time in the future");
      form.elements.time.reportValidity();
      return;
    }
    snoozeTo(idOf(form), at);
  });

  // Escape closes (capture: before the view's own Escape handling).
  document.addEventListener(
    "keydown",
    (e) => {
      if (!openId || e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close({ focus: true });
    },
    true
  );

  // A click anywhere except the open menu (or its own ⏰) closes it.
  // Compare by id: a re-render may have detached the clicked element already.
  document.addEventListener("click", (e) => {
    if (!openId) return;
    const t = e.target;
    const inside = idOf(t) === openId && t.closest?.('.snooze-menu, [data-action="snooze"]');
    if (!inside) close();
  });

  return {
    get openId() {
      return openId;
    },
    close,
  };
}
