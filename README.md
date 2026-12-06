<p align="center">
  <img src="assets/logo-wordmark-on-black.svg" alt="pyng." width="360" />
</p>

<p align="center"><strong>Speak your day in English or Urdu. AI turns it into tasks.</strong></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-C8F135.svg?labelColor=0A0A0B" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-C8F135?labelColor=0A0A0B" alt="Manifest V3" />
</p>

<p align="center">
  <img src="docs/demo.gif" alt="Pyng demo: speaking tasks in Urdu and English, AI picking the date and time, and a reminder ringing with sound" width="720" />
  <br />
  <a href="docs/demo.mp4">▶ Watch with sound</a>
</p>

## What it does

Pyng is an open-source, voice-first to-do list for Chrome. Say *"kal subah 10 baje gym, aur aaj shaam 6 baje reel script likhni hai, 10 minute pehle yaad dilana"* and you get two tasks with the right dates, times and a reminder. It understands English, Urdu script, Roman Urdu and any mix of them.

## Features

- 🎙️ **Voice → tasks** in English, Urdu or Roman Urdu. One sentence can become several tasks.
- 🗣️ **Voice reminders and commands:** "remind me in 30 min", "10 minute pehle yaad dilana", "gym done", "snooze gym 1 hour", each with Undo.
- 🔔 **Reminders with sound**, snooze from the list or the notification, and a catch-up for reminders missed while Chrome was closed.
- ⚡ **Always close by:** toolbar popup, side panel, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> quick capture, and right-click **Add to Pyng**.
- ✨ **Plan my day:** AI fits today's open tasks into realistic time slots.
- 🔒 **Local-first, BYOK:** no server, no account. Bring a free Groq key, or use it without one.

## Install

1. Download `pyng-v*.zip` from [Releases](https://github.com/PYNG-w/to-do-voice-extension/releases) and unzip it, or `git clone https://github.com/PYNG-w/to-do-voice-extension.git`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder that contains `manifest.json`.
4. Optional: paste a free key from https://console.groq.com/keys on the welcome page (or later in ⚙ Settings) for AI parsing and accurate Urdu voice.

Everything else (shortcuts, reminder details, how it works, file structure, test checklist) is in the **[full guide](docs/GUIDE.md)**.

## Privacy

Tasks and settings stay in your browser. Audio and text go only to Groq, with your own key, when you use an AI feature, and Pyng only listens when you press the mic or the shortcut. Details: [PRIVACY.md](PRIVACY.md).

## Troubleshooting (macOS)

No reminders? In **System Settings → Notifications**, allow notifications for both **“Google Chrome”** and **“Google Chrome Helper (Alerts)”**,
and set the alert style to **Persistent**. Then try ⚙ Settings → **Send test notification**.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
