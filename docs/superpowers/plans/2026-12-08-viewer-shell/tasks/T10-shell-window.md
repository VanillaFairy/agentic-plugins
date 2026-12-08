# Task T10: The shell window: tabs, host, keys and the settings plumbing

rigor: verify
size: ~36 turns (10 edit sites, 11 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | high | Electron wiring the spec describes but no test pins; many states meet in main.ts |
| review | opus | medium | |
| fix | sonnet | high | |
| re-review | opus | low | |

## References
- Read: `../shared/architecture.md` § Folders and § Module boundaries and § How the shell is built
- Read: `../shared/interfaces.md` § Shell pure parts and § Shell file and process helpers and § Preload API and § Messages between shell and host
- Read: `../knowledge/crlf-edits.md`
- Read: `../knowledge/stop-standalone-server.md`
- Note: spec §6 (The shell) and §7 Save and Cancel in `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`; the tab strip's look is the top of `docs/superpowers/specs/2026-12-08-viewer-shell-settings-mockup.html`.

## Dependencies
- Depends on: T07b (the host), T08 (`config.ts`, `restore.ts`, `tabs.ts`), T09 (`host-process.ts`, `store.ts`); T02 and T05 for the hand check (the real viewers' app starts)
- Depended on by: T11

## Scope
**Files:**
- Create: `viewer-shell/shell/main.ts`
- Create: `viewer-shell/shell/preload.ts`
- Create: `viewer-shell/common/ui-api.ts`
- Create: `viewer-shell/ui/chrome.html`, `viewer-shell/ui/chrome.tsx`, `viewer-shell/ui/chrome.css`
- Create: `viewer-shell/scripts/build.mjs`

**BOUNDARY: you MUST NOT create or modify files outside this list.** (`start.bat`, the icon and
the shortcut are T12's; the dialog page is T11's.)

## What it is for
The window the user opens instead of two consoles: a strip of tabs, one per viewer, each a
sandboxed web view on `<id>.localhost:<port>`, served by the host this window spawns and stops.
This task also holds every main-process handler the Settings dialog calls; T11 draws the dialog.

## Positive Constraints (DO)
- **`scripts/build.mjs`**: esbuild (the API, not the CLI), into `dist/`:
  - `shell/main.ts` → `dist/main.cjs` and `shell/preload.ts` → `dist/preload.cjs`: `bundle`,
    `platform: 'node'`, `format: 'cjs'`, `target: 'es2022'`, `external: ['electron']`;
  - `ui/chrome.tsx` → `dist/chrome.js`: `bundle`, `platform: 'browser'`, `format: 'esm'`,
    `jsx: 'automatic'`, `jsxImportSource: 'preact'`;
  - copy `ui/chrome.html` and `ui/chrome.css` into `dist/`.
  Keep the browser entries in one array (`const PAGES = ['chrome']`) so T11 adds `'dialog'` there.
  Exit non-zero on a build error.
- **`common/ui-api.ts`**: exactly `interfaces.md` § Preload API.
- **`shell/preload.ts`**: `contextBridge.exposeInMainWorld('shell', api)` where `api: ShellApi`
  maps each method to its channel (`ipcRenderer.send` / `ipcRenderer.invoke`; `onView` subscribes
  to `view`). Only the chrome and dialog views get this preload; viewer views get none.
- **`shell/main.ts`**, in this order of concerns:
  - **Launch.** `app.requestSingleInstanceLock()`; without it `app.quit()`. `second-instance` →
    restore and focus the window. `app.setAppUserModelId('vanillafairy.viewer-shell')`.
    `shellDir = app.getAppPath()`, `dataDir = app.getPath('userData')`. `logFile = rotateLog(join(dataDir, 'logs'))`.
  - **Config.** `mergeConfig(readText(join(shellDir, 'viewers.json')) ?? '', readText(join(dataDir, 'settings.json')), shellDir)`.
    Each note → appended to the log. An error → the window opens with the chrome view only,
    showing the error text in place of tabs (send it as a view with no tabs and a `logTail` of
    the error), and no host starts.
    Apply General: `nativeTheme.themeSource = general.theme`; `app.setLoginItemSettings({ openAtLogin: general.openAtLogin, path: process.execPath, args: [shellDir] })`.
  - **State.** `state.json` in `dataDir`: `{ bounds?: Rectangle; front?: string; urls?: Record<string, string> }`,
    read with `readText` + `JSON.parse` (a missing or unparsable file → `{}`), written with
    `writeJsonAtomic` on every `did-navigate`/`did-navigate-in-page` of a viewer view (own origin
    only) and on close.
  - **Window.** `BaseWindow` with the saved bounds (default 1400×900), `title` = the front tab's
    title, `icon: join(shellDir, 'assets', 'icon.ico')`. Views:
    - chrome: `WebContentsView` with the preload, `contextIsolation: true`, `sandbox: true`,
      loading `dist/chrome.html`; height 38, or 110 while a banner shows (host `down` or
      `port-taken`, or the front tab has `standalone`).
    - one viewer view per shown viewer: `WebContentsView` with `sandbox: true`,
      `contextIsolation: true`, `nodeIntegration: false`, no preload; fills the rest; only the
      front tab's is visible (`setVisible`). Lay out again on the window's `resize`.
  - **Node check.** At launch, `execFileSync('node', ['--version'])`. When it throws, or the
    major version is below 26, don't spawn the host: reduce `{ type: 'host-exit', code: null }`,
    so the banner says Node 26 or later is needed. **Start again** checks again.
  - **Host.** `new HostProcess({ command: 'node', args: [join(shellDir, 'host', 'main.ts')], cwd: shellDir, logFile, onMessage, onExit })`;
    `start({ type: 'start', port: general.port, apps: shown viewers' { id, dir } })` and reduce
    `{ type: 'host-spawned', at: Date.now() }`. Every host message and exit goes through
    `reduce`; after each, push `{ view, logTail: tailLines(logFile, 12) }` to the chrome on
    `view`, update the window title and the layout, and update the viewer views:
    - a tab turning `ready`: `loadURL(lastUrl[id] ?? restorableUrl(general.reopenPages ? state.urls?.[id] : undefined, id, port))`;
      `lastUrl[id]` is the view's own-origin URL from its navigation events;
    - a tab `failed`, or the host `down`/`port-taken`: load a status page (a `data:text/html`
      URL: the tab's title, what happened, the error HTML-escaped, and `tailLines(logFile, 30)` in
      a `<pre>`; plain styles that follow `prefers-color-scheme`);
    - a tab `installing`/`starting` that has never loaded its viewer: the same status page
      saying it is installing or starting. One that has loaded keeps its page until `ready`.
    - `onExit(code, stopped)`: `stopped` → nothing; `75` → reduce, then start again at once;
      anything else → reduce (the banner shows). No automatic retry.
    - `port-taken` → the banner (the reducer already marks it).
    - The window's `focus` → `host.send({ type: 'check-standalone' })`.
  - **Viewer views.** `page-title-updated` → reduce `title`. `will-navigate` to another origin
    (not the view's own, not `data:`) → `preventDefault()` and `shell.openExternal(url)`.
    `setWindowOpenHandler` → `shell.openExternal(url)` for `http:`/`https:`, `{ action: 'deny' }`.
  - **Keys.** `before-input-event` on every view's `webContents` (`input.type === 'keyDown'`),
    `preventDefault()` when handled:
    `Ctrl+1`…`Ctrl+9` → that tab; `Ctrl+Tab` / `Ctrl+Shift+Tab` → next / previous;
    `F5` → reload the front viewer view; `Ctrl+Shift+R` → restart the host (stop, then start, as
    above); `F12` → `toggleDevTools()` on the front viewer view; `Ctrl+Shift+L` →
    `shell.openPath(logFile)`; `Ctrl+,` → open Settings; `Esc` while Settings is open → close it.
  - **Settings overlay.** Open: create a new `WebContentsView` with the preload, transparent
    (`setBackgroundColor('#00000000')`), loading `dist/dialog.html`, sized to the whole window,
    and `contentView.addChildView` it on top; focus it. Close: `removeChildView`, then
    `webContents.close()`, and forget it. Every open is a fresh page, so Cancel and `Esc` drop
    all changes (spec §7) and each open loads a fresh snapshot. Its bounds follow the window's.
  - **IPC handlers** (channels from `interfaces.md`):
    - `select-tab`, `dismiss-standalone` → reduce `front` / `dismiss-standalone`.
    - `start-host-again`, `restart-host` → restart the host. `open-settings`, `close-settings`,
      `open-log` → as the keys.
    - `load-settings` → `SettingsSnapshot`: General; every viewer from the merged config in
      `viewers.json` order with `shown`, `dir`, its state (`hidden` when not shown, `host-down`
      when the host isn't up, else the tab's state), version, error, and `fields` from
      `settings-get` for each ready one (await the matching `settings` reply, 3 s timeout →
      `null`); `hostStartedAt` from the view; `shellVersion` from `app.getVersion()`;
      `nodeVersion` from `execFileSync('node', ['--version'])`, read once at launch
      (`'not found'` when it throws).
    - `pick-folder` → `dialog.showOpenDialog(window, { properties: ['openDirectory'], defaultPath })` → the path or `null`.
    - `save-settings(changes)` → `SaveResult`:
      1. For each viewer with non-empty `values`: `settings-save`, await `saved` (10 s timeout →
         `[{ key: '', message: 'The server did not answer. Try again.' }]`). Non-empty problems
         go into `problems[id]`.
      2. If any viewer has problems, return `{ ok: false, problems }` now: General and the
         shell-owned rows are not written.
      3. Build the new `ShellSettings` from the merged one plus `changes.general` and each
         viewer's `shown`/`dir`; check it with `mergeConfig(viewersText, JSON.stringify(next), shellDir)`;
         an error → `{ ok: false, problems: { general: [{ key: '', message: error }] } }`.
      4. `writeJsonAtomic(join(dataDir, 'settings.json'), next)`; apply the theme and the login
         item at once; when the port, any `shown` or any `dir` changed, rebuild: stop the host,
         recreate the viewer views for the shown viewers, start the host on the new port.
      5. `{ ok: true }`.
  - **Close.** The window's `close`: `preventDefault()` the first time, write `state.json`
    (bounds, front, urls), `await host.stop()`, then destroy the window and `app.quit()`.
- **`ui/chrome.*`**: a Preact page on `window.shell`. A strip 38 px high: one tab per view tab
  (a dot coloured by `dotOf`, the title, the front tab marked), the gear button on the right
  (`aria-label="Settings"`, `title="Settings (Ctrl+,)"`). Below it, when one applies, a 72 px
  banner:
  - host `down` after a spawn failure (`exitCode: null`): "The server could not start. The
    viewer shell needs Node 26 or later on PATH." and a **Start again** button;
  - host `down` otherwise: "The server stopped (exit code <code>)." with the log tail in a small
    scrolling `<pre>`, and a **Start again** button;
  - host `port-taken`: "Port <port> is in use. Change it in Settings → General." with an
    **Open settings** button;
  - front tab `standalone`: "<title> is also running on its own at <url>. Both copies use the same
    files, so alerts can show twice." with a **Dismiss** button.
  - a config error (no tabs): the error text and "Fix the file and start the viewer shell again."
  Take the strip's colours, type and dot style from the mockup's tab strip; follow
  `prefers-color-scheme`. Keyboard: tabs are buttons in a `role="tablist"`, focus visible.

## Negative Constraints (DO NOT)
- Do NOT give viewer views a preload, Node integration or `sandbox: false`.
- Do NOT retry a host that exited on its own (other than 75).
- Do NOT write `settings.json` except in `save-settings`, nor `state.json` except as above.
- Do NOT import `electron` anywhere but `shell/main.ts` and `shell/preload.ts`.

## Implementation Steps

### Step 1: Build script, `ui-api.ts`, preload, then `main.ts`, then the chrome page

### Step 2: Check it
- `cd viewer-shell && npm test` → `tsc --noEmit` clean, every test green.
- `npm run build` → `dist/main.cjs`, `dist/preload.cjs`, `dist/chrome.html`, `dist/chrome.js`, `dist/chrome.css`.
- Run it by hand: `npx electron .` in the background, then:
  ```bash
  sleep 25
  curl -s http://localhost:5180/health                      # both apps "ready"
  curl -s -H "Host: tree.localhost:5180" http://127.0.0.1:5180/api/health
  curl -s -H "Host: agentics.localhost:5180" http://127.0.0.1:5180/api/health
  taskkill //im electron.exe                                 # a normal close (no /F)
  sleep 8; curl -s -m 2 http://localhost:5180/health || echo "host stopped"
  cat "$APPDATA/viewer-shell/logs/host.log" | tail -20
  ```
  Expected: health lists `tree` and `agentics` as `ready`; each app's health answers its own
  name; after the close, `host stopped`. Paste all of it into your report. (If the user's own
  viewers run standalone on 5183/5192, that's fine: they are other ports.)
- You can't see the window. Say so in the report; the orchestrator checks the look by hand.

### Step 3: Commit
```bash
git add viewer-shell/shell/main.ts viewer-shell/shell/preload.ts viewer-shell/common/ui-api.ts viewer-shell/ui/chrome.html viewer-shell/ui/chrome.tsx viewer-shell/ui/chrome.css viewer-shell/scripts/build.mjs
git commit -m "feat(viewer-shell): the window: a tab per viewer, the host's lifecycle, keys and the settings plumbing"
```

## Acceptance Criteria
- [ ] `npm test` green; `npm run build` produces the five `dist/` files
- [ ] by hand: the host's `/health` lists both viewers `ready`, and each `<id>.localhost:5180/api/health` answers that viewer's name (pasted)
- [ ] by hand: a normal window close stops the host (pasted)
- [ ] viewer views have no preload and run sandboxed; navigation off their origin and `window.open` go to the default browser
- [ ] exit 75 respawns the host at once; any other exit shows the banner with **Start again** and does not retry
- [ ] keys, each checked by reading `main.ts`'s `before-input-event` handler (the hand check presses them):
  - [ ] `Ctrl+1`…`Ctrl+9` select that tab
  - [ ] `Ctrl+Tab` / `Ctrl+Shift+Tab` select the next / previous tab
  - [ ] `F5` reloads the front viewer view
  - [ ] `Ctrl+Shift+R` restarts the host
  - [ ] `F12` toggles devtools on the front viewer view
  - [ ] `Ctrl+Shift+L` opens the log
  - [ ] `Ctrl+,` opens Settings, and `Esc` closes it
- [ ] the Settings view is created on each open and closed on each close
- [ ] a missing or pre-26 `node` shows the "needs Node 26 or later" banner without spawning
- [ ] `save-settings` follows steps 1–5: viewer problems stop General from being written; a port, shown or folder change rebuilds the views and restarts the host
- [ ] No files outside Scope were modified
