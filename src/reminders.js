/**
 * reminders.js — create, clear and rebuild chrome.alarms for tasks.
 *
 * Each timed task gets one alarm named "task-<id>". Used by both the app tab
 * and the service worker, so it must not touch the DOM.
 */

import { getTasks } from "./storage.js";

const PREFIX = "task-";

export const alarmName = (id) => PREFIX + id;
export const taskIdFromAlarm = (name) =>
  name && name.startsWith(PREFIX) ? name.slice(PREFIX.length) : null;

/** Convert a task's local date + time into a timestamp (ms), or null. */
export function taskTimestamp(task) {
  if (!task || !task.date || !task.time) return null;
  const [y, m, d] = task.date.split("-").map(Number);
  const [hh, mm] = task.time.split(":").map(Number);
  const when = new Date(y, m - 1, d, hh, mm, 0, 0);
  const ts = when.getTime();
  return Number.isNaN(ts) ? null : ts;
}

/** Clear any existing alarm for this task. */
export async function clearReminder(id) {
  await chrome.alarms.clear(alarmName(id));
}

/**
 * Set (or reset) the alarm for one task. Skips tasks that are done,
 * have no date/time, or are in the past.
 */
export async function setReminder(task) {
  await clearReminder(task.id);
  if (task.status === "done") return;
  const when = taskTimestamp(task);
  if (!when || when <= Date.now()) return;
  await chrome.alarms.create(alarmName(task.id), { when });
}

/** Wipe every task alarm and recreate them from storage. */
export async function rebuildReminders() {
  const all = await chrome.alarms.getAll();
  await Promise.all(
    all.filter((a) => a.name.startsWith(PREFIX)).map((a) => chrome.alarms.clear(a.name))
  );
  const tasks = await getTasks();
  await Promise.all(tasks.map(setReminder));
}
