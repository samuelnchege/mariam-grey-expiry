# Mariam Grey Expiry Dashboard

Windows desktop app (Electron + React + SQLite) for monitoring product batch expiry at Mariam Grey Pharmacy.
Expiry monitoring only: no stock, sales, suppliers or staff logins.

## 1. Run it on Windows (first time)

1. Install **Node.js version 22** (22.13 or newer 22.x) from https://nodejs.org/en/download (use the version selector / "previous releases" if the default is newer). **Do not use Node 26 or other very new versions**: the database library has no ready-made Windows build for them and `npm install` fails with "find Python" errors.
2. Unzip this project to a short path with no spaces and outside OneDrive/Documents, e.g. `C:\mariam-grey-expiry` (so that `C:\mariam-grey-expiry\package.json` exists, not a folder inside a folder).
3. Open **PowerShell** in that folder (in File Explorer: click the address bar, type `powershell`, press Enter).
4. Run:
   ```
   npm install
   npm test
   npm run dev
   ```
   - `npm install` downloads everything (a few minutes). If it fails while building `better-sqlite3`, install
     **Visual Studio Build Tools** (workload "Desktop development with C++") and run `npm install` again.
   - `npm test` runs the automated tests. All should pass.
   - `npm run dev` opens the app. **It needs internet on every start** (it verifies the date and time first).

## 2. Build the installer for the pharmacy computer
```
npm run dist
```
The installer (`Mariam Grey Expiry Dashboard Setup x.y.z.exe`) appears in the `release` folder. Copy it to the pharmacy PC and run it.
Windows may show a "SmartScreen / unknown publisher" warning because the installer is not code-signed: choose **More info > Run anyway**.

## 3. Daily use
- **All Products**: add products, open a product to add/edit batches (manufacturing + expiry dates, DD/MM/YYYY).
- **Expiry Calendar**: pick a month and year (or a quick filter) to list the batches expiring then. Click a row to open the product.
- **Export PDF / Export Excel**: exports **only** the batches currently listed, with a blank column for physical verification.
- **Expiry Reports**: same filters, focused on exporting.
- **Database & Backup**: make a backup file (e.g. to a USB drive) and restore one (also how you move to another computer).
- **Settings**: warning thresholds, time status. The automatic-deletion policy is fixed.

### Import the QuickBooks product list (one time)
1. QuickBooks Desktop: *Lists > Item List*, then *Excel > Export a Copy / Create New Worksheet* (or export to CSV).
2. App: **All Products > Import products**, choose the file, pick the column with product names, review, confirm.
3. If the export is an old `.xls` file, open it in Excel and *Save As .xlsx* first (or export as CSV).

## 4. Automatic deletion rule
An expired batch is permanently deleted when the trusted Lagos date is **on or after one calendar month after its expiry date**
(05/11/2026 -> 05/12/2026; 31/01/2027 -> 28/02/2027). A batch is still valid on its expiry date and counts as expired the day after.
Only the batch is deleted, never the product or its other batches. Deletion only runs when the app has verified time from the internet this session
and nothing suspicious happened (sleep/resume, Windows clock change, restore, internet time earlier than a previous check). Otherwise records are kept.

## 5. How the trusted clock works (and its limits)
- At startup the app asks several HTTPS sites for the time (needs at least 2 that agree) and anchors it to a monotonic timer.
  The Windows date is not used for expiry or deletion, so changing it has no effect while the app runs.
- After startup the app works offline; the clock keeps advancing. It re-checks after sleep, after a restore, when the Windows clock jumps, and every few hours.
- **Limit:** an offline desktop app cannot be made tamper-proof against someone with full administrator control of the PC and the app files.
  The design is conservative (it pauses deletion when unsure), but it is not a guarantee. Keep backups.

## 6. Where data lives
`%APPDATA%\mariam-grey-expiry-dashboard\` : `mariam-grey-expiry.db`, `time-state.json`, `safety-copies\` (automatic copies made before every restore).

## 7. Project layout
```
electron/   main process: main.js, preload.js, ipc.js, session.js, db/, logic/, time/, services/
src/        React interface (pages/, components/)
tests/      automated tests (node --test)
_earlier-attempt/  superseded files from an earlier draft; safe to delete
```

## 8. Test status (be aware)
Tested automatically: dates/expiry/retention rules, product & batch rules, filters, dashboard counts, automatic deletion edge cases,
import classification (CSV), report content, backup/restore, trusted-time logic and session behaviour (startup, offline, sleep, clock change, restore).
Needs `npm install` to run: `.xlsx` import, Excel export and PDF export tests.
**Not tested yet (needs a real Windows machine):** the Electron window itself, the React screens, the real internet time check, `npm run dist` installer, installing on a second PC.

## 9. If the installed app says "Cannot find module ..." (works in `npm run dev` but not when installed)
`npm run dist` repairs this by itself: after packing, `scripts/after-pack.js` copies any library the builder left out into the app,
and a final check prints **OK** or **PROBLEM**. If you ever see PROBLEM, do not use that installer (see the message printed).
You can run the check alone with `npm run verify:pack`. To see the real error of an installed build, start it from PowerShell:
`& ".\release\win-unpacked\Mariam Grey Expiry Dashboard.exe"` (messages appear in that window).
