/**
 * providers.js — the AI layer.
 *
 * Public API (used by parser.js, recorder.js, welcome.js):
 *   transcribe(audioBlob, settings) → Promise<string>
 *   chat(messages, settings, { json }) → Promise<string>   (assistant content)
 *   testKey(settings) → Promise<true>                       (throws AIError if invalid)
 *
 * Each provider is a plain object with the same shape:
 *   { id, label, transcribe(blob, settings), chat(messages, settings, opts), ping(settings) }
 *
 * No window/DOM APIs here: the background service worker imports this file.
 * To add Gemini / OpenAI, write another object below and register it in
 * PROVIDERS. Nothing else needs to change.
 *
 * SECURITY: the API key comes from settings (chrome.storage) at call time.
 * Never log it, never hardcode it.
 */

/** Error with a friendly message and a machine-readable code. */
export class AIError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // "no_key" | "invalid_key" | "rate_limit" | "network" | "bad_response" | "api"
  }
}

/** Map an HTTP response to a friendly AIError. */
async function errorFromResponse(res, providerLabel) {
  let detail = "";
  try {
    const body = await res.json();
    detail = body?.error?.message || "";
  } catch {
    /* body was not JSON; ignore */
  }
  if (res.status === 401 || res.status === 403) {
    return new AIError("invalid_key", `Your ${providerLabel} API key was rejected (401). Check it in Settings.`);
  }
  if (res.status === 429) {
    return new AIError("rate_limit", `${providerLabel} rate limit reached (429). Wait a minute and try again.`);
  }
  return new AIError("api", `${providerLabel} error ${res.status}${detail ? ": " + detail : ""}`);
}

/** fetch() wrapper that turns network failures into AIError("network"). */
async function safeFetch(url, options, providerLabel) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new AIError("network", `Couldn't reach ${providerLabel}. Check your internet connection.`);
  }
  if (!res.ok) throw await errorFromResponse(res, providerLabel);
  return res;
}

/* ------------------------------------------------------------------ */
/* Groq provider (OpenAI-compatible endpoints)                         */
/* ------------------------------------------------------------------ */
const GROQ_BASE = "https://api.groq.com/openai/v1";

const groqProvider = {
  id: "groq",
  label: "Groq",

  async transcribe(audioBlob, settings) {
    const form = new FormData();
    form.append("file", audioBlob, "speech.webm");
    form.append("model", settings.sttModel || "whisper-large-v3");
    form.append("response_format", "json");
    // Only pin the language when the user chose one; "auto" lets Whisper detect.
    if (settings.voiceLang && settings.voiceLang !== "auto") {
      form.append("language", settings.voiceLang);
    }
    const res = await safeFetch(
      `${GROQ_BASE}/audio/transcriptions`,
      { method: "POST", headers: { Authorization: `Bearer ${settings.apiKey}` }, body: form },
      this.label
    );
    const data = await res.json();
    return (data.text || "").trim();
  },

  async chat(messages, settings, { json = true } = {}) {
    const body = {
      model: settings.chatModel || "openai/gpt-oss-120b",
      messages,
      temperature: 0.2,
    };
    if (json) body.response_format = { type: "json_object" };

    const res = await safeFetch(
      `${GROQ_BASE}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${settings.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
      this.label
    );
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new AIError("bad_response", "The AI returned an empty response.");
    }
    return content;
  },

  /** Cheapest possible authenticated call: a tiny chat request. 200 = key works. */
  async ping(settings) {
    await safeFetch(
      `${GROQ_BASE}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${settings.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: settings.chatModel || "openai/gpt-oss-120b",
          messages: [{ role: "user", content: "Reply with OK." }],
          max_tokens: 16,
        }),
      },
      this.label
    );
    return true;
  },
};

/* Registry: add new provider objects here (e.g. gemini, openai). */
const PROVIDERS = {
  [groqProvider.id]: groqProvider,
};

function getProvider(settings) {
  if (!settings?.apiKey) {
    throw new AIError("no_key", "Add your free Groq API key in Settings to use AI features.");
  }
  const provider = PROVIDERS[settings.provider] || PROVIDERS.groq;
  return provider;
}

/** True when AI features can be used. */
export const hasKey = (settings) => Boolean(settings?.apiKey);

export async function transcribe(audioBlob, settings) {
  return getProvider(settings).transcribe(audioBlob, settings);
}

export async function chat(messages, settings, opts) {
  return getProvider(settings).chat(messages, settings, opts);
}

/** Check a key with one tiny request. Throws AIError (invalid_key, rate_limit, network…). */
export async function testKey(settings) {
  return getProvider(settings).ping(settings);
}
