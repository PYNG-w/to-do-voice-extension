# Pyng

**Speak your day in English or Urdu. AI turns it into tasks.**

[![License: MIT](https://img.shields.io/badge/License-MIT-purple.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-7c3aed)
![No build step](https://img.shields.io/badge/build-none-lightgrey)

> 🎬 Demo coming soon

Pyng is an open-source, voice-first to-do list for Chrome. Say *"kal subah 10 baje gym, phir 3 baje job applications"* and you get two tasks with the right date, time, priority and category. It understands English, Urdu script, Roman Urdu and any mix of them.

## Features

- ⚡ **Quick capture from anywhere.** Press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> (Mac: <kbd>⌥</kbd>+<kbd>⇧</kbd>+<kbd>P</kbd>) on any page to open the side panel and start recording.
- 📌 **Side panel.** A compact view next to any page: mic, quick add and today's open tasks with a done checkbox.
- 🖱️ **"Add to Pyng" context menu.** Select text on any page → right-click → it becomes a task, confirmed with a notification.
- 👋 **Welcome page.** Guided setup on first install: allow the mic, test your key, try a voice note. You can reopen it from Settings.
- 〰️ **Live waveform** while recording.
- 🔄 **Live sync** between the app tab, the side panel and the context menu.
- 🎙️ **Voice input.** Uses Groq Whisper for accurate Urdu and English. Without a key it falls back to the browser's built-in speech recognition.
- 🧠 **AI parsing.** Understands *aaj / kal / parson*, *subah / dopahar / shaam / raat*, "X baje", and splits one sentence into several tasks.
- 🗂️ **Kanban board.** To do · Doing · Done, with drag and drop, inline edit and priority dots.
- 📅 **Filters.** Today · Upcoming · Overdue · All, sorted by date and time.
- ⏰ **Reminders.** Chrome notifications at each task's time.
- ✨ **Plan my day.** AI fits today's open tasks into realistic time slots (high priority first, 15-minute buffers).
- ✅ **What I did today.** A copyable log of everything you finished today.
- 💾 **Export / Import** as JSON.
- 🌗 Light and dark mode (follows your system).
- 🔒 **Local-first.** No server, no account, no analytics.
- 🔑 **BYOK.** Bring your own free Groq key. Pyng still works without one.

## 30-second install

1. **Clone:** `git clone https://github.com/PYNG-w/to-do-voice-extension.git`, or download `pyng-v1.1.0.zip` from [Releases](https://github.com/PYNG-w/to-do-voice-extension/releases) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the project folder (the one with `manifest.json`).
3. The **welcome page** opens automatically. Allow the microphone and, optionally, paste a free key from **https://console.groq.com/keys** (you can also add it later in **⚙ Settings → Groq API key**).
4. Click the Pyng icon in the toolbar to open your board, or press **Alt+Shift+P** for the side panel.

There's no npm, no build step and no dependencies.

## Shortcut, side panel and context menu

| Action | How |
|---|---|
| Open the full board | Click the Pyng toolbar icon |
| Quick capture (side panel + start recording) | **Alt+Shift+P** (Mac: **⌥⇧P**). Press it again to stop. |
| Open the side panel without recording | Right-click the Pyng icon → **Open Pyng side panel** |
| Turn selected text into a task | Select text → right-click → **Add to Pyng** |
| Change the shortcut | `chrome://extensions/shortcuts` |

Chrome can't show the microphone permission prompt inside a side panel. Allow the mic once on the welcome page (Settings → **Open setup guide**) and voice then works in the side panel too.

## How it works

```
 ┌──────────────┐   voice / text   ┌───────────────────────────────┐
 │     You      │ ───────────────▶ │  App tab · Side panel ·       │
 └──────────────┘                  │  Welcome page (UI, mic, AI)   │
                                   └──────┬──────────────┬─────────┘
                    audio / text (HTTPS)  │              │ tasks + settings
                    with YOUR key         ▼              ▼
                     ┌─────────────────────────┐  ┌──────────────────────┐
                     │ Groq API                │  │ chrome.storage.local │
                     │ Whisper STT + LLM → JSON│  └──────────┬───────────┘
                     └─────────────────────────┘             │
                                   ┌─────────────────────────▼─────────┐
                                   │ Service worker (src/background.js)│
                                   │ alarms → notifications · shortcut │
                                   │ · "Add to Pyng" menu (AI parse)   │
                                   └───────────────────────────────────┘
   All views listen to chrome.storage.onChanged, so they stay in sync live.
```

**Voice flow:** record in the app tab → Groq Whisper → text → Groq LLM → JSON tasks → saved to storage → alarms set → notification at the task's time.

The app runs in a full tab rather than a popup, because Chrome's microphone permission prompts don't work reliably in popups or side panels.

| File | Job |
|---|---|
| `manifest.json` | Permissions and config |
| `src/background.js` | Service worker: app tab, shortcut, context menu, notifications, alarms |
| `src/app.html` / `app.css` / `app.js` | The full board |
| `src/sidepanel.html` / `sidepanel.js` | The compact side panel |
| `src/welcome.html` / `welcome.css` / `welcome.js` | First-run setup |
| `src/storage.js` | The only file that touches `chrome.storage`, including the live-sync listeners |
| `src/tasks.js` | Task actions shared by every view and the service worker (save, reminders, move, import) |
| `src/recorder.js` | Voice capture: Groq Whisper with a key, Web Speech without one |
| `src/waveform.js` | Live audio-level visualizer |
| `src/format.js` | Escaping, friendly dates, sorting |
| `src/providers.js` | AI providers (`transcribe`, `chat`, `testKey`), with Groq built in |
| `src/parser.js` | Prompts, JSON validation and fallbacks |
| `src/reminders.js` | Creates, clears and rebuilds alarms |

## Privacy

- Your tasks and settings are stored **only** in your browser (`chrome.storage.local`).
- Audio and text go **only** to the AI provider you configure (Groq), using **your** key, and only when you use an AI feature.
- No analytics, no tracking, no Pyng servers. Export files contain tasks only, never your key.

Full details: [PRIVACY.md](https://github.com/PYNG-w/to-do-voice-extension/blob/main/PRIVACY.md).

## Roadmap

- [ ] Pomodoro timer on tasks
- [ ] Gemini provider (and OpenAI)
- [ ] Chrome Web Store release
- [ ] More languages (Hindi, Arabic, Punjabi…)
- [ ] TypeScript (with JSDoc types as a first step)

## Manual test checklist

- [ ] Fresh install opens the welcome page; "Allow microphone" succeeds, and shows how to fix it if denied
- [ ] Welcome: Test & save rejects a bad key (401) and accepts a good one
- [ ] Welcome: "Try it" shows the parsed tasks, and "Add these to my list" adds them
- [ ] Text add (no key)
- [ ] Web Speech voice (no key), with the waveform moving
- [ ] Add a key; the banner disappears
- [ ] English, Urdu and mixed voice
- [ ] Alt+Shift+P on a normal web page opens the side panel and starts recording; pressing it again stops
- [ ] Side panel: quick add, tick a task done, "Open full board"
- [ ] Side panel shows "Allow microphone" until permission is granted
- [ ] Select text → right-click → Add to Pyng → notification "Added: …" (with and without a key)
- [ ] Live sync: a change in the side panel or context menu shows up in an open app tab without a reload
- [ ] Reminder 2 minutes out
- [ ] Plan my day
- [ ] What I did today, including Copy
- [ ] Export, then Import

## Contributing

PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, the code layout and how to add a new AI provider.

## License

[MIT](LICENSE) © Mahnoor Umar
