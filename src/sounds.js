/**
 * sounds.js — Pyng's sounds, synthesized with the Web Audio API (no audio files).
 *
 *   await playTone("ping", 70);   // name: chime | ping | alarm | confirm; volume 0–100
 *
 * Used by the offscreen document (reminders) and by pages (Test sound,
 * confirmation sound). Every tone is short (< 2 s) with soft attacks and
 * releases, so nothing clicks or blares.
 */

export const TONES = [
  ["chime", "Soft chime"],
  ["ping", "Ping"],
  ["alarm", "Alarm"],
];
export const TONE_NAMES = TONES.map(([name]) => name);

// Each note: [start s, frequency Hz, length s, peak gain 0–1, wave]
const NOTES = {
  // Two gentle sine notes, a fifth apart (E5 → A5), overlapping.
  chime: [
    [0, 659.25, 0.9, 0.5, "sine"],
    [0.22, 880, 1.2, 0.45, "sine"],
  ],
  // One bright note with a quick decay (plus a quiet octave for sparkle).
  ping: [
    [0, 1318.5, 0.45, 0.55, "sine"],
    [0, 2637, 0.25, 0.12, "sine"],
  ],
  // Three short beeps; triangle is fuller than sine but far softer than square.
  alarm: [
    [0, 880, 0.18, 0.45, "triangle"],
    [0.3, 880, 0.18, 0.45, "triangle"],
    [0.6, 1046.5, 0.26, 0.45, "triangle"],
  ],
  // A tiny rising two-note "done" for voice confirmations.
  confirm: [
    [0, 784, 0.14, 0.3, "sine"],
    [0.09, 1174.7, 0.22, 0.3, "sine"],
  ],
};

/** Seconds a tone lasts (for tests and for closing the offscreen page on time). */
export function toneLength(name) {
  const notes = NOTES[name] || NOTES.ping;
  return Math.max(...notes.map(([start, , length]) => start + length));
}

let shared = null;

/**
 * Play a tone. Resolves when it has finished. volume is 0–100 (clamped).
 * A shared AudioContext is reused for the page's lifetime.
 */
export async function playTone(name = "ping", volume = 70) {
  const notes = NOTES[name] || NOTES.ping;
  const level = Math.min(100, Math.max(0, Number(volume) || 0)) / 100;
  if (!level) return;
  shared ||= new AudioContext();
  const ctx = shared;
  if (ctx.state === "suspended") await ctx.resume().catch(() => {});

  const master = ctx.createGain();
  master.gain.value = level * level; // perceptual: 50% sounds about half as loud
  master.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.02;

  for (const [start, freq, length, peak, type] of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t = t0 + start;
    // 10 ms attack, then an exponential fade (no clicks at either end).
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  const total = toneLength(name) + 0.1;
  await new Promise((resolve) => setTimeout(resolve, total * 1000));
  master.disconnect();
}
