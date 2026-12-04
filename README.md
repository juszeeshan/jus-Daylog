# Jus Daylog (GitHub Pages front end)

Publish this folder as it is. It contains no backend code (the Apps Script files live in Google, never in GitHub).

| File | What it does |
|---|---|
| `index.html`, `app.js` | the app: login, wheel, month, tasks, friends, settings |
| `wheel.js` | draws the 365-day wheel and handles zoom |
| `logic.js` | pure date / star / streak helpers (no screen code) |
| `styles.css` | all styles: light and matte dark |
| `push.js`, `push-sw.js` | optional phone notifications (needs Firebase, see `docs/PUSH-SETUP.md`) |
| `sw.js`, `manifest.webmanifest` | offline cache and "install as app" |
| `daylog/` | the small "Today" page |
| `steps/` | Jus Steps, a separate step-counter page |
| `config.js` | your settings: API URL, Google sign-in, Firebase |

1. `config.js`: set `API_URL` to your Apps Script `/exec` URL (leave empty for demo mode).
2. Settings > Pages > Deploy from branch (main, root).
3. App: `https://<user>.github.io/<repo>/`  Today page: `https://<user>.github.io/<repo>/daylog/`
4. After an update phones keep a cached copy: open the app, close it fully, open it again (twice if needed).

The `/exec` URL in `config.js` is visible to visitors. That is normal; your code and Sheet stay private in Google.
