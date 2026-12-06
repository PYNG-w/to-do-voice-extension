/**
 * welcome.js — first-run onboarding (also reachable from Settings).
 *
 * 1. Allow microphone (grants it for the whole extension, incl. the side panel)
 * 2. Optional Groq key: test with one tiny request, then save
 * 3. Try it: record a sentence → show parsed tasks → optionally add them
 * 4. Shortcut + "pin Pyng" tips
 */

import * as store from "./storage.js";
import { testKey } from "./providers.js";
import { parseTasks } from "./parser.js";
import { saveNewTasks } from "./tasks.js";
import { createVoiceCapture, requestMicAccess, micPermission } from "./recorder.js";
import { escapeHtml, friendlyDate } from "./format.js";
import { formatTime } from "./time.js";

const $ = (sel) => document.querySelector(sel);
let settings = store.defaultSettings();
let parsed = []; // tasks from step 3, waiting for "Add these to my list"

function setResult(el, message, type = "info") {
  el.textContent = message;
  el.className = "result" + (type === "info" ? "" : " " + type);
}

function markDone(stepId, done = true) {
  $(stepId).classList.toggle("done", done);
}

/* --------------------------- 1. Microphone --------------------------- */
async function showMicState() {
  if ((await micPermission()) === "granted") {
    markDone("#stepMic");
    $("#micAllowBtn").textContent = "Microphone allowed ✓";
    setResult($("#micResult"), "");
  }
}

async function allowMic() {
  try {
    await requestMicAccess(); // opens + immediately stops the mic
    setResult($("#micResult"), "✓ Microphone allowed. Voice will work in the popup, app tab and side panel.", "ok");
    markDone("#stepMic");
    $("#micAllowBtn").textContent = "Microphone allowed ✓";
  } catch (err) {
    const help =
      err.code === "mic_denied"
        ? "Chrome blocked the microphone. Click the icon at the left of the address bar → Site settings → Microphone → Allow, " +
          "then click the button again. On macOS also check System Settings → Privacy & Security → Microphone → Google Chrome."
        : err.message;
    setResult($("#micResult"), help, "error");
    markDone("#stepMic", false);
  }
}

/* ------------------------------ 2. Key ------------------------------- */
async function testAndSaveKey() {
  const apiKey = $("#keyInput").value.trim();
  if (!apiKey) {
    setResult($("#keyResult"), "Paste your key first, or skip this step.", "error");
    return;
  }
  const btn = $("#keyTestBtn");
  btn.disabled = true;
  setResult($("#keyResult"), "Testing…");
  try {
    await testKey({ ...settings, apiKey });
    settings = await store.saveSettings({ apiKey });
    $("#keyInput").value = "";
    setResult($("#keyResult"), "✓ Key works and is saved. AI parsing and Whisper voice are on.", "ok");
    markDone("#stepKey");
  } catch (err) {
    setResult($("#keyResult"), err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

function showKeyState() {
  if (settings.apiKey) {
    markDone("#stepKey");
    $("#keyInput").placeholder = "Key saved. Paste a new one to replace it.";
  }
}

/* ----------------------------- 3. Try it ----------------------------- */
const voice = createVoiceCapture({
  canvas: $("#wave"),
  onStateChange(s) {
    const recording = s === "recording";
    $("#tryMicBtn").classList.toggle("recording", recording);
    $("#tryMicBtn").setAttribute("aria-label", recording ? "Stop recording" : "Start recording");
    $("#tryTimer").hidden = !recording;
    if (recording) setResult($("#tryResult"), "Listening… tap the mic to stop.");
    if (s === "transcribing") setResult($("#tryResult"), "Transcribing…");
  },
  onInterim: (text) => setResult($("#tryResult"), `“${text}”`),
  onTick: (sec) => ($("#tryTimer").textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`),
});

async function tryIt() {
  if (voice.isActive()) return voice.stop();
  $("#tryTasks").innerHTML = "";
  $("#tryAddBtn").hidden = true;
  parsed = [];

  let text;
  try {
    text = await voice.start(settings);
  } catch (err) {
    setResult($("#tryResult"), err.message, "error");
    return;
  }
  setResult($("#tryResult"), settings.apiKey ? `“${text}”: understanding…` : `“${text}”`);
  const { tasks, usedAI, error } = await parseTasks(text, settings);
  parsed = tasks;

  setResult(
    $("#tryResult"),
    `“${text}”` + (error ? `: ${error.message}` : usedAI ? "" : " (no key, so saved as one plain task)"),
    error ? "error" : "info"
  );
  $("#tryTasks").innerHTML = tasks
    .map((t) => {
      const when = [t.date ? friendlyDate(t.date) : "", formatTime(t.time, settings)].filter(Boolean).join(" · ");
      return `<li dir="auto"><strong>${escapeHtml(t.title)}</strong>
        <span class="meta">${escapeHtml(when)} · ${escapeHtml(t.priority)} · ${escapeHtml(t.category)}</span></li>`;
    })
    .join("");
  $("#tryAddBtn").hidden = !tasks.length;
  markDone("#stepTry");
}

async function addTried() {
  if (!parsed.length) return;
  await saveNewTasks(parsed);
  setResult($("#tryResult"), `✓ Added ${parsed.length} task${parsed.length === 1 ? "" : "s"} to your list.`, "ok");
  parsed = [];
  $("#tryAddBtn").hidden = true;
}

/* ---------------------------- 4. Shortcut ---------------------------- */
async function showShortcut() {
  try {
    const commands = await chrome.commands.getAll();
    const cmd = commands.find((c) => c.name === "open-quick-capture");
    $("#shortcutKey").textContent = cmd?.shortcut || "not set";
  } catch {
    /* keep the default label */
  }
}

/* ------------------------------ Wiring ------------------------------- */
async function openAppAndClose() {
  await chrome.runtime.sendMessage({ type: "open-app" }).catch(() => {});
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id) chrome.tabs.remove(tab.id);
}

async function init() {
  settings = await store.getSettings();
  store.onSettingsChanged((s) => {
    settings = s;
    showKeyState();
  });

  $("#micAllowBtn").addEventListener("click", allowMic);
  $("#keyTestBtn").addEventListener("click", testAndSaveKey);
  $("#keyInput").addEventListener("keydown", (e) => e.key === "Enter" && testAndSaveKey());
  $("#keyToggleBtn").addEventListener("click", () => {
    const input = $("#keyInput");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    $("#keyToggleBtn").textContent = show ? "Hide" : "Show";
  });
  $("#tryMicBtn").addEventListener("click", tryIt);
  $("#tryAddBtn").addEventListener("click", addTried);
  $("#changeShortcutBtn").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));
  $("#skipBtn").addEventListener("click", openAppAndClose);
  $("#finishBtn").addEventListener("click", openAppAndClose);

  await Promise.all([showMicState(), showShortcut()]);
  showKeyState();
}

init();
