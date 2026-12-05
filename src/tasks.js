/**
 * tasks.js — task actions shared by every view and the service worker.
 *
 * Each action keeps storage and alarms in step: save → set/clear reminder.
 * No DOM, no window: the background service worker imports this too.
 */

import * as store from "./storage.js";
import { parseTasks } from "./parser.js";
import { setReminder, clearReminder, rebuildReminders } from "./reminders.js";

export const STATUSES = ["todo", "doing", "done"];

/** Save brand-new task objects and schedule their reminders. */
export async function saveNewTasks(tasks) {
  if (!tasks.length) return;
  await store.addTasks(tasks);
  await Promise.all(tasks.map(setReminder));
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

export async function removeTask(id) {
  await clearReminder(id);
  await store.deleteTask(id);
}

/** Apply a "Plan my day" result: Map(id → "HH:MM") on the given date. */
export async function applyPlan(plan, date) {
  for (const [id, time] of plan) await editTask(id, { date, time });
}

/** Merge already-validated tasks (imported ones replace the same id). */
export async function mergeTasks(incoming) {
  const byId = new Map((await store.getTasks()).map((t) => [t.id, t]));
  incoming.forEach((t) => byId.set(t.id, t));
  await store.saveTasks([...byId.values()]);
  await rebuildReminders();
}
