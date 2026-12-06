/**
 * tasks.js — task actions shared by every view and the service worker.
 *
 * Each action keeps storage and alarms in step: save → set/clear reminder.
 * No DOM, no window: the background service worker imports this too.
 */

import * as store from "./storage.js";
import { parseTasks, parseInput, planDay, localDate, normalizeRemind } from "./parser.js";
import { setReminder, clearReminder, rebuildReminders } from "./reminders.js";

export const STATUSES = ["todo", "doing", "done"];

/** Save brand-new task objects and schedule their reminders. */
export async function saveNewTasks(tasks) {
  if (!tasks.length) return;
  await store.addTasks(tasks);
  const settings = await store.getSettings();
  await Promise.all(tasks.map((t) => setReminder(t, { settings })));
}

/**
 * Parse text (AI if a key is set, plain otherwise) and save the result.
 * Returns { tasks, usedAI, error } from parser.parseTasks.
 */
export async function addFromText(text, settings) {
  const result = await parseTasks(text, settings);
  await saveNewTasks(result.tasks);
  return result;
}

/**
 * Everything typed or spoken in a view: either new tasks (saved here) or a
 * command about an existing task (returned for commands.runCommand / a chooser).
 * Returns parser.parseInput's result. The context menu uses addFromText instead.
 */
export async function handleInput(text, settings, { allowCommands = true } = {}) {
  const result = await parseInput(text, settings, await store.getTasks(), { allowCommands });
  if (result.kind === "add") await saveNewTasks(result.tasks);
  return result;
}

/** Move a task to todo / doing / done. */
export async function setTaskStatus(id, status) {
  if (!STATUSES.includes(status)) return null;
  const current = (await store.getTasks()).find((t) => t.id === id);
  if (!current || current.status === status) return current || null;
  const updated = await store.updateTask(id, {
    status,
    completedAt: status === "done" ? new Date().toISOString() : null,
  });
  if (status === "done") await clearReminder(id);
  else if (updated) await setReminder(updated);
  return updated;
}

/** Edit fields (title, date, time, …) and reschedule the reminder. */
export async function editTask(id, patch) {
  const updated = await store.updateTask(id, patch);
  if (updated) await setReminder(updated);
  return updated;
}

/** Next status in the cycle todo → doing → done → todo. */
export function nextStatus(status) {
  return STATUSES[(STATUSES.indexOf(status) + 1) % STATUSES.length];
}

/** Advance a task one step through todo → doing → done → todo. */
export async function cycleStatus(id) {
  const current = (await store.getTasks()).find((t) => t.id === id);
  return current ? setTaskStatus(id, nextStatus(current.status)) : null;
}

/**
 * Snooze the reminder to an exact moment (ms). The task's own date/time stay
 * as they are: only task.remind changes (to a custom reminder).
 * Returns the updated task, or null (missing, done, or `at` not in the future).
 */
export async function snoozeReminder(id, at) {
  const when = new Date(at);
  when.setSeconds(0, 0);
  const current = (await store.getTasks()).find((t) => t.id === id);
  if (!current || current.status === "done" || when.getTime() <= Date.now()) return null;
  const updated = await store.updateTask(id, { remind: { mode: "custom", at: when.toISOString() } });
  if (updated) await setReminder(updated);
  return updated;
}

/** Snooze the reminder `minutes` from now (the notification's Snooze button). */
export function snoozeFor(id, minutes) {
  const at = Math.ceil(Date.now() / 60000) * 60000 + minutes * 60 * 1000;
  return snoozeReminder(id, at);
}

/** Record that these tasks' reminders just rang (one write), so they never ring twice. */
export async function markReminded(ids, at = new Date()) {
  const hit = new Set(ids);
  if (!hit.size) return;
  const iso = at.toISOString();
  const tasks = await store.getTasks();
  await store.saveTasks(tasks.map((t) => (hit.has(t.id) ? { ...t, remindedAt: iso } : t)));
}

/**
 * One-off data upgrade: tasks saved before per-task reminders get
 * remind = { mode: "default" } (the Settings default, as before); broken
 * values are repaired the same way. Saves only if something changed.
 */
export async function migrateTasks() {
  const tasks = await store.getTasks();
  let changed = false;
  const next = tasks.map((t) => {
    const remind = normalizeRemind(t.remind);
    if (JSON.stringify(remind) === JSON.stringify(t.remind) && "remindedAt" in t) return t;
    changed = true;
    return { ...t, remind, remindedAt: t.remindedAt ?? null };
  });
  if (changed) await store.saveTasks(next);
  return changed;
}

/** Delete one task. Returns the removed task (for Undo) or null. */
export async function removeTask(id) {
  const [removed] = await removeTasks([id]);
  return removed || null;
}

/** Delete several tasks in one write. Returns the removed tasks (for Undo). */
export async function removeTasks(ids) {
  const drop = new Set(ids);
  const tasks = await store.getTasks();
  const removed = tasks.filter((t) => drop.has(t.id));
  if (!removed.length) return [];
  await Promise.all(removed.map((t) => clearReminder(t.id)));
  await store.saveTasks(tasks.filter((t) => !drop.has(t.id)));
  return removed;
}

/** Undo a delete: put the tasks back (unless they already exist) with their reminders. */
export async function restoreTasks(removed) {
  const existing = new Set((await store.getTasks()).map((t) => t.id));
  const back = removed.filter((t) => !existing.has(t.id));
  await saveNewTasks(back);
  return back;
}

/** Apply a "Plan my day" result: Map(id → "HH:MM") on the given date. */
export async function applyPlan(plan, date) {
  for (const [id, time] of plan) await editTask(id, { date, time });
}

/**
 * "Plan my day": let the AI give today's open tasks (undated or due today)
 * a time slot, then save them. Returns how many tasks were scheduled
 * (0 if there was nothing to plan). Throws AIError / Error on failure.
 */
export async function planToday(tasks, settings) {
  const today = localDate();
  const open = tasks.filter((t) => t.status !== "done" && (!t.date || t.date === today));
  if (!open.length) return 0;
  const plan = await planDay(open, settings);
  await applyPlan(plan, today);
  return plan.size;
}

/** Merge already-validated tasks (imported ones replace the same id). */
export async function mergeTasks(incoming) {
  const byId = new Map((await store.getTasks()).map((t) => [t.id, t]));
  incoming.forEach((t) => byId.set(t.id, t));
  await store.saveTasks([...byId.values()]);
  await rebuildReminders();
}
