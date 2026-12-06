/**
 * time.js — clock and time display helpers, shared by every view.
 *
 *   formatTime("15:00", settings)  → "3:00 PM" or "15:00" (settings.timeFormat)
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
