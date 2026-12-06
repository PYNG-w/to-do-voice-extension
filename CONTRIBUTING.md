# Contributing to Pyng

Thanks for helping! Pyng is intentionally simple: plain HTML, CSS and vanilla JavaScript (ES modules). There are no frameworks, no npm and no build step.

## Run locally

1. Clone the repo.
2. Open `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → select the repo folder.
3. Click the Pyng toolbar icon to open the popup; **Open full board →** opens the app tab.
4. After editing code, click **↻ Reload** on the Pyng card in `chrome://extensions`, then reload the app tab.

**Debugging**

- App tab: right-click → **Inspect**.
- Service worker: on `chrome://extensions`, click the **service worker** link on the Pyng card.
- Side panel: right-click inside the panel → **Inspect**.
- To see the welcome page again: ⚙ Settings → **Open setup guide**. To test the real first-install flow, remove the extension and load it again.

## Code structure

```
manifest.json        permissions, service worker, popup, side panel, shortcut, icons
src/background.js    service worker: open/focus the app tab; Alt+Shift+P → side panel; "Add to Pyng" menu;
                     alarms → notifications; welcome page on install
src/theme.css        brand tokens, fonts and shared components: load it first on every page
src/popup.html/.css/.js       toolbar popup (UI only)
src/app.html/.css/.js         the full board (UI only)
src/sidepanel.html/.js        compact side panel (UI only)
src/welcome.html/.css/.js     first-run setup (UI only)
src/storage.js       the ONLY file that reads/writes chrome.storage (+ onChanged live sync, quick-capture flag)
src/tasks.js         task actions shared by all views + the service worker (save + reminders, move, import)
src/recorder.js      voice capture: MediaRecorder → Whisper with a key, Web Speech without one
src/waveform.js      live audio-level visualizer (AnalyserNode → canvas)
src/format.js        escapeHtml, friendly dates, sorting, and the Today / Upcoming / Overdue / Done views
src/editor.js        inline task editor (HTML + reading the form), shared by board, popup and side panel
src/rows.js          row icon buttons, Undo toast, delete/snooze with Undo (popup + side panel)
src/time.js          clock line ("Sun, 6 Dec · 4:30 AM PKT") and 12h/24h display
src/providers.js     AI providers: transcribe(), chat(), testKey()
src/parser.js        prompts, JSON validation, fallbacks, import validation
src/reminders.js     task alarms (Remind me offset, snooze), missed-reminder check, morning-summary alarm
src/fonts/           Inter + Space Grotesk woff2 (OFL, licenses alongside)
icons/               16, 32, 48 and 128 px icons (rendered from assets/logo-mark.svg)
assets/              logo SVGs (paths, no fonts needed) and the social preview
docs/                demo assets
```

Ground rules:

- **One job per file.** Only `storage.js` touches `chrome.storage`. The DOM lives only in the page scripts (`app.js`, `popup.js`, `sidepanel.js`, `welcome.js`) and the UI helpers (`editor.js`, `rows.js`, `recorder.js`, `waveform.js`). Shared logic goes in `tasks.js`, `parser.js` or `format.js`, never copied between views.
- **The service worker has no DOM.** `background.js` imports `storage.js`, `tasks.js`, `parser.js`, `providers.js` and `reminders.js`, so those files must not use `window`, `document` or `navigator`.
- **Escape all user text** with `escapeHtml()` before it goes into `innerHTML`.
- **No remote code.** MV3 forbids it. Don't add CDN scripts.
- **Never commit API keys.** Keys live only in `chrome.storage.local`. Don't log them or put them in test fixtures.

## Adding an AI provider (e.g. Gemini, OpenAI)

All AI calls go through `src/providers.js`. A provider is a plain object:

```js
const myProvider = {
  id: "gemini",
  label: "Gemini",
  async transcribe(audioBlob, settings) { /* return transcript string */ },
  async chat(messages, settings, { json }) { /* return assistant text (JSON string when json=true) */ },
  async ping(settings) { /* cheapest authenticated call; throw AIError if the key is bad */ },
};
```

Steps:

1. Write the object in `providers.js`. Use `safeFetch()` so 401, 429 and network errors become friendly `AIError`s.
2. Register it in the `PROVIDERS` map.
3. Add its API origin to `host_permissions` in `manifest.json` (e.g. `https://generativelanguage.googleapis.com/*`).
4. Add a provider dropdown to the Settings modal (`app.html` / `app.js`). `settings.provider` already exists.
5. Update `PRIVACY.md` to name the new provider.

`parser.js` doesn't need to change. It calls `chat()` and validates the result.

## Pull request guidelines

- Keep PRs small and focused, one feature or fix each.
- Match the existing style: small functions, clear comments, no new dependencies.
- Test by hand with the manual test checklist and say in the PR description which items you ran.
- Include screenshots or a GIF for UI changes, in both light and dark mode.
- Be kind in reviews. 💜

### Manual test checklist

Use the checklist in [docs/GUIDE.md](docs/GUIDE.md#manual-test-checklist).
