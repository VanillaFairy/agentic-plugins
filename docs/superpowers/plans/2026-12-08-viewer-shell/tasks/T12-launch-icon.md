# Task T12: Launching it: start.bat, the icon, shortcuts and the README

rigor: verify
size: ~20 turns (7 edit sites, 3 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | medium | |
| review | opus | medium | |
| fix | sonnet | medium | |
| re-review | opus | low | |

## References
- Read: `../shared/architecture.md` § Folders and § How the shell is built
- Read: `../shared/interfaces.md` § Preload API (the Windows app id, at its end)
- Read: `../knowledge/crlf-edits.md`
- Note: spec §6 Launching it and Icon in `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`.

## Dependencies
- Depends on: T06 (the project and Electron installed)
- Depended on by: — (the final hand check uses it)

## Scope
**Files:**
- Create: `viewer-shell/assets/icon.png` (a copy of `docs/superpowers/specs/2026-12-08-viewer-shell-icon.png`)
- Create: `viewer-shell/assets/icon.ico` (made by `npm run icon`)
- Create: `viewer-shell/scripts/make-ico.cjs`, `viewer-shell/scripts/shortcut.cjs`
- Create: `viewer-shell/start.bat`, `viewer-shell/README.md`
- Modify: `README.md` (the repo's, § Tools: one paragraph)

**BOUNDARY: you MUST NOT create or modify files outside this list.**

## What it is for
The user starts the viewer shell by double-clicking `start.bat`, or from a Start-menu or desktop
shortcut they can pin to the taskbar. This task makes those, the icon they show, and the README
that says how to use it.

## Positive Constraints (DO)
- `assets/icon.png`: copy the chosen design as is (`cp`); it is 1024 px with a transparent background.
- `scripts/make-ico.cjs`, run by `npm run icon` (`electron scripts/make-ico.cjs`): read
  `assets/icon.png` with `nativeImage.createFromPath`; for 16, 24, 32, 48 and 256 px,
  `resize({ width: s, height: s, quality: 'best' }).toPNG()`; write `assets/icon.ico` as an ICO
  of PNG-compressed entries: a 6-byte header (reserved 0, type 1, count 5), a 16-byte entry per
  size (width and height as bytes with 0 meaning 256, colours 0, reserved 0, planes 1, 32 bits
  per pixel, the PNG's byte length, its offset), then the PNGs in order. Then `app.quit()`. Run
  it and commit the `.ico`.
- `scripts/shortcut.cjs`, run by `npm run shortcut` (`electron scripts/shortcut.cjs`): with
  `shell.writeShortcutLink(path, 'create', { target: process.execPath, args: \`"${shellDir}"\`, cwd: shellDir, icon: <assets/icon.ico>, iconIndex: 0, appUserModelId: 'vanillafairy.viewer-shell', description: 'Agent tree viewer and agentics viewer in one window' })`,
  write `Viewer shell.lnk` into `join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')`
  and into `app.getPath('desktop')`; print both paths; `app.quit()`. `shellDir` is the folder
  above `scripts/`. A failed write prints which and exits 1.
- `start.bat`:
  ```bat
  @echo off
  rem Starts the viewer shell: one window with the agent tree viewer and the agentics viewer as tabs.
  rem Installs and builds it first when needed, then leaves no console behind.
  cd /d "%~dp0"
  if not exist node_modules (
    call npm install || (pause & exit /b 1)
  )
  call npm run build || (pause & exit /b 1)
  start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
  ```
- `viewer-shell/README.md`, plain and short: what it is (both viewers as tabs in one window, one
  server the window starts and stops); how to start it (`start.bat`; `npm run shortcut` for the
  Start-menu and desktop shortcuts, which start it without rebuilding, so run `start.bat` once
  after pulling changes to the shell); the keys table from spec §6; Settings in one paragraph;
  where its files are (`%APPDATA%\viewer-shell\`: `settings.json`, `state.json`, `logs\`);
  that the viewers still start on their own with their own `start.bat`; what to do when the port
  is taken (Settings → General) and when the server won't start (Node 26 or later on `PATH`,
  then **Start again**; the log under `logs\host.log`, `Ctrl+Shift+L`).
- The repo `README.md`, § Tools: one paragraph after the two viewers': "`viewer-shell/` is a
  desktop window that shows both viewers as tabs and runs the one server they need; start it with
  `viewer-shell\start.bat`."

## Negative Constraints (DO NOT)
- Do NOT edit the icon image (no recolouring, cropping or rim): the user chose it as drawn.
- Do NOT add dependencies (Electron's `nativeImage` and `shell` do the work).

## Implementation Steps

### Step 1: Copy the icon, write and run `make-ico.cjs`
`cd viewer-shell && npm run icon`, then check the result:
```bash
node -e "const b=require('fs').readFileSync('assets/icon.ico');console.log(b.readUInt16LE(2),b.readUInt16LE(4),[...Array(b.readUInt16LE(4)).keys()].map(i=>b[6+i*16]||256))"
```
Expected: `1 5 [ 16, 24, 32, 48, 256 ]`.

### Step 2: Write `shortcut.cjs`, `start.bat` and the READMEs
Don't run `npm run shortcut`: it writes to the user's Start menu and desktop, which is theirs to
choose. Check the script parses: `node --check scripts/shortcut.cjs`.

### Step 3: Commit
```bash
git add viewer-shell/assets viewer-shell/scripts/make-ico.cjs viewer-shell/scripts/shortcut.cjs viewer-shell/start.bat viewer-shell/README.md README.md
git commit -m "feat(viewer-shell): start.bat, the icon and shortcuts, and how to use it"
```

## Acceptance Criteria
- [ ] `assets/icon.png` is byte-identical to the spec's icon (`cmp`)
- [ ] `assets/icon.ico` holds the five sizes (pasted check output)
- [ ] `start.bat` installs when `node_modules` is missing, builds, and starts Electron detached
- [ ] `shortcut.cjs` sets the target, arguments, icon and the app id `vanillafairy.viewer-shell`, and was not run
- [ ] the viewer-shell README covers start, shortcuts, keys, Settings, files and the two failure cases; the repo README has the paragraph
- [ ] No files outside Scope were modified
