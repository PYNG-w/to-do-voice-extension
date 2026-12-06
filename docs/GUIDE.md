# Pyng guide

Everything in detail. The short version is in the [README](../README.md).

## Features

- 🟢 **Toolbar popup: a small task manager.** Click the Pyng icon for a mic + quick-add row, tabs **Today · Upcoming · Overdue · Done** with counts, and task rows you can work with directly:
  - a status button that cycles **To do → Doing → Done**;
  - click a title to **edit it inline** (title, date, time, priority, category, and **Remind me**);
  - a 🔔 bell with the reminder time ("🔔 6:50 AM") while a reminder is still to ring;
  - icon buttons on every row: **Edit**, **Snooze** (only when the task is due or overdue) and **Delete**. Done tasks show only Delete. The side panel rows have the same buttons;
  - **Undo** after deleting or clearing done tasks;
  - **Plan my day** and **Open full board →**. Unsent text is kept as a draft and the last tab is remembered.
- ⚡ **Quick capture from anywhere.** Press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> (Mac: <kbd>⌥</kbd>+<kbd>⇧</kbd>+<kbd>P</kbd>) on any page to open the side panel and start recording.
- 📌 **Side panel.** A compact view next to any page: mic, quick add and today's open tasks with a done checkbox.
- 🖱️ **"Add to Pyng" context menu.** Select text on any page → right-click → it becomes a task, confirmed with a notification.
- 👋 **Welcome page.** Guided setup on first install: allow the mic, test your key, try a voice note. You can reopen it from Settings.
- 〰️ **Live waveform** while recording.
- 🔄 **Live sync** between the popup, the app tab, the side panel and the context menu.
- 🎙️ **Voice input.** Uses Groq Whisper for accurate Urdu and English. Without a key it falls back to the browser's built-in speech recognition.
- 🔔 **Voice reminders.** Say *"remind me in 30 min"*, *"10 minute pehle yaad dilana"* or *"kal subah 9 baje remind karna"* and the reminder is set with the task. The words stay out of the title.
- 🗣️ **Voice commands.** *"gym done"*, *"snooze gym 1 hour"*, *"meeting kal 4 baje pe shift karo"*, *"delete gym task"*. Every command has **Undo**; if it's unclear which task you mean, Pyng asks.
- 🔊 **Reminder sounds.** Soft chime, Ping or Alarm, made in the browser (no audio files), with volume, a test button and optional "keep ringing until I respond".
- 🧠 **AI parsing.** Understands *aaj / kal / parson*, *subah / dopahar / shaam / raat*, "X baje", and splits one sentence into several tasks.
- 🗂️ **Kanban board.** To do · Doing · Done, with drag and drop, inline edit and priority dots.
- 📅 **Filters.** Today · Upcoming · Overdue · Done · All, sorted by date and time. *Today* is tasks dated today; earlier unfinished tasks live in *Overdue*, and tasks finished today in *Done*.
- ⏰ **Reminders.** Per task: none, at the task's time, 10 min / 1 hr / 1 day before, or a custom date and time. Snooze from a row or from the notification. Notifications stay on screen with **Mark done** and **Snooze** buttons. Missed reminders are summed up in one notification when Chrome starts again. Optional morning summary.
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

**Pyng only listens when you press the mic or the shortcut.** It never records in the background, and recording stops when you press again (or after the time limit).

## Voice reminders and commands

Needs a Groq key (free). Without one, everything you say or type is added as a plain task.

**Reminders, said with the task** (English, Urdu or Roman Urdu, mixed freely):

| You say | Reminder |
|---|---|
| "Post the reel, remind me in 30 min" · "30 minute baad yaad dilana" · "aadhe ghante mein remind karna" | 30 minutes from now |
| "Gym at 7, 10 min before" · "10 minute pehle yaad dilana" · "ek ghanta pehle" | 10 min / 1 hour before the task's time (no time → counted from now) |
| "Call the bank, remind me at 6:30" · "saarhe 6 baje yaad dilana" · "kal subah 9 baje remind karna" | At that time |

Reminders are never set in the past or more than 30 days ahead. After adding you see one line per task, e.g. **"Added: Write reel script · 🔔 5:50 AM"**. If you don't mention a reminder, the task uses your Settings default.

**Commands about tasks you already have:**

| You say | What happens |
|---|---|
| "gym done" · "gym ho gaya" | Marks it done |
| "snooze gym 1 hour" · "gym 20 minute baad" | Reminds you again later; the task's own time stays |
| "meeting kal 4 baje pe shift karo" · "move gym to 7 pm" | Moves the task to that date/time |
| "delete gym task" · "gym wala task hata do" | Deletes it |

Each command shows a toast with **Undo**. If more than one task could match (or none does), Pyng shows **"Which task?"** with up to three buttons and changes nothing until you pick one. It never guesses.

Your task list goes to the AI only when what you said sounds like a command (words such as *done, ho gaya, snooze, baad, shift, move, delete, hata*), and then only open tasks' title, date and time. Everything else is sent as just the sentence you said.

## Sounds

**⚙ Settings → Sound:**

- **Reminder sound** (on by default), **Tone**: *Soft chime* (two gentle notes), *Ping* (default, one bright note) or *Alarm* (three short beeps). All under 2 seconds, generated with the Web Audio API.
- **Volume** (default 70%) and **Test sound**.
- **Keep ringing until I respond** (off by default): rings again every 30 seconds, up to 3 times, until you click Mark done or Snooze, close the notification, or finish the task elsewhere.
- **Confirmation sound** (on by default): a short soft tick when a voice task or command works.
- **Send test notification** plays the selected sound too.

Reminder notifications are silent at the system level; you hear only Pyng's tone. Chrome service workers can't play audio, so Pyng opens a hidden offscreen page (`src/offscreen.html`) just long enough to play it.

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

- **Per task:** open a task's editor and pick **Remind me**: *None · At time · 10 min before · 1 hr before · 1 day before · Custom*. **Custom** asks for a date and time and works even for tasks with no time of their own.
- **Default:** tasks you haven't set use **⚙ Settings → Remind me** (*at the task's time*, or *5 / 10 / 30 / 60 minutes before*). Tasks from earlier versions use this default too.
- **Bell:** rows show 🔔 and the reminder time (e.g. "🔔 6:50 AM", or "Tomorrow 9:00 AM") until it rings.
- **Snooze from a row:** the ⏰ button appears only when a task is due: its reminder or its time is within 5 minutes, or already past. Click it for **10 min · 1 hour · Tonight 9 PM** (until 8 PM) **· Tomorrow 9 AM · Pick time…**. Escape or a click elsewhere closes it. A snooze sets a new reminder **counted from now**; the task's own date and time don't change. You get "Reminder snoozed to 6:30 AM · Undo".
- **Snooze from a notification:** reminders stay on screen until you act on them, with **Mark done** and **Snooze** buttons. Snooze uses **⚙ Settings → Snooze button in notifications** (*10 min*, *30 min* or *1 hour*; default 10 min). Clicking the notification opens the popup, or the board if Chrome can't open the popup there.
- A reminder set for a moment that has already passed doesn't ring, except "before" reminders: if "1 hr before" is already past but the task isn't, it rings at the task's time.
- **Morning summary** (off by default): a daily notification such as “5 tasks today · first at 10:00 AM” at a time you choose.
- **Times** show as 12-hour ("8:15 AM") everywhere, including time fields, unless you pick 24-hour in Settings. (Updating to 1.4.0 switches everyone back to 12-hour once; pick 24-hour again if you prefer it.) Time fields accept "8:15 pm", "20:15" or "8pm".
- **Reminders only fire while Chrome is running.** If Chrome was closed when reminders were due, you get one “You missed N reminders” notification the next time it starts.
- **Sound and voice:** see [Sounds](#sounds) and [Voice reminders and commands](#voice-reminders-and-commands).
- **Check it works:** **⚙ Settings → Send test notification** shows a sample reminder right away, with the Mark done / Snooze buttons (they don't change anything) and your chosen sound. If it doesn't appear, see [Troubleshooting](#troubleshooting).

## Troubleshooting

**Reminders or the test notification don't appear**

- **macOS:** open **System Settings → Notifications** and allow notifications for **both** “Google Chrome” **and** “Google Chrome Helper (Alerts)”. Set the alert style to **Persistent**, or macOS hides reminders after a few seconds, and Do Not Disturb / Focus hides them completely.
- **Windows:** **Settings → System → Notifications**: notifications on, and on for Google Chrome; turn off Do not disturb / Focus assist.
- **Chrome:** `chrome://settings/content/notifications` must not block notifications, and Chrome must be running (closing the last window can quit it on some systems).
- **No sound?** Check **⚙ Settings → Sound** is on with the volume above 0 and press **Test sound**; check your system volume and that Chrome isn't muted in the system mixer.
- **Still nothing?** Open `chrome://extensions`, turn on Developer mode, click **service worker** under Pyng and look in the Console: every failed notification is logged as `Pyng: notification "…" failed: <reason>`. The Settings dialog also shows the reason after **Send test notification**.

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
| `src/capture.js` | What happens after you type or speak: add tasks, run a command, or ask "Which task?" (shared by every view) |
| `src/commands.js` | Runs voice commands (snooze, move, done, delete) with Undo, and the "Added: … · 🔔 5:50 AM" text |
| `src/sounds.js` | Reminder tones synthesized with Web Audio (no audio files) |
| `src/offscreen.html` / `offscreen.js` | Hidden page that plays reminder sounds for the service worker |
| `src/rows.js` | Row icon buttons (Edit · Snooze · Delete), reminder bell, snooze chip menu, Undo toast, delete/snooze with Undo |
| `src/time.js` | Clock line, 12h/24h time display, time-field parsing |
| `src/theme.css` | Brand tokens, fonts and shared components used by every page |
| `src/fonts/` | Inter + Space Grotesk (woff2) and their OFL licenses |
| `assets/` | Logo mark, wordmarks and the social preview image |
| `src/providers.js` | AI providers (`transcribe`, `chat`, `testKey`), with Groq built in |
| `src/parser.js` | Prompts (tasks, spoken reminders, commands), JSON validation, relative-date import and fallbacks |
| `src/reminders.js` | When each task's reminder rings (per-task `remind`, Settings default), alarms, missed-reminder check, morning-summary alarm |

## Privacy

- Your tasks and settings are stored **only** in your browser (`chrome.storage.local`).
- Audio and text go **only** to the AI provider you configure (Groq), using **your** key, and only when you use an AI feature.
- Task titles are sent only for voice/text **commands** ("gym done"), so the AI can tell which task you mean.
- Pyng only listens when you press the mic or the shortcut.
- No analytics, no tracking, no Pyng servers. Export files contain tasks only, never your key.

Full details: [PRIVACY.md](../PRIVACY.md).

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
- [ ] Row icons (popup and side panel): Edit opens the inline editor; Delete shows "Task deleted · Undo". Done rows show only Delete; icons have tooltips and a lime focus ring; long titles end in "…" without pushing the icons out
- [ ] Popup inline edit: click a title, change fields, Enter saves, Escape cancels; Delete from the editor
- [ ] Delete → "Task deleted · Undo" for 5 s; Undo brings the task (and its reminder) back
- [ ] Done tab: today's finished tasks, newest first; Clear done + Undo
- [ ] Tab counts are right; the Overdue count turns red; the popup reopens on the last tab
- [ ] A task finished yesterday (or dated yesterday, finished today) is not in Today
- [ ] 12h times: rows, the bell, the editor's time fields, the snooze picker, notifications and the Settings morning time all show "8:15 AM"; switch to 24-hour and they all show "08:15"; typing "8:15 pm" in a time field saves 20:15, typing "99:99" blocks Save
- [ ] Type in the popup, click away, reopen: the draft is still there
- [ ] Alt+Shift+P on a normal web page opens the side panel and starts recording; pressing it again stops
- [ ] Side panel: quick add, tick a task done, "Open full board"
- [ ] Side panel shows "Allow microphone" until permission is granted
- [ ] Select text → right-click → Add to Pyng → notification "Added: …" (with and without a key)
- [ ] Live sync: a change in the side panel or context menu shows up in an open app tab without a reload
- [ ] Per-task reminder: set a task 15 min out to **10 min before**; the bell shows the time 10 minutes earlier and the reminder arrives then, saying "in 10 min". Set **None**: the bell disappears and nothing rings
- [ ] Settings default: a task left on the default follows **⚙ Settings → Remind me**; changing the setting moves its bell time
- [ ] Custom reminder: a task with **no time** set to Custom, 2 minutes ahead: the bell shows, the reminder arrives
- [ ] Snooze button: hidden on a task 1 hour away; visible once its reminder or time is within 5 minutes, and on overdue tasks
- [ ] Snooze chips (popup, board and side panel): ⏰ replaces the meta line with 10 min · 1 hour · Tonight 9 PM · Tomorrow 9 AM · Pick time…; after 8 PM "Tonight" is gone; Escape or clicking elsewhere closes it; a chip shows "Reminder snoozed to … · Undo", the bell moves, the task's own time stays; Undo puts the old reminder back; Pick time… with a past time is refused
- [ ] Settings → **Send test notification**: a sample reminder appears at once with Mark done / Snooze; each button shows "buttons work ✓" and changes no task; with notifications blocked in the OS, the dialog says what went wrong
- [ ] Snooze from a notification: the reminder stays on screen until handled; **Mark done** ticks it off; **Snooze** follows the Settings choice (10 / 30 / 60 min) counted from now; clicking the body opens the popup (or the board)
- [ ] Bell: shows only while the reminder is still to ring; gone after it rings, or when the task is done
- [ ] Quit Chrome while a reminder is due, reopen: one "You missed N reminders" notification
- [ ] Morning summary on, time set 2 minutes ahead: the summary arrives
- [ ] Badge shows today's open count, grey; turns red as soon as a task becomes overdue (within a minute)
- [ ] Voice reminder (English): "Post the reel, remind me in 1 minute" → "Added: Post the reel · 🔔 <time>", title has no "remind me", it rings in a minute
- [ ] Voice reminder (Roman Urdu / Urdu): "aaj shaam 6 baje reel script likhni hai, 10 minute pehle yaad dilana" → task at 6:00 PM with 🔔 5:50 PM; the same in Urdu script
- [ ] "10 minute pehle" on a task with no time → reminder 10 minutes from now
- [ ] "remind me at 6:30" / "kal subah 9 baje remind karna" → reminder at that time; a time already past isn't set
- [ ] Voice commands: "gym done", "snooze gym 1 hour", "gym 20 minute baad", "meeting kal 4 baje pe shift karo", "delete gym task": each shows a toast with Undo, and Undo reverses it
- [ ] Ambiguous command (two "meeting" tasks): "Which task?" with buttons; picking one runs it; Cancel changes nothing; an unknown task says it couldn't find a match
- [ ] No key: "gym done" is added as a plain task (no command)
- [ ] Settings → Sound: each tone with Test sound (chime, ping, alarm); volume changes loudness; sound off → reminders are silent
- [ ] Keep ringing on: a reminder rings again every 30 s up to 3 times; stops on Mark done / Snooze / closing it / ticking the task done in the popup
- [ ] Send test notification plays the selected (even unsaved) tone
- [ ] Confirmation sound after a successful voice add or command; off → silent
- [ ] Plan my day
- [ ] What I did today, including Copy
- [ ] Export, then Import
