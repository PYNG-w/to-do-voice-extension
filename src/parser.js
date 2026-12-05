/**
 * parser.js — prompts, JSON validation and fallbacks.
 *
 * Turns free text (any language) into validated task objects, and builds the
 * "Plan my day" schedule. If the AI is unavailable or returns junk, it falls
 * back to a single plain task so the user never loses their input.
 */

import { chat, hasKey } from "./providers.js";

/* ----------------------------- Helpers ---------------------------- */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PRIORITIES = ["high", "medium", "low"];

/** Local YYYY-MM-DD for a Date (not UTC). */
export function localDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local HH:MM for a Date. */
export function localTime(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function newId() {
  return crypto.randomUUID();
}

/** Build a full task object with safe defaults. */
export function makeTask({ title, originalText, date, time, priority, category }) {
  return {
    id: newId(),
    title: String(title || "").trim().slice(0, 200) || "Untitled task",
    originalText: String(originalText || title || ""),
    date: DATE_RE.test(date || "") ? date : null,
    time: TIME_RE.test(time || "") ? time : null,
    priority: PRIORITIES.includes(priority) ? priority : "medium",
    category: String(category || "general").trim().toLowerCase().slice(0, 30) || "general",
    status: "todo",
    createdAt: new Date().toISOString(),
    completedAt: null,
  };
}

/** Plain fallback: the raw text becomes one task for today. */
export function plainTask(text) {
  return makeTask({ title: text, originalText: text, date: localDate() });
}

/** Safely parse JSON that might be wrapped in ```code fences```. */
function parseJsonLoose(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

/* --------------------------- Task parsing --------------------------- */

function nowString(tz) {
  const now = new Date();
  const weekday = now.toLocaleDateString("en-US", { weekday: "long", timeZone: tz });
  return `${localDate(now)} ${localTime(now)} (${weekday})`;
}

function taskSystemPrompt(settings) {
  const tz = settings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    "You convert a user's spoken or typed input into to-do tasks. " +
    "Input may be English, Urdu script, Roman Urdu, or mixed. " +
    `Now: ${nowString(tz)}, timezone ${tz}. ` +
    'Return JSON only: {"tasks":[{"title":short clear English title,"date":"YYYY-MM-DD"|null,' +
    '"time":"HH:MM" 24h|null,"priority":"high|medium|low","category":string}]}. ' +
    "Resolve aaj/today, kal/tomorrow, parson, subah≈09:00, dopahar≈13:00, shaam≈18:00, " +
    "raat≈21:00, 'X baje' from context. Split multiple tasks. No date → today."
  );
}

/** Validate the AI's {"tasks":[...]} payload. Returns task objects or null. */
export function validateTasks(payload, originalText) {
  if (!payload || !Array.isArray(payload.tasks) || payload.tasks.length === 0) return null;
  const today = localDate();
  const tasks = payload.tasks
    .filter((t) => t && typeof t.title === "string" && t.title.trim())
    .slice(0, 25) // sanity cap
    .map((t) =>
      makeTask({
        title: t.title,
        originalText,
        date: DATE_RE.test(t.date || "") ? t.date : today,
        time: t.time,
        priority: t.priority,
        category: t.category,
      })
    );
  return tasks.length ? tasks : null;
}

/**
 * Parse free text into tasks.
 * Returns { tasks, usedAI, error } — error is set when AI failed and we fell back.
 */
export async function parseTasks(text, settings) {
  const input = String(text || "").trim();
  if (!input) return { tasks: [], usedAI: false, error: null };

  if (!hasKey(settings)) {
    return { tasks: [plainTask(input)], usedAI: false, error: null };
  }

  try {
    const raw = await chat(
      [
        { role: "system", content: taskSystemPrompt(settings) },
        { role: "user", content: input },
      ],
      settings,
      { json: true }
    );
    const tasks = validateTasks(parseJsonLoose(raw), input);
    if (tasks) return { tasks, usedAI: true, error: null };
    return { tasks: [plainTask(input)], usedAI: false, error: new Error("AI reply wasn't valid; saved as a plain task.") };
  } catch (err) {
    // Missing/invalid key, rate limit, network… keep the user's text anyway.
    return { tasks: [plainTask(input)], usedAI: false, error: err };
  }
}

/* ----------------------------- Import ------------------------------ */

const STATUSES = ["todo", "doing", "done"];
const ID_RE = /^[\w-]{1,64}$/;

/**
 * Validate one task from an imported file. Keeps id/status/timestamps when
 * they're well-formed, otherwise fills safe defaults. Returns null if unusable.
 */
export function normalizeImportedTask(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.title !== "string" || !raw.title.trim()) return null;
  const base = makeTask(raw);
  const isIso = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
  base.id = typeof raw.id === "string" && ID_RE.test(raw.id) ? raw.id : base.id;
  base.status = STATUSES.includes(raw.status) ? raw.status : "todo";
  base.createdAt = isIso(raw.createdAt) ? raw.createdAt : base.createdAt;
  base.completedAt = base.status === "done" && isIso(raw.completedAt) ? raw.completedAt : null;
  if (base.status === "done" && !base.completedAt) base.completedAt = base.createdAt;
  return base;
}

/* --------------------------- Plan my day --------------------------- */

function planSystemPrompt(settings) {
  const tz = settings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    "You are a day planner. Given today's open tasks and the current time, assign each " +
    "task a realistic start time for TODAY, starting from now. Schedule high priority first, " +
    "then medium, then low. Leave 15-minute buffers between tasks. Estimate a sensible duration " +
    "for each task from its title. Keep times between now and 23:30; if a task can't fit, omit it. " +
    `Now: ${nowString(tz)}, timezone ${tz}. ` +
    'Return JSON only: {"plan":[{"id":"<task id>","time":"HH:MM"}]}.'
  );
}

/**
 * Ask the AI to schedule today's open tasks.
 * Returns a Map(id → "HH:MM") containing only valid, known ids. Throws AIError on failure.
 */
export async function planDay(tasks, settings) {
  const compact = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    priority: t.priority,
    category: t.category,
    currentTime: t.time,
    status: t.status,
  }));
  const raw = await chat(
    [
      { role: "system", content: planSystemPrompt(settings) },
      { role: "user", content: JSON.stringify({ now: localTime(), tasks: compact }) },
    ],
    settings,
    { json: true }
  );
  const payload = parseJsonLoose(raw);
  const known = new Set(tasks.map((t) => t.id));
  const result = new Map();
  if (payload && Array.isArray(payload.plan)) {
    for (const item of payload.plan) {
      if (item && known.has(item.id) && TIME_RE.test(item.time || "")) {
        result.set(item.id, item.time);
      }
    }
  }
  if (result.size === 0) throw new Error("The planner didn't return a usable schedule. Try again.");
  return result;
}
