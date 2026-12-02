# Build progress (Mariam Grey Expiry Dashboard)

If a chat is interrupted: upload this zip to a new chat and say "continue from PROGRESS.md".

## STATUS: all planned code is written
- Logic, time, DB, services, session, IPC, preload, main: written; 56 tests pass, 3 skipped until `npm install` (xlsx import, Excel export, PDF export)
- React UI (src/): written, NOT yet compiled or run anywhere (no Vite/Electron in the build sandbox). Expect small first-run fixes.
- README.md has the Windows setup, build and usage steps.

## NEXT (after the user runs it on Windows)
1. `npm install`, `npm test` (xlsx/pdf tests should now run), `npm run dev`; fix anything that breaks
2. Check each screen by hand; `npm run dist`; install on a second PC and test restore
3. `_earlier-attempt/` holds superseded files from an earlier draft: ignore/delete
