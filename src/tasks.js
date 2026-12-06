/**
 * tasks.js — task actions shared by every view and the service worker.
 *
 * Each action keeps storage and alarms in step: save → set/clear reminder.
 * No DOM, no window: the background service worker imports this too.
 */

import * as store from "./storage.js";
import { parseTasks, planDay, localDate, localTime } from "./parser.js";
import { setReminder, clearReminder, rebuildReminders, taskTimestamp } from "./reminders.js";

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
 * Snooze: move the task `minutes` later and remind exactly then (the
 * "Remind me before" offset doesn't apply to a snooze).
 *   fromTaskTime: start from the task's own time if that's later than now
 *   roundTo:      round the new time up to the next multiple of this many minutes
 * Returns the updated task, or null.
 */
export async function snoozeTask(id, minutes, { fromTaskTime = false, roundTo = 1 } = {}) {
  const current = (await store.getTasks()).find((t) => t.id === id);
  if (!current) return null;
  let base = Date.now();
  if (fromTaskTime) base = Math.max(base, taskTimestamp(current) ?? 0);
  const at = new Date(base + minutes * 60 * 1000);
  at.setSeconds(0, 0);
  if (roundTo > 1) at.setMinutes(Math.ceil(at.getMinutes() / roundTo) * roundTo); // rolls over the hour/day
  const updated = await store.updateTask(id, { date: localDate(at), time: localTime(at) });
  if (updated && updated.status !== "done") await setReminder(updated, { at: at.getTime() });
  return updated;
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
