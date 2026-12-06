/**
 * reminders.js — create, clear and rebuild chrome.alarms for tasks, plus the
 * morning-summary alarm and the missed-reminder check.
 *
 * Each timed task gets one alarm named "task-<id>". Used by every view and
 * the service worker, so it must not touch the DOM.
 *
 * When a reminder fires: the task's time minus settings.remindBefore minutes.
 * If that moment has passed but the task's time hasn't, it fires at the task's time.
 */

import { getTasks, getSettings } from "./storage.js";

const PREFIX = "task-";
export const MORNING_ALARM = "pyng-morning";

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

const offsetMs = (settings) => (Number(settings?.remindBefore) || 0) * 60 * 1000;

/** When this task's reminder is due (ms), ignoring whether that is in the past. Null if none. */
export function reminderDue(task, settings) {
  if (!task || task.status === "done") return null;
  const at = taskTimestamp(task);
  return at === null ? null : at - offsetMs(settings);
}

/** Clear any existing alarm for this task. */
export async function clearReminder(id) {
  await chrome.alarms.clear(alarmName(id));
}

/**
 * Set (or reset) the alarm for one task. Skips tasks that are done, have no
 * date/time, or whose time has passed. `at` (ms) forces an exact moment (snooze).
 */
export async function setReminder(task, { settings, at } = {}) {
  await clearReminder(task.id);
  if (task.status === "done") return;
  const now = Date.now();
  let when = at;
  if (!when) {
    const taskAt = taskTimestamp(task);
    if (!taskAt || taskAt <= now) return;
    const due = taskAt - offsetMs(settings || (await getSettings()));
    when = due > now ? due : taskAt;
  }
  if (when <= now) return;
  await chrome.alarms.create(alarmName(task.id), { when });
}

/** Wipe every task alarm and recreate them from storage (e.g. after "Remind me" changes). */
export async function rebuildReminders() {
  const all = await chrome.alarms.getAll();
  await Promise.all(
    all.filter((a) => a.name.startsWith(PREFIX)).map((a) => chrome.alarms.clear(a.name))
  );
  const [tasks, settings] = await Promise.all([getTasks(), getSettings()]);
  await Promise.all(tasks.map((t) => setReminder(t, { settings })));
}

/** Open tasks whose reminder was due in (since, now]: missed while Chrome was closed. */
export function missedReminders(tasks, settings, since, now = Date.now()) {
  if (!since) return [];
  return tasks.filter((t) => {
    const due = reminderDue(t, settings);
    return due !== null && due > since && due <= now;
  });
}

/** Schedule (or clear) the daily morning summary from settings. */
export async function scheduleMorningSummary(settings) {
  await chrome.alarms.clear(MORNING_ALARM);
  if (!settings?.morningSummary) return;
  const [hh, mm] = String(settings.morningTime || "09:00").split(":").map(Number);
  const next = new Date();
  next.setHours(hh || 0, mm || 0, 0, 0);
  if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
  await chrome.alarms.create(MORNING_ALARM, { when: next.getTime(), periodInMinutes: 24 * 60 });
}
