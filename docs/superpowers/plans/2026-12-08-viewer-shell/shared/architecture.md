# Architecture

The spec is `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`. This file says where its
parts go in code. Where they disagree, the spec wins.

## Folders

```
vanillafairy/
├── agent-tree-viewer/          a viewer; gains server/app-start.ts and server/settings.ts
├── agentics-viewer/            a viewer; gains server/app-start.ts and server/settings.ts
└── viewer-shell/               new
    ├── package.json            electron, esbuild, preact; tsc + vitest
    ├── viewers.json            committed defaults: id, title, dir per viewer
    ├── start.bat               install if needed, build, launch electron detached
    ├── assets/icon.png, icon.ico
    ├── common/                 types and constants both host and shell import
    │   ├── contract.ts         the host's copy of the app start contract
    │   ├── messages.ts         IPC messages between shell and host
    │   └── ui-api.ts           the preload API the shell's pages call
    ├── host/                   run by the system's node 26, never bundled
    │   ├── main.ts             IPC glue: start, settings, standalone check, version watch, stop
    │   ├── apps.ts             one slot per app: install, import, start, restart, close
    │   ├── server.ts           the http server: route, pages, 500 on a throwing handler
    │   ├── router.ts           pure: Host + Origin + path → route
    │   └── boundary.ts         pure: is this module / object a valid app start?
    ├── shell/                  the Electron main process and its pure helpers, bundled by esbuild
    │   ├── main.ts             window, views, keys, files, IPC handlers
    │   ├── preload.ts          window.shell for the chrome and dialog pages only
    │   ├── host-process.ts     spawn, log, stop-then-kill the host
    │   ├── store.ts            settings.json / state.json / log files
    │   ├── config.ts           pure: merge viewers.json and settings.json
    │   ├── restore.ts          pure: which saved URL a tab may reopen
    │   └── tabs.ts             pure: host and app messages → what the chrome shows
    ├── ui/                     the chrome and dialog pages (Preact), bundled by esbuild
    │   ├── chrome.html, chrome.tsx, chrome.css
    │   └── dialog.html, dialog.tsx, dialog.css
    ├── scripts/                build.mjs; make-ico.cjs and shortcut.cjs (run by electron)
    └── test/                   vitest; test/fixtures/ holds the host's fake apps
```

## Module boundaries

- `host/` never imports from `shell/` or `ui/`, and `shell/` never imports from `host/`. Both
  import `common/`.
- The pure modules (`host/router.ts`, `host/boundary.ts`, `shell/config.ts`,
  `shell/restore.ts`, `shell/tabs.ts`) touch no file system, process, clock or Electron. Their
  tests build inputs in memory.
- Only `shell/main.ts` and `shell/preload.ts` import `electron`. `shell/host-process.ts` and
  `shell/store.ts` use Node only, so vitest can run them.
- No file in `viewer-shell/` imports from a viewer's folder. The host reaches a viewer only by
  `import(pathToFileURL(<dir>/server/app-start.ts))` at run time.

## How the host runs

- The shell spawns `node <viewer-shell>/host/main.ts` with `stdio: ['ignore', 'pipe', 'pipe',
  'ipc']`, `cwd` = the viewer-shell folder, `windowsHide: true`. `node` is the system's, found on
  `PATH`. The host is plain `.ts` run by Node 26's type stripping, like the viewers, so
  `host/` and `common/` must use only erasable syntax (no enums, no parameter properties, no
  namespaces), and imports carry the `.ts` extension.
- The host binds `127.0.0.1:<port>` before it starts any app. Port `0` is allowed (tests use it);
  the `listening` message carries the real port.
- `import()` caches by URL, so a restart after a settings save calls the same module's `startApp`
  again. A code change needs a host restart (spec §9).

## How the shell is built

- `scripts/build.mjs` runs esbuild three times into `dist/`: `shell/main.ts` and
  `shell/preload.ts` for Node/Electron (`platform: 'node'`, `format: 'cjs'`, `external:
  ['electron']`), and `ui/chrome.tsx` + `ui/dialog.tsx` for the browser (`platform: 'browser'`,
  `format: 'esm'`, `jsx: 'automatic'`, `jsxImportSource: 'preact'`). It copies the `.html` and
  `.css` files beside their bundles.
- The package is `"type": "module"`, so the Electron bundles are `dist/main.cjs` and
  `dist/preload.cjs`; `package.json` `main` is `dist/main.cjs`. Electron runs `electron.exe .`
  from `viewer-shell/`. The pages are `dist/chrome.html` + `dist/chrome.js` and
  `dist/dialog.html` + `dist/dialog.js`.
- `tsc --noEmit` covers `common`, `host`, `shell`, `ui`, `test`; esbuild only strips types.

## Design decisions made while planning

- **Host guard.** Each viewer's `handle` no longer checks `Host`/`Origin`. Its standalone
  server start serves `guarded(app.handle)`, which runs the existing `hostAllowed` with the port
  read from `req.socket.localPort`. The host checks its own addresses in `router.ts`. The spec
  records this in §4 and §5.
- **`startApp(options)`.** `home` and `build` let tests run a viewer's app start against a temp
  folder without a vite build. The host calls `startApp()` with no argument.
- **Agentics' settings go through the running app.** Agentics keeps its state in memory and
  writes the whole file on every change (`saveState`), so a save that wrote the file from
  outside would be overwritten by the app's next write. Its `settings` object is therefore built
  inside `createApp`, which owns that state. Agent tree reads its config file only at start, so
  its `settings` live in `app-start.ts` and write the file directly.
- **The config merge lives in the shell** (`shell/config.ts`), since the shell reads both files.
- **Port 0 in tests.** Every test server listens on port 0 and reads the port back.
