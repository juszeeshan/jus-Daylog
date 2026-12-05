# Upgrading to the clean version (your data stays)

**Nothing is deleted or converted.** Your Google Sheet, your accounts, ticks, tasks, friends, reminders and Firebase setup are untouched, the Apps Script needs **no change**, and phones keep their saved data (same storage name).

## 1. Back up (2 minutes)
On GitHub: green **Code** button → **Download ZIP**. Keep it somewhere safe.

## 2. Remove the old Today folder (required)
GitHub → open the folder **Daylog** (capital D) → each file → ⋯ → **Delete file** → Commit. (The new one is lowercase `daylog`.)

## 3. Upload the new files
Unzip `jus-Daylog-clean.zip`. On GitHub: **Add file → Upload files** → drag in everything inside the unzipped folder (all files and folders) → **Commit changes**. Same names are replaced, so your site address does not change. `config.js` already has your API URL and Firebase keys.

## 4. Clean up old files (optional, they are no longer used)
Delete: `tweaks.js`, `extras.js`, `extras-sw.js`, `install.js`, `weekly.js`, `themes.css`, `themes-extra.css`, `themes-extra.js`, `stepslive.js` and the `widgets` folder.

## 5. Optional: task names longer than 40 characters
The Apps Script refuses names over 40 characters, which is why long names looked cut off. To allow 80:
1. Apps Script → `Code.gs` → find `name.length > 40` and change it to `name.length > 80`; in the same line change the text `1–40 characters` to `1–80 characters`.
2. Deploy → Manage deployments → ✏ → New version → Deploy.
3. In `config.js` set `TASK_NAME_MAX: 80`.
Do step 3 only after steps 1–2, otherwise long names will be refused by the server.

## What changed
- One clean code base: the add-on files were merged into `app.js` / `wheel.js` / `styles.css`.
- Themes: **Light** and **Matte dark** only. Old themes map automatically (Ocean, Sunrise, Forest, Lavender → Light; Midnight, Amoled → Dark; Auto follows the phone).
- Steps card removed from the main screen. The **Steps** tab still opens the separate Jus Steps page.
- Fixed: a ticked task could jump back off when an older answer from the server arrived late.
- Task names show a counter (`23/40`) instead of silently cutting.
- Dropped (they only served the Steps card/widget): background-sync, periodic-sync, Windows widget and share-target.

## Update 2 (5 Dec): ticks and notifications
- Replace `app.js`, `push.js`, `sw.js`, `daylog/sw.js` on GitHub with the new ones (same names).
- In Apps Script replace the whole `Push.gs` with the new one, then **Deploy → Manage deployments → ✏ → New version → Deploy**. No other script changes.
- New: Settings → **Diagnostics** shows the app version and recent activity. If a tick ever goes missing again, tap **Copy** there and send it to me.
- New: in Apps Script run **`pshDiagnose`** to check notifications step by step (see `docs/PUSH-SETUP.md`, last section).
