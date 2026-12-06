# Privacy Policy: Pyng

_Last updated: 6 December 2026 (v1.4)_

Pyng is built to be local-first. Here is exactly what happens with your data.

## What is stored, and where

- **Tasks** (title, original text, date, time, priority, category, status and timestamps) are stored in `chrome.storage.local`, inside your own browser profile.
- **Settings** (your name, AI provider, API key, model names, voice language and time zone) are stored in the same place.
- **Popup draft and last tab:** unsent text in the toolbar popup and the tab you last used are kept in `chrome.storage.session` (memory only, cleared when the browser closes).
- **Last seen time:** a timestamp updated every minute while Chrome runs, stored in `chrome.storage.local`, so Pyng can tell you about reminders you missed while Chrome was closed.
- Nothing is synced to any Pyng server. **There is no Pyng server.**

## What is sent, and to whom

Data leaves your browser only when you use an AI feature **and** have added your own API key:

| Feature | Sent to | What is sent |
|---|---|---|
| Voice input (with key) | Your chosen provider (Groq) | The audio clip you recorded |
| AI task parsing (including spoken reminders) | Your chosen provider (Groq) | The text you typed or spoke, plus the current date, time and time zone |
| Voice/text commands ("gym done", "snooze gym 1 hour") | Your chosen provider (Groq) | The text, plus your open tasks' id, title, date and time, so the AI can tell which task you mean. **Only** sent when the text sounds like a command (e.g. it contains "done", "ho gaya", "snooze", "baad", "shift", "delete"); otherwise no task titles are sent |
| "Add to Pyng" (right-click on selected text) | Your chosen provider (Groq) | Only the text you selected, and only when you click the menu item |
| Welcome page "Test & save" | Your chosen provider (Groq) | One tiny test message ("Reply with OK.") |
| Plan my day | Your chosen provider (Groq) | Today's open tasks (id, title, priority, category, time) and the current time |

These requests go directly from your browser to the provider (`https://api.groq.com`), authenticated with **your** key. The provider's own privacy policy applies to that data: <https://groq.com/privacy-policy/>.

**Pyng only listens when you press the mic button or the keyboard shortcut.** It never records in the background.

**Without a key,** voice input uses your browser's built-in speech recognition (the Web Speech API). In Chrome, that audio is processed by Google's speech service under Google's terms. Pyng itself sends nothing.

## Your API key

- Your key is stored only in `chrome.storage.local` in this browser.
- It is never written to files, never logged and never included in exports.
- It is sent only in the `Authorization` header of requests to your chosen provider.

## Permissions

- `storage`: save tasks and settings locally.
- `alarms`, `notifications`: task reminders (with "Mark done" / "Snooze" buttons), the missed-reminders and optional morning-summary notifications, the "Added: …" confirmation, and a once-a-minute check that keeps the toolbar badge up to date. Notifications are created locally by Chrome; nothing is sent anywhere.
- `offscreen`: a hidden extension page that plays reminder sounds (Chrome's background worker can't play audio). The sounds are generated in the browser; nothing is downloaded or sent.
- `sidePanel`: the compact side panel.
- `contextMenus`: the "Add to Pyng" right-click item. Pyng reads the selected text only when you click it, and has no access to page contents otherwise.
- `https://api.groq.com/*`: send AI requests to Groq.

## What Pyng does not do

- No analytics, telemetry, crash reporting or tracking.
- No ads and no selling or sharing of data.
- No remote code. All code ships inside the extension.

## Deleting your data

Remove the extension from `chrome://extensions`, which deletes all of its stored data. You can also delete individual tasks in the app, or clear your key in Settings.

## Contact

Open an issue in this repository.
