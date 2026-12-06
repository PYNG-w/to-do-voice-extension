# Chrome Web Store listing: Pyng v1.4.0

Copy each section into the matching field in the Chrome Web Store Developer Dashboard.

Upload package: `store/pyng-store-v1.4.0.zip` (manifest.json at the zip root)

---

## Store listing tab

### Name
Pyng

### Short description (summary, max 132 characters)
Speak your day in English or Urdu and AI turns it into tasks. Voice-first to-do list with reminders, side panel and Kanban board.

### Full description
Pyng is a voice-first to-do list for Chrome. Speak your day the way you'd say it out loud and Pyng turns it into tasks with the right date, time, priority and category.

Say "kal subah 10 baje gym, phir 3 baje job applications" and you get two tasks: gym tomorrow at 10:00 AM, job applications at 3:00 PM.

LANGUAGES
• English
• Urdu (اردو)
• Roman Urdu
• Any mix of these in one sentence. Pyng understands aaj / kal / parson, subah / dopahar / shaam / raat, and "X baje".

FEATURES
• Toolbar popup: a small task manager. Speak or type, switch between Today, Upcoming, Overdue and Done, move tasks along, and edit, snooze or delete them with one click (with Undo).
• Voice input: tap the mic and speak. One sentence can become several tasks. Pyng only listens when you press the mic or the shortcut.
• Voice reminders: "remind me in 30 min", "10 minute pehle yaad dilana", "kal subah 9 baje remind karna". The reminder is set with the task.
• Voice commands: "gym done", "snooze gym 1 hour", "meeting kal 4 baje pe shift karo", "delete gym task", each with Undo. If it's unclear which task you mean, Pyng asks instead of guessing.
• Reminder sounds: Soft chime, Ping or Alarm with volume control, a test button and optional "keep ringing until I respond".
• Quick capture from any page: press Alt+Shift+P to open the side panel and start recording.
• Side panel: today's open tasks next to whatever you're reading.
• "Add to Pyng" right-click menu: select text on any page and turn it into a task.
• Kanban board: To do, Doing, Done, with drag and drop and inline editing.
• Filters: Today, Upcoming, Overdue, All.
• Reminders per task: at the task's time, 10 min, 1 hour or 1 day before, or any date and time you pick. Notifications stay on screen with Mark done and Snooze buttons, and you can snooze from the list too (10 min, 1 hour, tonight, tomorrow morning). Missed reminders are summed up when Chrome starts, and there's an optional morning summary.
• Toolbar badge with today's open tasks, red when something is overdue.
• Plan my day: AI fits today's open tasks into realistic time slots.
• What I did today: a copyable log of everything you finished.
• Export and import as JSON.
• A clean black theme with 12-hour times (24-hour optional).

BRING YOUR OWN KEY (FREE)
Pyng uses Groq for fast, accurate speech recognition (Whisper) and task parsing. Get a free key at https://console.groq.com/keys and paste it into the welcome page or Settings. Pyng works without a key too: tasks are saved as you type them, and voice uses Chrome's built-in speech recognition.

PRIVACY
• Your tasks and settings are stored only in your browser.
• No Pyng server, no account, no analytics, no tracking, no ads.
• Audio and text go only to the AI provider you choose (Groq), with your own key, and only when you use an AI feature. Task titles are sent only for voice commands, so the AI can tell which task you mean.
• Your key never leaves your browser except to authenticate with that provider.

OPEN SOURCE
Pyng is MIT-licensed. Code, issues and contributions: https://github.com/PYNG-w/to-do-voice-extension

### Category
Productivity → Workflow & Planning

### Language
English

---

## Privacy practices tab

### Single purpose
Pyng turns spoken or typed notes (English, Urdu, Roman Urdu or mixed) into a to-do list with dates, times and reminders, and lets you manage those tasks from a toolbar popup, a full tab, a side panel or the right-click menu.

### Permission justifications

- **storage:** Saves the user's tasks and settings (including their own API key) locally in chrome.storage.local, and keeps the app tab, side panel and context menu in sync.
- **alarms:** Schedules a reminder for each task at the date and time the user set (or a chosen time before it, or a custom time; snoozing moves it), the optional morning summary, and a once-a-minute check that keeps the toolbar badge's overdue colour current.
- **notifications:** Shows task reminders (with Mark done / Snooze buttons), a single "missed reminders" notice after Chrome restarts, the optional morning summary, and confirms when "Add to Pyng" has added a task.
- **offscreen:** Plays the reminder sound when a reminder fires. The service worker can't play audio, so it opens a hidden extension page (reason AUDIO_PLAYBACK), plays a short tone synthesized with the Web Audio API (no audio files, nothing downloaded) and closes it again.
- **sidePanel:** Shows a compact task list and quick-capture mic beside the page the user is viewing (opened with Alt+Shift+P or from the toolbar menu).
- **contextMenus:** Adds an "Add to Pyng" item so the user can turn selected text into a task. The selected text is read only when the user clicks the item.
- **Host permission https://api.groq.com/\*:** Sends the user's audio (speech-to-text) and text (task parsing, voice commands, Plan my day) to Groq, authenticated with the user's own API key. This is the only host Pyng contacts.
- **Microphone use:** Not a manifest permission. Chrome's standard microphone prompt is shown on the extension's own setup page; after that the mic works in the popup, app tab and side panel when the user taps it. Audio is recorded only while the user is recording and is used only to transcribe their task.

### Remote code
No, I am not using remote code. All JavaScript ships inside the extension package (CSP: `script-src 'self'`). There is no eval, no remotely hosted scripts and no dynamic import from the network. The only network calls are data requests (JSON and audio) to api.groq.com.

### Data usage

**What user data does this item collect?** Tick these boxes:
- **Personal communications:** the user's voice recordings and typed task text are sent to the user's chosen AI provider (Groq) to transcribe and parse them. For voice commands ("gym done"), the titles, dates and times of the user's open tasks are sent too, so the AI can match the task.
- **Website content:** with "Add to Pyng", the text the user selected on a page is sent to the AI provider to turn it into a task.

Leave every other category unticked (personally identifiable info, health, financial and payment, authentication, location, web history, user activity). Pyng doesn't collect them. The user's API key is stored locally and sent only to the provider it belongs to, as an Authorization header.

**Certify all three statements:**
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Notes for your own reference:**
- Nothing is sold, shared for advertising or used for analytics.
- Tasks and settings stay local in chrome.storage.local. There is no developer server, and the developer never receives any user data.
- Audio and text go only to the AI provider the user configures (Groq), directly from the browser, authenticated with the user's own key, and only when the user uses an AI feature.
- Removing the extension deletes all stored data.

### Privacy policy URL
https://github.com/PYNG-w/to-do-voice-extension/blob/main/PRIVACY.md

---

## Graphics

| Asset | File | Size |
|---|---|---|
| Store icon | `icons/icon128.png` | 128×128 |
| Screenshot 1: main board | `store/screenshot-1.png` | 1280×800 |
| Screenshot 2: toolbar popup over a webpage | `store/screenshot-2.png` | 1280×800 |
| Screenshot 3: side panel next to a webpage | `store/screenshot-3.png` | 1280×800 |
| Screenshot 4: welcome / setup page | `store/screenshot-4.png` | 1280×800 |
| Small promo tile | `store/promo-440x280.png` | 440×280 |

The screenshots use made-up sample data.
