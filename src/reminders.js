/**
 * reminders.js — when each task's reminder rings, and the chrome.alarms that ring it.
 * Also the morning-summary alarm and the missed-reminder check.
 *
 * Each task with a reminder gets one alarm named "task-<id>". Used by every
 * view and the service worker, so it must not touch the DOM.
 *
 * The time comes from task.remind (see parser.js normalizeRemind):
 *   default → task time − Settings "Remind me" minutes
 *   at      → task time
 *   before  → task time − remind.minutes
 *   custom  → remind.at (an exact moment; also what a snooze sets)
 * Alarms are never set in the past. An offset reminder that is already past
 * (e.g. "1 hr before" with 20 min to go) rings at the task's time instead,
 * unless it already rang (task.remindedAt).
 */

import { getTasks, getSettings } from "./storage.js";
import { normalizeRemind } from "./parser.js";
import { localMs } from "./time.js";

const PREFIX = "task-";
const MIN = 60 * 1000;
export const MORNING_ALARM = "pyng-morning";

export const alarmName = (id) => PREFIX + id;
export const taskIdFromAlarm = (name) =>
  name && name.startsWith(PREFIX) ? name.slice(PREFIX.length) : null;

/** A task's local date + time as a timestamp (ms), or null. */
export const taskTimestamp = (task) => (task ? localMs(task.date, task.time) : null);

/** The task's remind setting, always valid ({ mode: "default" } if missing). */
export const remindOf = (task) => normalizeRemind(task?.remind);

/** Minutes before the task's time for offset modes; null for "none" / "custom". */
function offsetMinutes(remind, settings) {
  if (remind.mode === "at") return 0;
  if (remind.mode === "before") return remind.minutes;
  if (remind.mode === "default") return Number(settings?.remindBefore) || 0;
  return null;
}

/**
 * When this task's reminder is due (ms). May be in the past.
 * Null if there is none: done, "none", or an offset with no date + time to count from.
 */
export function reminderDue(task, settings) {
  if (!task || task.status === "done") return null;
  const remind = remindOf(task);
  if (remind.mode === "none") return null;
  if (remind.mode === "custom") return Date.parse(remind.at);
  const at = taskTimestamp(task);
  return at === null ? null : at - offsetMinutes(remind, settings) * MIN;
}

/** Has the reminder that was due at `due` already rung? */
const rang = (task, due) => {
  const t = Date.parse(task.remindedAt || "");
  return !Number.isNaN(t) && t >= due;
};

/** The next time this task's reminder will ring (ms, in the future), or null. */
export function nextReminderAt(task, settings, now = Date.now()) {
  const due = reminderDue(task, settings);
  if (due === null) return null;
  if (due > now) return due;
  if (rang(task, due) || remindOf(task).mode === "custom") return null;
  const at = taskTimestamp(task);
  return at !== null && at > now ? at : null;
}

/** Clear any existing alarm for this task. */
export async function clearReminder(id) {
  await chrome.alarms.clear(alarmName(id));
}

/** Set (or reset) the alarm for one task from its remind setting. */
export async function setReminder(task, { settings } = {}) {
  await clearReminder(task.id);
  const when = nextReminderAt(task, settings || (await getSettings()));
  if (when !== null) await chrome.alarms.create(alarmName(task.id), { when });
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

/** Open tasks whose reminder was due in (since, now] and hasn't rung: missed while Chrome was closed. */
export function missedReminders(tasks, settings, since, now = Date.now()) {
  if (!since) return [];
  return tasks.filter((t) => {
    const due = reminderDue(t, settings);
    return due !== null && due > since && due <= now && !rang(t, due);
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
