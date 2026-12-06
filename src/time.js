/**
 * time.js — clock and time display helpers, shared by every view.
 *
 *   formatTime("15:00", settings)  → "3:00 PM" or "15:00" (settings.timeFormat)
 *   parseTimeInput("8:15 pm")      → "20:15" ("" if empty, null if not a time)
 *   timeOptions(settings)          → every 15 min, for a time field's suggestion list
 *   moment(ms, settings)           → "6:50 AM", "Tomorrow 9:00 AM", "Tue 9:00 AM", "14 Dec 9:00 AM"
 *   nowLine(settings)              → "Sun, 6 Dec · 4:30 AM PKT" (settings.timezone)
 *
 * Task times are always stored as "HH:MM" (24h); this only changes how they are shown.
 * DOM-free: storage.js (and so the service worker) imports it.
 */

// 12-hour unless the user picks 24-hour in Settings (the browser locale is ignored).
const is24h = (settings) => settings?.timeFormat === "24h";

/** A valid IANA zone from settings, or undefined (= the browser's own zone). */
function zoneOf(settings) {
  const tz = settings?.timezone;
  if (!tz) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

/** Stored "HH:MM" → "3:00 PM" / "15:00". Anything else is returned unchanged. */
export function formatTime(hhmm, settings) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
  if (!m) return hhmm || "";
  const h = Number(m[1]);
  if (is24h(settings)) return `${String(h).padStart(2, "0")}:${m[2]}`;
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

const pad2 = (n) => String(n).padStart(2, "0");

/** A Date's local "HH:MM". */
export const hhmmOf = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

/**
 * What someone typed into a time field → stored "HH:MM".
 * Accepts "8", "8pm", "8:15", "8.15 am", "815", "20:15", "12 am".
 * Returns "" for an empty field and null if it isn't a time.
 */
export function parseTimeInput(text) {
  const s = String(text ?? "").trim().toLowerCase();
  if (!s) return "";
  const m = /^(\d{1,2})(?:[:.\s]?(\d{2}))?\s*(a\.?m?\.?|p\.?m?\.?)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3][0] === "p" ? 12 : 0);
  } else if (h > 23) return null;
  return `${pad2(h)}:${pad2(min)}`;
}

/** Suggestions for time fields: every `step` minutes of the day, in the user's format. */
export function timeOptions(settings, step = 15) {
  const out = [];
  for (let m = 0; m < 24 * 60; m += step) {
    const value = `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
    out.push({ value, label: formatTime(value, settings) });
  }
  return out;
}

/** Local date "YYYY-MM-DD" + "HH:MM" → ms, or null. */
export function localMs(ymd, hhmm) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || "") || !/^\d{2}:\d{2}$/.test(hhmm || "")) return null;
  const [y, mo, d] = ymd.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const ts = new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
  return Number.isNaN(ts) ? null : ts;
}

/**
 * A moment (ms) as short text for rows and toasts, relative to today:
 * "6:50 AM" · "Tomorrow 9:00 AM" · "Yesterday 9:00 AM" · "Tue 9:00 AM" (this week) · "14 Dec 9:00 AM".
 */
export function moment(ms, settings, now = new Date()) {
  const d = new Date(ms);
  const time = formatTime(hhmmOf(d), settings);
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(d) - startOf(now)) / 86400000);
  if (days === 0) return time;
  if (days === 1) return `Tomorrow ${time}`;
  if (days === -1) return `Yesterday ${time}`;
  if (days > 1 && days < 7) return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${time}`;
}

// ICU often prints "GMT+5" for zones without a common English abbreviation.
// A few friendly names for Pyng's main audience; everything else uses Intl's.
const ZONE_ABBR = {
  "Asia/Karachi": "PKT",
  "Asia/Kolkata": "IST",
  "Asia/Calcutta": "IST",
  "Asia/Dubai": "GST",
};

function zoneAbbr(date, tz) {
  const zone = tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (ZONE_ABBR[zone]) return ZONE_ABBR[zone];
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" })
      .formatToParts(date)
      .find((p) => p.type === "timeZoneName");
    return part?.value || "";
  } catch {
    return "";
  }
}

/** "Sun, 6 Dec · 4:30 AM PKT" in the user's time zone and time format. */
export function nowLine(settings, date = new Date()) {
  const timeZone = zoneOf(settings);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  const time = formatTime(`${parts.hour}:${parts.minute}`, settings);
  const abbr = zoneAbbr(date, timeZone);
  return `${parts.weekday}, ${parts.day} ${parts.month} · ${time}${abbr ? " " + abbr : ""}`;
}

/** Milliseconds until the next minute starts (to keep a clock line in step). */
export function msToNextMinute(date = new Date()) {
  return 60000 - (date.getSeconds() * 1000 + date.getMilliseconds()) + 50;
}
