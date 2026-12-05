/**
 * format.js — small display helpers shared by the app tab, side panel and
 * welcome page: HTML escaping, friendly dates, overdue check, sorting.
 */

import { localDate } from "./parser.js";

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

/** Time-of-day greeting. */
export function greetingWord(date = new Date()) {
  const h = date.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : h < 21 ? "Good evening" : "Good night";
}
