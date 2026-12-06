/**
 * recorder.js — shared voice capture for the app tab, side panel and welcome page.
 *
 *   const voice = createVoiceCapture({ canvas, onStateChange, onInterim, onTick });
 *   const text = await voice.start(settings);   // resolves after voice.stop()
 *
 * With an API key: MediaRecorder (webm) → providers.transcribe (Groq Whisper).
 * Without a key:   the browser's Web Speech API (lang from settings).
 * Either way a live waveform is drawn on `canvas` while recording.
 *
 * Errors are thrown as VoiceError with a friendly message and a code:
 *   "mic_denied" | "no_mic" | "unsupported" | "too_short" | "no_speech" | "network" | "busy" | other
 */

import { transcribe, hasKey } from "./providers.js";
import { createWaveform } from "./waveform.js";

export class VoiceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const MIC_HELP =
  "Microphone is blocked for Pyng. Open Pyng's setup page and click “Allow microphone”, " +
  "or go to chrome://settings/content/microphone and allow Pyng. " +
  "On macOS also check System Settings → Privacy & Security → Microphone → Google Chrome.";

const MAX_RECORDING_MS = 2 * 60 * 1000; // default auto-stop for long recordings

/** Turn getUserMedia / Web Speech errors into VoiceErrors. */
function toVoiceError(err) {
  if (err instanceof VoiceError) return err;
  const name = err?.name || err?.error || "";
  if (["NotAllowedError", "PermissionDeniedError", "SecurityError", "not-allowed", "service-not-allowed"].includes(name)) {
    return new VoiceError("mic_denied", MIC_HELP);
  }
  if (["NotFoundError", "audio-capture"].includes(name)) {
    return new VoiceError("no_mic", "No microphone found. Plug one in and try again.");
  }
  if (name === "network") return new VoiceError("network", "Speech recognition needs an internet connection.");
  if (name === "no-speech") return new VoiceError("no_speech", "Didn't hear anything. Try again a bit closer to the mic.");
  // AIErrors from providers.js (invalid key, rate limit…) already have friendly messages.
  return new VoiceError(err?.code || "unknown", err?.message || "Voice input failed: " + (name || "unknown error"));
}

/** Current mic permission: "granted" | "prompt" | "denied" | "unknown". */
export async function micPermission() {
  try {
    const status = await navigator.permissions.query({ name: "microphone" });
    return status.state;
  } catch {
    return "unknown";
  }
}

/** Ask for the mic and release it right away (used by the welcome page). */
export async function requestMicAccess() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch (err) {
    throw toVoiceError(err);
  }
}

/**
 * Options: canvas (waveform), maxMs (auto-stop),
 * onStateChange(state), onInterim(text), onTick(seconds).
 */
export function createVoiceCapture({
  canvas,
  maxMs = MAX_RECORDING_MS,
  onStateChange = () => {},
  onInterim = () => {},
  onTick = () => {},
} = {}) {
  const wave = canvas ? createWaveform(canvas) : null;
  let state = "idle"; // "idle" | "recording" | "transcribing"
  let stopFn = null;
  let autoStop = 0;
  let tick = 0;

  function setState(next) {
    state = next;
    clearInterval(tick);
    if (next === "recording") {
      const startedAt = Date.now();
      onTick(0);
      tick = setInterval(() => onTick(Math.floor((Date.now() - startedAt) / 1000)), 250);
    }
    onStateChange(next);
  }

  async function openMic() {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      throw toVoiceError(err);
    }
  }

  function release(stream) {
    clearTimeout(autoStop);
    wave?.stop();
    stream?.getTracks().forEach((t) => t.stop());
    stopFn = null;
  }

  /* --- With a key: record → Groq Whisper --- */
  async function recordForWhisper(settings) {
    const stream = await openMic();
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((resolve) => (recorder.onstop = resolve));

    stopFn = () => recorder.state !== "inactive" && recorder.stop();
    autoStop = setTimeout(stopFn, maxMs);
    recorder.start();
    wave?.start(stream);
    setState("recording");

    await stopped;
    release(stream);

    const blob = new Blob(chunks, { type: "audio/webm" });
    if (blob.size < 1000) throw new VoiceError("too_short", "Recording was too short. Hold on a moment longer.");
    setState("transcribing");
    return transcribe(blob, settings);
  }

  /* --- Without a key: Web Speech API --- */
  async function recordWithWebSpeech(settings) {
    const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!SR) {
      throw new VoiceError("unsupported", "This browser has no built-in speech recognition. Add a Groq key in Settings for voice.");
    }
    // A second, read-only mic stream just for the waveform (also surfaces "denied" early).
    const stream = await openMic();

    return new Promise((resolve, reject) => {
      const rec = new SR();
      rec.lang = settings.voiceLang === "ur" ? "ur-PK" : "en-US";
      rec.interimResults = true;
      rec.continuous = false;
      let finalText = "";
      let heard = "";
      let error = null;

      rec.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
          else interim += e.results[i][0].transcript;
        }
        heard = (finalText + interim).trim();
        onInterim(heard);
      };
      rec.onerror = (e) => {
        if (e.error !== "aborted") error = toVoiceError(e);
      };
      rec.onend = () => {
        release(stream);
        const text = finalText.trim() || heard;
        if (text) resolve(text);
        else reject(error || new VoiceError("no_speech", "Didn't hear anything. Try again."));
      };

      stopFn = () => rec.stop();
      autoStop = setTimeout(stopFn, maxMs);
      try {
        rec.start();
      } catch (err) {
        release(stream);
        reject(toVoiceError(err));
        return;
      }
      wave?.start(stream);
      setState("recording");
    });
  }

  return {
    get state() {
      return state;
    },
    isActive: () => state !== "idle",

    /** Record until stop() (or auto-stop) and resolve with the transcript. */
    async start(settings) {
      if (state !== "idle") throw new VoiceError("busy", "Already recording.");
      state = "starting"; // block double starts while the mic opens
      try {
        const text = hasKey(settings) ? await recordForWhisper(settings) : await recordWithWebSpeech(settings);
        const clean = (text || "").trim();
        if (!clean) throw new VoiceError("no_speech", "Couldn't hear any words. Try again.");
        return clean;
      } catch (err) {
        throw toVoiceError(err);
      } finally {
        release(null);
        setState("idle");
      }
    },

    /** Stop recording; start() then resolves with the transcript. */
    stop() {
      stopFn?.();
    },
  };
}
