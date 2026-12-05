# Privacy Policy: Pyng

_Last updated: 4 December 2026 (v1.1)_

Pyng is built to be local-first. Here is exactly what happens with your data.

## What is stored, and where

- **Tasks** (title, original text, date, time, priority, category, status and timestamps) are stored in `chrome.storage.local`, inside your own browser profile.
- **Settings** (your name, AI provider, API key, model names, voice language and time zone) are stored in the same place.
- Nothing is synced to any Pyng server. **There is no Pyng server.**

## What is sent, and to whom

Data leaves your browser only when you use an AI feature **and** have added your own API key:

| Feature | Sent to | What is sent |
|---|---|---|
| Voice input (with key) | Your chosen provider (Groq) | The audio clip you recorded |
| AI task parsing | Your chosen provider (Groq) | The text you typed or spoke, plus the current date, time and time zone |
| "Add to Pyng" (right-click on selected text) | Your chosen provider (Groq) | Only the text you selected, and only when you click the menu item |
| Welcome page "Test & save" | Your chosen provider (Groq) | One tiny test message ("Reply with OK.") |
| Plan my day | Your chosen provider (Groq) | Today's open tasks (id, title, priority, category, time) and the current time |

These requests go directly from your browser to the provider (`https://api.groq.com`), authenticated with **your** key. The provider's own privacy policy applies to that data: <https://groq.com/privacy-policy/>.

**Without a key,** voice input uses your browser's built-in speech recognition (the Web Speech API). In Chrome, that audio is processed by Google's speech service under Google's terms. Pyng itself sends nothing.

## Your API key

- Your key is stored only in `chrome.storage.local` in this browser.
- It is never written to files, never logged and never included in exports.
- It is sent only in the `Authorization` header of requests to your chosen provider.

## Permissions

- `storage`: save tasks and settings locally.
- `alarms`, `notifications`: task reminders and the "Added: …" confirmation.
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
