<p align="center">
  <img src="assets/logo-wordmark-on-black.svg" alt="pyng." width="360" />
</p>

# Pyng

**Speak your day in English or Urdu. AI turns it into tasks.**

[![License: MIT](https://img.shields.io/badge/License-MIT-C8F135.svg?labelColor=0A0A0B)](LICENSE)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-C8F135?labelColor=0A0A0B)
![No build step](https://img.shields.io/badge/build-none-lightgrey?labelColor=0A0A0B)

> 🎬 Demo coming soon

Pyng is an open-source, voice-first to-do list for Chrome. Say *"kal subah 10 baje gym, phir 3 baje job applications"* and you get two tasks with the right date, time, priority and category. It understands English, Urdu script, Roman Urdu and any mix of them.

## Screenshots

> 📸 Screenshots coming soon.

| Toolbar popup | Full board | Side panel |
|---|---|---|
| _coming soon_ | _coming soon_ | _coming soon_ |

## Features

- 🟢 **Toolbar popup: a small task manager.** Click the Pyng icon for a mic + quick-add row, tabs **Today · Upcoming · Overdue · Done** with counts, and task rows you can work with directly:
  - a status button that cycles **To do → Doing → Done**;
  - click a title to **edit it inline** (title, date, time, priority, category);
  - icon buttons on every row: **Edit**, **Snooze 1 hour** (timed tasks; rounded up to the next 15 minutes) and **Delete**. Done tasks show only Delete. The side panel rows have the same buttons;
  - **Undo** after deleting or clearing done tasks;
  - **Plan my day** and **Open full board →**. Unsent text is kept as a draft and the last tab is remembered.
- ⚡ **Quick capture from anywhere.** Press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> (Mac: <kbd>⌥</kbd>+<kbd>⇧</kbd>+<kbd>P</kbd>) on any page to open the side panel and start recording.
- 📌 **Side panel.** A compact view next to any page: mic, quick add and today's open tasks with a done checkbox.
- 🖱️ **"Add to Pyng" context menu.** Select text on any page → right-click → it becomes a task, confirmed with a notification.
- 👋 **Welcome page.** Guided setup on first install: allow the mic, test your key, try a voice note. You can reopen it from Settings.
- 〰️ **Live waveform** while recording.
- 🔄 **Live sync** between the popup, the app tab, the side panel and the context menu.
- 🎙️ **Voice input.** Uses Groq Whisper for accurate Urdu and English. Without a key it falls back to the browser's built-in speech recognition.
- 🧠 **AI parsing.** Understands *aaj / kal / parson*, *subah / dopahar / shaam / raat*, "X baje", and splits one sentence into several tasks.
- 🗂️ **Kanban board.** To do · Doing · Done, with drag and drop, inline edit and priority dots.
- 📅 **Filters.** Today · Upcoming · Overdue · Done · All, sorted by date and time. *Today* is tasks dated today; earlier unfinished tasks live in *Overdue*, and tasks finished today in *Done*.
- ⏰ **Reminders.** Notifications with **Mark done** and **Snooze 10 min** buttons, at the task's time or 5 / 10 / 30 minutes before. Missed reminders are summed up in one notification when Chrome starts again. Optional morning summary.
- 🔢 **Toolbar badge.** The number of open tasks today; red when something is overdue.
- ✨ **Plan my day.** AI fits today's open tasks into realistic time slots (high priority first, 15-minute buffers).
- ✅ **What I did today.** A copyable log of everything you finished today.
- 💾 **Export / Import** as JSON.
- 🖤 **Black theme** with a lime accent, bundled Inter + Space Grotesk fonts (no font CDN), and 12- or 24-hour times.
- 🔒 **Local-first.** No server, no account, no analytics.
- 🔑 **BYOK.** Bring your own free Groq key. Pyng still works without one.

## 30-second install

1. **Clone:** `git clone https://github.com/PYNG-w/to-do-voice-extension.git`, or download the latest `pyng-v*.zip` from [Releases](https://github.com/PYNG-w/to-do-voice-extension/releases) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the project folder (the one with `manifest.json`).
3. The **welcome page** opens automatically. Allow the microphone and, optionally, paste a free key from **https://console.groq.com/keys** (you can also add it later in **⚙ Settings → Groq API key**).
4. Click the Pyng icon in the toolbar for the popup (then **Open full board →** for everything else), or press **Alt+Shift+P** for the side panel.

There's no npm, no build step and no dependencies.

## Shortcut, side panel and context menu

| Action | How |
|---|---|
| Quick view: voice, quick add, today's tasks | Click the Pyng toolbar icon (popup) |
| Open the full board | Popup → **Open full board →** |
| Quick capture (side panel + start recording) | **Alt+Shift+P** (Mac: **⌥⇧P**). Press it again to stop. |
| Open the side panel without recording | Right-click the Pyng icon → **Open Pyng side panel** |
| Turn selected text into a task | Select text → right-click → **Add to Pyng** |
| Change the shortcut | `chrome://extensions/shortcuts` |

Chrome can't show the microphone permission prompt inside a popup or side panel. Allow the mic once on the welcome page (Settings → **Open setup guide**) and voice then works in the popup and side panel too.

## Reminders

- Set **⚙ Settings → Remind me** to *At the task's time* or *5 / 10 / 30 minutes before*.
- A reminder has two buttons: **Mark done** and **Snooze 10 min** (snoozing moves the task to 10 minutes from now). Clicking the notification opens the popup, or the board if Chrome can't open the popup there.
- **Morning summary** (off by default): a daily notification such as “5 tasks today · first at 10:00 AM” at a time you choose.
- **Reminders only fire while Chrome is running.** If Chrome was closed when reminders were due, you get one “You missed N reminders” notification the next time it starts.
- **macOS:** allow notifications for Google Chrome in **System Settings → Notifications → Google Chrome**, or reminders won't appear.

## How it works

```
 ┌──────────────┐   voice / text   ┌───────────────────────────────┐
 │     You      │ ───────────────▶ │  Popup · App tab · Side panel │
 └──────────────┘                  │  · Welcome (UI, mic, AI)      │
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

**Voice flow:** record in the popup, app tab or side panel → Groq Whisper → text → Groq LLM → JSON tasks → saved to storage → alarms set → notification at the task's time.

Chrome can't show the microphone permission prompt inside a popup or side panel, so permission is granted once on the welcome page (a normal tab). After that the mic works in the popup and the side panel too; without permission, the popup's mic button opens the welcome page.

| File | Job |
|---|---|
| `manifest.json` | Permissions and config |
| `src/background.js` | Service worker: opens/focuses the app tab, shortcut, context menu, notifications, alarms |
| `src/popup.html` / `popup.css` / `popup.js` | The toolbar popup |
| `src/app.html` / `app.css` / `app.js` | The full board |
| `src/sidepanel.html` / `sidepanel.js` | The compact side panel |
| `src/welcome.html` / `welcome.css` / `welcome.js` | First-run setup |
| `src/storage.js` | The only file that touches `chrome.storage`, including the live-sync listeners |
| `src/tasks.js` | Task actions shared by every view and the service worker (save, reminders, move, import) |
| `src/recorder.js` | Voice capture: Groq Whisper with a key, Web Speech without one |
| `src/waveform.js` | Live audio-level visualizer |
| `src/format.js` | Escaping, friendly dates, sorting, and the one definition of the Today / Upcoming / Overdue / Done views |
| `src/editor.js` | The inline task editor shared by the board, popup and side panel |
| `src/rows.js` | Row icon buttons (Edit · Snooze · Delete), the Undo toast, delete/snooze with Undo |
| `src/time.js` | Clock line and 12h/24h time display |
| `src/theme.css` | Brand tokens, fonts and shared components used by every page |
| `src/fonts/` | Inter + Space Grotesk (woff2) and their OFL licenses |
| `assets/` | Logo mark, wordmarks and the social preview image |
| `src/providers.js` | AI providers (`transcribe`, `chat`, `testKey`), with Groq built in |
| `src/parser.js` | Prompts, JSON validation and fallbacks |
| `src/reminders.js` | Reminder alarms ("Remind me" offset, snooze), missed-reminder check, morning-summary alarm |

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
- [ ] Toolbar icon opens the popup: mic (with and without mic permission), quick add, Plan my day, Open full board, gear → Settings
- [ ] Popup status button cycles To do → Doing → Done → To do; the board and side panel follow live
- [ ] Row icons (popup and side panel): Edit opens the inline editor; Snooze appears only on timed, unfinished tasks and shows "Snoozed to 4:15 PM · Undo"; Delete shows "Task deleted · Undo". Done rows show only Delete; icons have tooltips and a lime focus ring; long titles end in "…" without pushing the icons out
- [ ] Popup inline edit: click a title, change fields, Enter saves, Escape cancels; Delete from the editor
- [ ] Delete → "Task deleted · Undo" for 5 s; Undo brings the task (and its reminder) back
- [ ] Done tab: today's finished tasks, newest first; Clear done + Undo
- [ ] Tab counts are right; the Overdue count turns red; the popup reopens on the last tab
- [ ] A task finished yesterday (or dated yesterday, finished today) is not in Today
- [ ] Times show as 12-hour ("4:56 AM") until 24-hour is picked in Settings
- [ ] Type in the popup, click away, reopen: the draft is still there
- [ ] Alt+Shift+P on a normal web page opens the side panel and starts recording; pressing it again stops
- [ ] Side panel: quick add, tick a task done, "Open full board"
- [ ] Side panel shows "Allow microphone" until permission is granted
- [ ] Select text → right-click → Add to Pyng → notification "Added: …" (with and without a key)
- [ ] Live sync: a change in the side panel or context menu shows up in an open app tab without a reload
- [ ] Reminder 2 minutes out: **Mark done** ticks it off; **Snooze 10 min** moves it and reminds again; clicking the body opens the popup (or the board)
- [ ] Remind me = 5 minutes before: the reminder arrives 5 minutes early and says "in 5 min"
- [ ] Quit Chrome while a reminder is due, reopen: one "You missed N reminders" notification
- [ ] Morning summary on, time set 2 minutes ahead: the summary arrives
- [ ] Badge shows today's open count, grey; turns red as soon as a task becomes overdue (within a minute)
- [ ] Plan my day
- [ ] What I did today, including Copy
- [ ] Export, then Import

## Contributing

PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, the code layout and how to add a new AI provider.

## License

[MIT](LICENSE) © Mahnoor Umar

Fonts: [Inter](https://github.com/rsms/inter) and [Space Grotesk](https://github.com/floriankarsten/space-grotesk), both under the SIL Open Font License 1.1 (see [`src/fonts/`](src/fonts/)).
