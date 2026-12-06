/**
 * format.js — small display helpers shared by the app tab, side panel and
 * welcome page: HTML escaping, friendly dates, overdue check, sorting.
 */

import { localDate } from "./parser.js";
import { formatTime } from "./time.js";

/** Escape user text before putting it into innerHTML. */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseLocalDate(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** "Fri 4 Dec" */
export function shortDate(date = new Date()) {
  return date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** "Today", "Tomorrow", "Yesterday" or "Sat 5 Dec". */
export function friendlyDate(ymd) {
  if (ymd === localDate()) return "Today";
  if (ymd === localDate(new Date(Date.now() + 86400000))) return "Tomorrow";
  if (ymd === localDate(new Date(Date.now() - 86400000))) return "Yesterday";
  return shortDate(parseLocalDate(ymd));
}

/** Not done, and its date (or today's time) has passed. */
export function isOverdue(task) {
  if (task.status === "done" || !task.date) return false;
  const today = localDate();
  if (task.date < today) return true;
  if (task.date === today && task.time) {
    const [h, m] = task.time.split(":").map(Number);
    const now = new Date();
    return h * 60 + m < now.getHours() * 60 + now.getMinutes();
  }
  return false;
}

/** Sort by date, then time; undated/untimed last. */
export function compareTasks(a, b) {
  const da = a.date || "9999-99-99";
  const db = b.date || "9999-99-99";
  if (da !== db) return da < db ? -1 : 1;
  const ta = a.time || "99:99";
  const tb = b.time || "99:99";
  if (ta !== tb) return ta < tb ? -1 : 1;
  return (a.createdAt || "").localeCompare(b.createdAt || "");
}

/* ------------------------------------------------------------------ */
/* Views: the one definition of Today / Upcoming / Overdue / Done,      */
/* shared by the popup, board, side panel and toolbar badge.            */
/* ------------------------------------------------------------------ */

const completedOn = (task, ymd) => Boolean(task.completedAt) && localDate(new Date(task.completedAt)) === ymd;

/**
 * Is `task` in `view`?
 *  today:    dated today (any status). Undated tasks count as today while open,
 *            and when done only if they were completed today.
 *  upcoming: dated after today.
 *  overdue:  not done, and its date (or today's time) has passed.
 *  done:     completed today, whatever its date.
 *  all:      everything.
 */
export function inView(task, view, today = localDate()) {
  switch (view) {
    case "today":
      if (task.date) return task.date === today;
      return task.status !== "done" || completedOn(task, today);
    case "upcoming":
      return Boolean(task.date) && task.date > today;
    case "overdue":
      return isOverdue(task);
    case "done":
      return task.status === "done" && completedOn(task, today);
    default:
      return true;
  }
}

/** Tasks in a view, sorted: open first by date/time, then done; the Done view is newest first. */
export function tasksInView(tasks, view) {
  const today = localDate();
  const list = tasks.filter((t) => inView(t, view, today));
  if (view === "done") return list.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  const open = list.filter((t) => t.status !== "done").sort(compareTasks);
  const done = list.filter((t) => t.status === "done").sort(compareTasks);
  return [...open, ...done];
}

/** Tab counts: open tasks for today / upcoming / overdue, and tasks done today. */
export function viewCounts(tasks) {
  const today = localDate();
  const count = (view, openOnly) =>
    tasks.filter((t) => inView(t, view, today) && (!openOnly || t.status !== "done")).length;
  return { today: count("today", true), upcoming: count("upcoming", true), overdue: count("overdue", true), done: count("done") };
}

/** Side panel list: open tasks for today plus anything overdue. Sorted. */
export function todaysOpenTasks(tasks) {
  const today = localDate();
  return tasks
    .filter((t) => t.status !== "done" && (inView(t, "today", today) || isOverdue(t)))
    .sort(compareTasks);
}

/** Tasks completed today, oldest first (the "What I did today" log). */
export function doneToday(tasks) {
  return tasksInView(tasks, "done").reverse();
}

/** "10:00 AM" for today's view, "Mon, 8 Dec · 10:00 AM" elsewhere (or just the date). */
export function whenLabel(task, settings, { withDate = true } = {}) {
  const time = task.time ? formatTime(task.time, settings) : "";
  if (!withDate || !task.date) return time;
  const day = parseLocalDate(task.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const [wd, ...rest] = day.split(" ");
  const date = `${wd}, ${rest.join(" ")}`;
  return time ? `${date} · ${time}` : date;
}

/** Time-of-day greeting. */
export function greetingWord(date = new Date()) {
  const h = date.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : h < 21 ? "Good evening" : "Good night";
}
