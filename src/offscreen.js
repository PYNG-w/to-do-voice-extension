/**
 * offscreen.js — the service worker can't play audio, so background.js opens
 * this page (reason AUDIO_PLAYBACK) when a reminder fires and sends:
 *   { target: "offscreen", type: "play-tone", tone, volume }
 * It answers { ok: true } once the tone has finished; background.js then closes it.
 */

import { playTone } from "./sounds.js";

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== "offscreen" || msg.type !== "play-tone") return false;
  playTone(msg.tone, msg.volume)
    .then(() => sendResponse({ ok: true }))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
  return true; // answer asynchronously
});
