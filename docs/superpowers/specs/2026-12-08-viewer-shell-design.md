# viewer shell: both viewers in one window

Date: 2026-12-08 · Path: architectural (vf-superpowers brainstorming, frontend-design for the
Settings dialog) · Status: approved 2026-12-08

Reference mockup: `2026-12-08-viewer-shell-settings-mockup.html` beside this file. It shows the
Settings dialog's look and its contents. It is a picture, not product code.

## 1. Goal

While developing, the user keeps agent-tree-viewer and agentics-viewer open side by side, which
means running `start.bat` in two folders and keeping two consoles and two servers. The viewer
shell replaces that with one desktop window. Each viewer is a tab, and one server process the
window starts and stops serves both. The user never starts a server by hand.

Each viewer stays its own project. It may move to a repo of its own later, and it still starts
on its own with its `start.bat`, exactly as today.

## 2. Decisions

The user's rulings from the design conversation. They bind the plan.

| id | decision |
|---|---|
| D1 | A desktop app window (Electron), not a bookmarked page or a browser app-mode window. |
| D2 | It lives in `vanillafairy/viewer-shell/`, beside the two viewers. It shares no code with them, so moving it to its own repo later is a folder move. |
| D3 | Each viewer gets its own Electron web view, one per tab, not iframes in one page. |
| D4 | One server process, not one per viewer. Each viewer is split into a *server start* (its own port, health probe, `--open`) and an *app start* (everything else, handing back a request handler). Standalone, the server start calls the app start. The shell's host skips the server start and calls each viewer's app start directly. |
| D5 | A config file lists the viewers by id, title and folder; the shell knows nothing else about them. |
| D6 | A Settings dialog, opened from a gear icon: a list of sections on the left (General, Agent tree viewer, Agentics viewer), the section's settings on the right. The contents are as in §7 and the mockup. |

## 3. Shape

```
 Electron (viewer-shell/shell)                 node 26 (viewer-shell/host)
 ┌─────────────────────────────────┐           ┌──────────────────────────────────────┐
 │ chrome view: tabs, gear         │   spawn   │ one http server on 127.0.0.1:5180    │
 │ ┌─────────────────────────────┐ │ ─ IPC ──► │                                      │
 │ │ view: tree.localhost:5180   │ │           │ startApp() ← ../agent-tree-viewer/   │
 │ │ view: agentics.localhost:…  │ │ ◄─ HTTP ─ │              server/app-start.ts     │
 │ └─────────────────────────────┘ │           │ startApp() ← ../agentics-viewer/     │
 │ overlay view: Settings dialog   │           │              server/app-start.ts     │
 └─────────────────────────────────┘           │ routes each request by Host header   │
                                               └──────────────────────────────────────┘
 standalone, unchanged for the user:
   start.bat → server start → startApp() → listen(own port) → --open
```

Three parts, each with one job:

- **The app start**, in each viewer: builds that viewer and hands back its handler, settings and
  close (§4).
- **The host**, `viewer-shell/host/`: one Node process that loads the app starts, serves them on
  one port and reports to the shell (§5).
- **The shell**, `viewer-shell/shell/`: the Electron window. It spawns the host, shows a tab per
  viewer and owns the Settings dialog (§6, §7).

## 4. The app start: what each viewer adds

Each viewer gains `server/app-start.ts`. It does everything its standalone start does today
except own a port: it reads the viewer's own settings, rebuilds `dist/` when the sources are
newer, starts the watchers (and agent tree's listing worker), and returns:

```ts
export const CONTRACT = 1

export async function startApp(options?: StartOptions): Promise<App>

interface StartOptions {
  home?: string                // where the settings file lives; os.homedir() when left out (tests pass a temp folder)
  build?: boolean              // rebuild dist/ when stale; true when left out (tests pass false)
}

interface App {
  contract: 1
  app: string                  // the name /api/health already reports
  version: string              // package.json's version
  standaloneUrl: string        // where its own server start would listen, e.g. http://127.0.0.1:5183
  handle(req: http.IncomingMessage, res: http.ServerResponse): void   // every route, /api/health included; no Host check
  settings: {
    fields(): SettingField[]
    save(values: Record<string, unknown>): Promise<SettingProblem[]>  // [] means saved
  }
  close(): Promise<void>       // stops watchers, workers and open streams
}

type SettingField = { key: string; group: string; label: string; hint?: string } & (
  | { kind: 'number'; value: number; unit?: string; min?: number; max?: number }
  | { kind: 'folder'; value: string | null; emptyLabel?: string; emptyHint?: string }
  | { kind: 'folders'; value: string[]; canAdd: boolean }
)
type SettingProblem = { key: string; message: string }
```

- **Why a handler and not the server itself.** Node fires every `request` event at every
  listener, so two viewers attached to one `http.Server` would both answer every request. The
  server routes, so the app hands back a handler.
- **Who checks Host and Origin.** Today each viewer answers 403 unless `Host` is
  `127.0.0.1:<port>` or `localhost:<port>` and `Origin` is absent or one of those, so no other
  site in the browser can read it. That check needs the address the app is served at, which only
  the server's owner knows, so it moves out of `handle` to the owner: the viewer's server start
  wraps `handle` with its existing `hostAllowed(headers, port)`, and the host checks its own
  addresses (§5).
- **Why the viewer describes its own settings.** The viewer stays the one owner of its settings
  file and of what a valid value is. The shell draws whatever fields it is given, so a setting a
  viewer adds later appears in the dialog without touching the shell. `save` validates with the
  viewer's own rules and writes through the viewer's own writer. That matters for agentics, whose
  state file the server also writes (`recent`, `last`, `alerted`).
- **The standalone path.** `createApp` loses its `listen`. The server start becomes:
  read the port, probe "already running", check the port is free, `startApp()`, then
  `http.createServer(app.handle).listen(port)`, `--open`, Ctrl+C. Agentics keeps its restart on
  a version bump there. Which files hold the server start doesn't change: agent tree's
  `server/main.ts`, agentics' `server/serve.ts` under its `server/main.ts` restart loop.
- **Fields each viewer exposes** (all from settings it already has):

  | viewer | key | kind | today in |
  |---|---|---|---|
  | agent tree | `maxAgeDays` | number, days, min 1 | `~/.agent-tree-viewer/config.json` |
  | agent tree | `staleMinutes` | number, minutes, min 1 | same |
  | agent tree | `port` | number, 1–65535 (standalone only) | same |
  | agentics | `roots` | folders, can add | `~/.agentics-viewer/state.json` |
  | agentics | `depth` | number, min 1 | same |
  | agentics | `recent` | folders, can't add (remove only) | same |
  | agentics | `agentics_path` | folder, empty = "Use the installed plugin", hint = the detected path | same |
  | agentics | `port` | number, 1–65535 (standalone only) | same |

- **Versioning.** Both viewers take a MINOR bump: the standalone launch, port and URLs keep
  working. Each viewer's CLAUDE.md adds the app start (`startApp`, the `App` shape, `CONTRACT`)
  to the list of things whose breaking change is MAJOR.

## 5. The host

`viewer-shell/host/main.ts`, run by the system's `node` (26 or later, the same as the viewers),
spawned by the shell with an IPC channel. It is not run inside Electron: the viewers rely on
Node 26 running `.ts` directly and on a worker thread, which Electron's bundled Node does not
promise, and a separate process lets the server restart while the window stays open.

**Starting.** The shell sends `{ type: 'start', port, apps: [{ id, dir }] }`. The host binds
`127.0.0.1:<port>`, then for each app, independently:

1. If `<dir>/node_modules` is missing, run `npm install` there. State: `installing`.
2. Import `<dir>/server/app-start.ts` and call `startApp()`. State: `starting`.
3. Check the returned object at the boundary: `contract === 1` and every member present. A
   mismatch fails with a message naming the folder and what was missing.
4. State: `ready` with its version, or `failed` with the error. One app failing never stops the
   other.

**Routing.** By the `Host` header:

| Host | answer |
|---|---|
| `<id>.localhost:<port>` with an `Origin` that is neither absent nor `http://<id>.localhost:<port>` | 403 |
| `<id>.localhost:<port>` and the app is ready | `app.handle(req, res)` |
| `<id>.localhost:<port>`, app not ready | 503, a short page saying it is starting or why it failed |
| `localhost` or `127.0.0.1` at `/health` | `{ app: 'viewer-shell-host', version, apps: { id: state } }` |
| anything else | 404, a page listing the apps and their addresses |

Chromium resolves `*.localhost` to loopback by itself, so each viewer keeps its own origin with
its pages at `/`. Its absolute `/api/...` URLs, built assets and localStorage all work untouched.

A handler that throws, or whose promise rejects, gets a 500 if nothing was sent yet. The error
is logged and the host stays up.

**Messages.**

| direction | message |
|---|---|
| host → shell | `{ type: 'listening', port }`, or `{ type: 'port-taken', port }` and exit |
| host → shell | `{ type: 'app', id, state: 'installing' \| 'starting' \| 'ready' \| 'failed', version?, error? }` |
| host → shell | `{ type: 'standalone-running', id, url }` (below) |
| shell → host | `{ type: 'settings-get', id }` → `{ type: 'settings', id, fields }` |
| shell → host | `{ type: 'settings-save', id, values }` → `{ type: 'saved', id, problems }` |
| shell → host | `{ type: 'check-standalone' }`, sent when the window gains focus |
| shell → host | `{ type: 'stop' }`: close every app, then exit 0 |

**Saving a viewer's settings.** After `save` returns no problems, the host calls that app's
`close()`, then `startApp()` again from the same module, so it reads the new values. Only that
app goes through `starting` → `ready`, and the shell reloads only its tab.

**Version bump.** The host watches each app's `package.json`. When a version changes, it closes
every app and exits with code 75. The shell starts it again at once and reloads the tabs. That
keeps agentics' self-update working, and extends it to agent tree.

**A viewer also running on its own.** When an app becomes ready, and on each
`check-standalone`, the host GETs `standaloneUrl/api/health`. If that viewer answers there, it
sends `standalone-running`. Two copies act on the same state files, so agentics alerts would
toast twice.

**Output.** stdout and stderr go to the shell, which writes them to the log (§6).

## 6. The shell

Electron 45 (latest stable is 45.6.1). TypeScript built with esbuild 0.28.2 into `dist/`: the
main process, one preload, and the chrome and dialog pages. The dialog's pages use Preact, as
both viewers do. Versions are pinned exactly. Windows only.

**Window.** One `BaseWindow` holding `WebContentsView`s:

- the **chrome** view across the top (about 38 px): the tabs and the gear;
- one **viewer** view per shown app, filling the rest. Hidden tabs stay loaded, so their live
  streams keep running;
- the **dialog** view, a transparent overlay over the whole window, added only while Settings is
  open. The chrome view's page can't draw over the other views, so the dialog needs a view of its
  own.

Each viewer view runs sandboxed with context isolation and no Node. Navigation that leaves the
view's own `<id>.localhost:<port>` origin, and every `window.open`, opens in the default browser
instead.

**Tabs.** Each tab is labelled with its view's page title (`page-title-updated`), which already
carries each viewer's status. A dot shows the app's state: installing or starting, ready, failed,
host down. A viewer view loads its URL once the app is `ready`. Until then the tab shows the
state, and for `failed` the error and the end of the log.

**Keys.**

| key | does |
|---|---|
| `Ctrl+1`, `Ctrl+2`, `Ctrl+Tab`, `Ctrl+Shift+Tab` | switch tabs |
| `F5` | reload the front tab |
| `Ctrl+Shift+R` | restart the host |
| `F12` | devtools for the front tab |
| `Ctrl+Shift+L` | open the host log |
| `Ctrl+,` | open Settings |
| `Esc` | close Settings |

**Lifecycle.**

- Launch takes the single-instance lock. A second launch brings the open window to the front
  and exits.
- It spawns the host and sends `start` (§5).
- On close it sends `stop`, waits up to 5 s, then kills the host's process tree.
- When the host exits with 75, the shell spawns it again at once.
- When the host exits any other way, a banner over the tabs shows the end of the log and a
  **Start again** button. There is no automatic retry.
- On `port-taken`, the banner names the port and says to change it in Settings → General.
- On `standalone-running`, that tab shows a dismissible warning naming the address it was found
  at.

**Files.** All under `%APPDATA%\viewer-shell\` (Electron's `userData`):

| file | holds |
|---|---|
| `settings.json` | theme, open at sign-in, reopen pages, host port, per app: shown, folder |
| `state.json` | window bounds, the front tab, each tab's last URL |
| `logs\host.log`, `logs\host.prev.log` | this run's host output and the previous run's |

`viewer-shell/viewers.json`, committed, gives the defaults: each viewer's `id`, `title` and
`dir` (relative to `viewer-shell/`). `settings.json` overrides `shown` and `dir` per id. Both are
checked when they load. A missing or malformed entry is an error that names the file and the
entry, shown in the window instead of a tab. An id in `settings.json` that `viewers.json` lacks is
dropped, with a log line.

**Reopening pages.** When "Reopen the pages I had open" is on, the shell records each view's
URL on `did-navigate` and `did-navigate-in-page` (the viewers keep `?session=` and `?effort=`
there with `history.replaceState`). On launch it restores a saved URL only if its origin is that
tab's own. Anything else falls back to the tab's root.

**Launching it.** `viewer-shell/start.bat` runs `npm install` if `node_modules` is missing,
builds, then starts `node_modules\electron\dist\electron.exe .` detached, with no console left
behind. `npm run shortcut` creates Start-menu and desktop shortcuts to the same command, which the
user can pin to the taskbar.

**Icon.** `viewer-shell/assets/icon.png` (1024 px, transparent) and `icon.ico` (16, 24, 32, 48,
256 px), made from the chosen design: [2026-12-08-viewer-shell-icon.png](2026-12-08-viewer-shell-icon.png),
a grey root node over two lamps in the viewers' amber and green, on a dark tile. It is used as
drawn; the `.ico` sizes are scaled down from it. The window, taskbar and both shortcuts use it.

## 7. Settings dialog

The look is in the mockup. It is a modal over the window: the section list on the left, the
chosen section on the right, one footer for the whole dialog.

**Section list.** General, then one entry per viewer from `viewers.json`, in order. A viewer's
entry shows its lamp in that viewer's own colour (agent tree amber, agentics green, red when
failed) and its state with version. A ring marks a section with unsaved changes. The viewers'
own typefaces live inside their bundles, so the shell tells them apart by colour only.

**General** (owned by the shell):

| setting | effect |
|---|---|
| Theme: Windows / Light / Dark | `nativeTheme.themeSource`. Both viewers follow it through `prefers-color-scheme`. Agentics' own theme switch still wins inside its tab. |
| Open when I sign in to Windows | `app.setLoginItemSettings`, pointing at `electron.exe` with the app folder as its argument |
| Reopen the pages I had open | §6 |
| Server port (default 5180) | saving a new one restarts the host |
| Running for …, Restart server, Open log | the host's uptime; the same actions as `Ctrl+Shift+R`, `Ctrl+Shift+L` |
| Viewer shell version, Node version | at the foot of the section list |

**Each viewer** (owned by the shell, then by the viewer):

- Shell-owned, at the top: **Show this tab**, and **Folder** with Change… (a folder picker).
  A changed folder or a shown tab takes effect by restarting the host.
- Viewer-owned, below: the fields from `settings.fields()` (§4), under one heading per `group`
  in the order the groups first appear, each in its kind's control:
  a number with its unit; a folder with Change…; a folder list with Remove on each row and Add
  folder… when `canAdd`; a folder that may be empty, drawn as two radio choices with the empty
  label first.
- If the app isn't ready, its viewer-owned part says why and offers Restart server.

**Save and Cancel.** Save sends `settings-save` for each changed viewer section and writes
`settings.json` for General and the shell-owned rows. Problems come back per field and show in
red under it, and the dialog stays open. When everything saves, the dialog closes. Saving a
viewer section restarts only that app and reloads only its tab (§5). Cancel or `Esc` drops all
changes. The footer says what saving will do ("Saving a viewer's settings reloads its tab") or
how many sections have unsaved changes.

## 8. Testing

Each test names the mistake it catches.

- **Each viewer:** the existing tests keep passing through the split, since they build the app
  through `createApp` today and move to `startApp` + their own server. One new test per viewer
  calls `startApp()`, serves `app.handle` on a server the test creates on an ephemeral port, and
  reads `/api/health` through it. It catches an app start that still depends on owning its
  port. One test per viewer for `settings.save`: a bad value comes back as a problem on its key
  and leaves the file untouched, and a good one is read back by `fields()`.
- **Host:**
  - Unit tests check the router, which is a pure function from Host header and app states to
    an answer.
  - Unit tests check the `App` boundary check: a missing member or the wrong `contract` names
    what's wrong.
  - One integration test runs the real host on an ephemeral port with three tiny fake app
    folders. One is good, one throws in `startApp`, and one handler throws. It checks requests
    reach the right app by Host header, the failing app reports `failed` without touching the
    others, the throwing handler gets a 500 while the host stays up, and a settings save
    restarts only that app.
  - The fakes are ten-line modules, not mocks.
- **Shell:** unit tests cover the pure parts: the config merge of `viewers.json` and
  `settings.json` (bad entries fail loudly, unknown ids are dropped; the shell reads both files,
  so the merge lives there), which saved URL may be restored, and the tab state reducer (host
  and app messages in, tab states out). The Electron window,
  the dialog's look and the keys are checked by hand against this spec and the mockup.
- `npm test` in `viewer-shell` runs `tsc --noEmit` before vitest, as the viewers do.

## 9. Not in this effort

- Restarting one viewer's *code* without the other. In one process, picking up a code change
  restarts both. Saving settings restarts one app, but from the module already loaded.
- An installer or a packaged `.exe`. The app runs from its folder through the shortcut.
- macOS and Linux.
- Any third viewer. `viewers.json` and the app start contract would take one, but nothing in
  this effort is built for it.

## 10. Rejected alternatives

| alternative | why not |
|---|---|
| A hub server started at logon, opened as a bookmark | The user chose a desktop window (D1). |
| A browser window in app mode (`msedge --app=`) | It leaves a hub process running, and closing the window stops nothing. |
| Iframes in one page | The shell couldn't see titles or URLs across origins, and there'd be one devtools for everything. |
| One server per viewer, started or adopted by the shell | Two Node servers for one window (D4). It also kept each port in two places. |
| Handing `startApp` the `http.Server` to attach to | Every listener gets every request, so two apps would both answer. |
| Path prefixes (`/tree/…`) on one origin | Both viewers would need relative URLs, and would share one localStorage. |
| Running the host inside Electron's main process | The viewers need Node 26 with `.ts` and a worker thread, which Electron's Node doesn't promise. A restart would also close the window. |
| The shell editing each viewer's settings file itself | It would need two copies of each viewer's file format and validation, and would race agentics' own writes to its state file. |
