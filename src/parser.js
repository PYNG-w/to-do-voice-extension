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

/* ---------------------------- Reminders --------------------------- */
/*
 * task.remind says when a task's reminder rings:
 *   { mode: "default" }                 Settings → "Remind me" (offset from the task's time)
 *   { mode: "none" }                    never
 *   { mode: "at" }                      at the task's time
 *   { mode: "before", minutes: 60 }     that many minutes before the task's time
 *   { mode: "custom", at: ISO string }  an exact moment (works without a task time; snooze uses it too)
 * reminders.js turns this into an alarm time.
 */
export const REMIND_MODES = ["none", "default", "at", "before", "custom"];
const MAX_BEFORE_MIN = 7 * 24 * 60;

/** Any value → a valid remind object. Unknown or broken values become { mode: "default" }. */
export function normalizeRemind(remind) {
  const mode = remind && typeof remind === "object" ? remind.mode : null;
  if (!REMIND_MODES.includes(mode)) return { mode: "default" };
  if (mode === "before") {
    const minutes = Math.round(Number(remind.minutes));
    return minutes > 0 && minutes <= MAX_BEFORE_MIN ? { mode, minutes } : { mode: "default" };
  }
  if (mode === "custom") {
    const at = Date.parse(remind.at);
    return Number.isNaN(at) ? { mode: "default" } : { mode, at: new Date(at).toISOString() };
  }
  return { mode };
}

function newId() {
  return crypto.randomUUID();
}

/** Build a full task object with safe defaults. */
export function makeTask({ title, originalText, date, time, priority, category, remind }) {
  return {
    id: newId(),
    title: String(title || "").trim().slice(0, 200) || "Untitled task",
    originalText: String(originalText || title || ""),
    date: DATE_RE.test(date || "") ? date : null,
    time: TIME_RE.test(time || "") ? time : null,
    priority: PRIORITIES.includes(priority) ? priority : "medium",
    category: String(category || "general").trim().toLowerCase().slice(0, 30) || "general",
    status: "todo",
    remind: normalizeRemind(remind),
    remindedAt: null, // when its reminder last rang (ISO), so it never rings twice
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

const TASK_SCHEMA =
  '{"title":short clear title (English, or the user\'s Roman Urdu if they wrote it that way),' +
  '"date":"YYYY-MM-DD"|null,"time":"HH:MM" 24h|null,"priority":"high|medium|low","category":string,' +
  '"remind":null|{"type":"in","minutes":N}|{"type":"before","minutes":N}|{"type":"at","date":"YYYY-MM-DD","time":"HH:MM"}}';

const TASK_RULES =
  "Resolve aaj/today, kal/tomorrow, parson, subah≈09:00, dopahar≈13:00, shaam≈18:00, " +
  "raat≈21:00, 'X baje', 'saarhe X' (X:30), 'sawa X' (X:15), 'paune X' (X-1:45) from context. " +
  "Split multiple tasks. No date → today. " +
  "Reminders (English, Urdu script, Roman Urdu or mixed): " +
  "'remind me in 30 min', '30 minute baad yaad dilana', 'aadhe ghante mein remind karna' → {\"type\":\"in\",\"minutes\":30}; " +
  "'10 min before', '10 minute pehle yaad dilana', 'ek ghanta pehle' → {\"type\":\"before\",\"minutes\":10 or 60}; " +
  "'remind me at 6:30', 'saarhe 6 baje yaad dilana', 'kal subah 9 baje remind karna' → {\"type\":\"at\",\"date\",\"time\"}. " +
  "A reminder phrase belongs to the task it is said with. " +
  "NEVER put reminder words (remind, reminder, yaad dilana, pehle/before, baad/in N minutes) in the title. " +
  "No reminder mentioned → \"remind\": null.";

function taskSystemPrompt(settings) {
  const tz = settings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    "You convert a user's spoken or typed input into to-do tasks. " +
    "Input may be English, Urdu script, Roman Urdu, or mixed. " +
    `Now: ${nowString(tz)}, timezone ${tz}. ` +
    `Return JSON only: {"tasks":[${TASK_SCHEMA}]}. ` +
    TASK_RULES
  );
}

/* ------------------------- Spoken reminders ------------------------ */

const MIN = 60 * 1000;
export const MAX_REMIND_AHEAD_MS = 30 * 24 * 60 * MIN; // reminders at most 30 days ahead

/** A Date → ISO, rounded up to the next whole minute. */
const minuteIso = (ms) => new Date(Math.ceil(ms / MIN) * MIN).toISOString();

/**
 * The AI's "remind" for one task → a task.remind object (or "default").
 *   in N      → custom, now + N minutes
 *   before N  → before N minutes (needs the task's date + time; otherwise like "in")
 *   at d t    → custom at that moment (date defaults to the task's date, then today)
 * Anything invalid, in the past or more than 30 days ahead → { mode: "default" }.
 */
export function remindFromAI(remind, task, now = Date.now()) {
  if (!remind || typeof remind !== "object") return { mode: "default" };
  const minutes = Math.round(Number(remind.minutes));
  const custom = (ms) =>
    ms > now && ms - now <= MAX_REMIND_AHEAD_MS ? { mode: "custom", at: minuteIso(ms) } : { mode: "default" };
  if (remind.type === "in" && minutes > 0) return custom(now + minutes * MIN);
  if (remind.type === "before" && minutes > 0) {
    if (task.date && task.time) return normalizeRemind({ mode: "before", minutes });
    return custom(now + minutes * MIN);
  }
  if (remind.type === "at" && TIME_RE.test(remind.time || "")) {
    const date = DATE_RE.test(remind.date || "") ? remind.date : task.date || localDate(new Date(now));
    const [y, m, d] = date.split("-").map(Number);
    const [hh, mm] = remind.time.split(":").map(Number);
    return custom(new Date(y, m - 1, d, hh, mm).getTime());
  }
  return { mode: "default" };
}

// Reminder phrases the AI should have left out of the title; removed if it didn't.
const REMIND_TAIL_RES = [
  /[\s,;.–-]*\b(?:and\s+)?remind(?:\s+me)?\b.*$/i,
  /[\s,;.–-]*\b(?:aur\s+)?(?:\d+|ek|do|teen|aadh[ae]|adh[ae]|saarhe|sawa|paune)?[^,;.]*\b(?:yaad\s+dil\w*|remind\s+kar\w*)\b.*$/i,
  /[\s,;.–-]*\b\d+\s*(?:min(?:ute)?s?|hours?|ghant[ae])\s+(?:before|pehle)\b.*$/i,
];

/** Strip a leftover reminder phrase from the end of a title ("Gym, remind me in 5 min" → "Gym"). */
export function cleanTitle(title) {
  let out = String(title || "").trim();
  for (const re of REMIND_TAIL_RES) out = out.replace(re, "").trim();
  return out || String(title || "").trim();
}

/** Validate the AI's {"tasks":[...]} payload. Returns task objects or null. */
export function validateTasks(payload, originalText, now = Date.now()) {
  if (!payload || !Array.isArray(payload.tasks) || payload.tasks.length === 0) return null;
  const today = localDate(new Date(now));
  const tasks = payload.tasks
    .filter((t) => t && typeof t.title === "string" && t.title.trim())
    .slice(0, 25) // sanity cap
    .map((t) => {
      const task = makeTask({
        title: cleanTitle(t.title),
        originalText,
        date: DATE_RE.test(t.date || "") ? t.date : today,
        time: t.time,
        priority: t.priority,
        category: t.category,
      });
      task.remind = remindFromAI(t.remind, task, now);
      return task;
    });
  return tasks.length ? tasks : null;
}

/** Ask the AI with a system prompt; returns the parsed JSON (or null). Throws on network/API errors. */
async function askJson(system, user, settings) {
  const raw = await chat(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    settings,
    { json: true }
  );
  return parseJsonLoose(raw);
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
    const tasks = validateTasks(await askJson(taskSystemPrompt(settings), input, settings), input);
    if (tasks) return { tasks, usedAI: true, error: null };
    return { tasks: [plainTask(input)], usedAI: false, error: new Error("AI reply wasn't valid; saved as a plain task.") };
  } catch (err) {
    // Missing/invalid key, rate limit, network… keep the user's text anyway.
    return { tasks: [plainTask(input)], usedAI: false, error: err };
  }
}

/* -------------------------- Voice commands -------------------------- */
/*
 * "gym 20 minute baad", "snooze gym 1 hour", "meeting kal 4 baje pe shift karo",
 * "gym done", "gym ho gaya", "delete gym task".
 *
 * Task titles go to the AI only when the input sounds like a command
 * (looksLikeCommand). Everything else uses the add-only prompt above.
 */
export const COMMAND_ACTIONS = ["snooze", "reschedule", "complete", "delete"];

const COMMAND_RE =
  /\b(done|complete[ds]?|finish(?:ed)?|ho\s?gay[ai]|kar\s?(?:li|liya|diya|di)|khatam|mukammal|delete|remove|hata\s?(?:do|dein|den|dena)?|hatao|mita\s?(?:do|dein)?|cancel|snooze|re-?schedule|postpone|shift|move|push|baad|later|der\s+se)\b/i;
const COMMAND_URDU_RE = /(ہو\s?گیا|ہو\s?گئی|ختم|ہٹا|مٹا|بعد|شفٹ|ڈیلیٹ|کینسل)/;

/** Does this input sound like a command about an existing task? (decides whether titles are sent) */
export function looksLikeCommand(text) {
  const s = String(text || "");
  return COMMAND_RE.test(s) || COMMAND_URDU_RE.test(s);
}

/** Open tasks the user could mean: not done, sorted by date/time. Compact, for the prompt. */
export function commandCandidates(tasks, limit = 60) {
  return tasks
    .filter((t) => t.status !== "done")
    .sort((a, b) => `${a.date || "9999"} ${a.time || "99"}`.localeCompare(`${b.date || "9999"} ${b.time || "99"}`))
    .slice(0, limit)
    .map((t) => ({ id: t.id, title: t.title, date: t.date || null, time: t.time || null }));
}

function commandSystemPrompt(settings) {
  const tz = settings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    "You read one input from a to-do app user (English, Urdu script, Roman Urdu or mixed) and decide " +
    "whether it is a COMMAND about one of their existing tasks, or NEW tasks to add. " +
    `Now: ${nowString(tz)}, timezone ${tz}. The user's open tasks are in the user message as JSON. ` +
    "Commands: " +
    "snooze = be reminded again later, the task's own time stays ('snooze gym 1 hour', 'gym 20 minute baad', 'gym ko baad mein yaad dilana') " +
    'with "minutes" (from now) or "date"+"time"; ' +
    "reschedule = move the task itself ('meeting kal 4 baje pe shift karo', 'move gym to 7 pm') with \"date\" and/or \"time\"; " +
    "complete ('gym done', 'gym ho gaya', 'mark gym complete'); delete ('delete gym task', 'gym wala task hata do'). " +
    "Match the task by meaning across languages (\"ammi ko call\" = \"Call mom\"). " +
    'If no task clearly matches, or more than one could, set "taskId": null and list up to 3 likely ids in "candidates" ([] if none). Never guess. ' +
    'Command → {"intent":"command","action":"snooze|reschedule|complete|delete","taskId":id|null,"candidates":[ids],' +
    '"minutes":N?,"date":"YYYY-MM-DD"?,"time":"HH:MM"?}. ' +
    `New tasks (even with a reminder) → {"intent":"add","tasks":[${TASK_SCHEMA}]}. ` +
    TASK_RULES +
    " Return JSON only."
  );
}

/**
 * Check the AI's command against the user's open tasks. Returns
 *   { kind: "command", action, taskId, at?, date?, time? }   one clear task
 *   { kind: "choose", action, candidates: [ids ≤ 3], … }      ambiguous / not found
 *   { kind: "error", message }                                 not a usable command
 * Snooze "at" is never in the past and at most 30 days ahead.
 */
export function validateCommand(payload, openTasks, now = Date.now()) {
  if (!payload || payload.intent !== "command") return null;
  const action = payload.action;
  if (!COMMAND_ACTIONS.includes(action)) return { kind: "error", message: "Sorry, I didn't understand that command." };
  const params = {};
  if (action === "snooze") {
    const minutes = Math.round(Number(payload.minutes));
    let at = null;
    if (minutes > 0) at = Math.ceil((now + minutes * MIN) / MIN) * MIN;
    else if (TIME_RE.test(payload.time || "")) {
      const date = DATE_RE.test(payload.date || "") ? payload.date : localDate(new Date(now));
      const [y, m, d] = date.split("-").map(Number);
      const [hh, mm] = payload.time.split(":").map(Number);
      at = new Date(y, m - 1, d, hh, mm).getTime();
    }
    if (!at || at <= now || at - now > MAX_REMIND_AHEAD_MS) return { kind: "error", message: "I couldn't tell when to snooze it. Try “snooze gym 30 minutes”." };
    params.at = at;
  }
  if (action === "reschedule") {
    if (DATE_RE.test(payload.date || "")) params.date = payload.date;
    if (TIME_RE.test(payload.time || "")) params.time = payload.time;
    if (!params.date && !params.time) return { kind: "error", message: "I couldn't tell when to move it. Try “move gym to 7 pm”." };
  }
  const known = new Set(openTasks.map((t) => t.id));
  if (typeof payload.taskId === "string" && known.has(payload.taskId)) return { kind: "command", action, taskId: payload.taskId, ...params };
  const candidates = [...new Set(Array.isArray(payload.candidates) ? payload.candidates : [])]
    .filter((id) => known.has(id))
    .slice(0, 3);
  return { kind: "choose", action, candidates, ...params };
}

/**
 * Everything the user types or says goes through here.
 * Returns { kind: "add", tasks, usedAI, error } or a validateCommand result.
 * Commands need a key and allowCommands (the context menu never sends commands).
 */
export async function parseInput(text, settings, tasks = [], { allowCommands = true } = {}) {
  const input = String(text || "").trim();
  const open = commandCandidates(tasks);
  if (!input || !allowCommands || !hasKey(settings) || !open.length || !looksLikeCommand(input)) {
    return { kind: "add", ...(await parseTasks(input, settings)) };
  }
  try {
    const payload = await askJson(commandSystemPrompt(settings), JSON.stringify({ input, tasks: open }), settings);
    const command = validateCommand(payload, open);
    if (command) return command;
    const added = validateTasks(payload, input);
    if (added) return { kind: "add", tasks: added, usedAI: true, error: null };
    return { kind: "add", tasks: [plainTask(input)], usedAI: false, error: new Error("AI reply wasn't valid; saved as a plain task.") };
  } catch (err) {
    return { kind: "add", tasks: [plainTask(input)], usedAI: false, error: err };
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
  base.remindedAt = isIso(raw.remindedAt) ? raw.remindedAt : null;
  return base;
}

/** An imported export file → validated tasks. Throws if it has no usable tasks. */
export function tasksFromImport(data) {
  const list = Array.isArray(data) ? data : data?.tasks;
  if (!Array.isArray(list)) throw new Error("No tasks array found in that file.");
  const tasks = list.map(normalizeImportedTask).filter(Boolean);
  if (!tasks.length) throw new Error("That file has no valid tasks.");
  return tasks;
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
