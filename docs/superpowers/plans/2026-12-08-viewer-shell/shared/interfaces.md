# Shared interfaces

Every name a task uses from another task is here. A task's implementer sees only its own task
file and the sections it names, so the names, fields and types below are exact.

## App start contract

**Produced by:** T01 + T02 (agent tree), T03 + T05 (agentics). **Consumed by:** T06 (boundary
check), T07 (host).

Each viewer declares these types itself. `SettingField` and `SettingProblem` are declared in the
viewer's `server/settings.ts` (T01, T03) and re-exported by its `server/app-start.ts` (T02, T05),
which declares the rest. The viewers and the shell share no code (spec D2), so the host has its
own copy in `viewer-shell/common/contract.ts`.

```ts
// <viewer>/server/app-start.ts
import type http from 'node:http'

export const CONTRACT = 1

export interface StartOptions {
  home?: string    // folder that holds the viewer's settings folder; os.homedir() when left out
  build?: boolean  // rebuild dist/ when its sources are newer; true when left out
}

export type SettingField = { key: string; group: string; label: string; hint?: string } & (
  | { kind: 'number'; value: number; unit?: string; min?: number; max?: number }
  | { kind: 'folder'; value: string | null; emptyLabel?: string; emptyHint?: string }
  | { kind: 'folders'; value: string[]; canAdd: boolean }
)
export type SettingProblem = { key: string; message: string }

export interface App {
  contract: 1
  app: string            // the same name /api/health reports: 'agent-tree-viewer' | 'agentics-viewer'
  version: string        // package.json's version
  standaloneUrl: string  // `http://127.0.0.1:${port from the viewer's own settings}`
  handle(req: http.IncomingMessage, res: http.ServerResponse): void  // no Host check inside
  settings: {
    fields(): SettingField[]
    save(values: Record<string, unknown>): Promise<SettingProblem[]>  // [] means saved
  }
  close(): Promise<void>
}

export async function startApp(options?: StartOptions): Promise<App>
```

`save` semantics, both viewers:

- `values` holds only keys the caller wants changed. A key left out keeps its current value.
- Every key is checked before anything is written. If any key has a problem, nothing is written
  and every problem comes back. An unknown key is a problem: `{ key, message: 'Unknown setting' }`.
- `[]` means the file now holds the new values, and `fields()` returns them.

## Agent tree settings module

**Produced by:** T01. **Consumed by:** T02.

```ts
// agent-tree-viewer/server/settings.ts
import type { Config } from './config.ts'
export type SettingField = …   // exactly as § App start contract
export type SettingProblem = …  // exactly as § App start contract
export function settingFields(config: Config): SettingField[]
// Reads ~/.agent-tree-viewer/config.json under `home`, checks `values`, writes the file. [] means saved.
export function saveSettings(home: string, values: Record<string, unknown>): SettingProblem[]
```

## Agentics settings module

**Produced by:** T03 (`settings.ts`), T05 (`agentics.ts` additions). **Consumed by:** T05.

```ts
// agentics-viewer/server/settings.ts
import type { ViewerState } from './state.ts'
export type SettingField = …   // exactly as § App start contract
export type SettingProblem = …  // exactly as § App start contract
export type FolderChecks = { isFolder(path: string): boolean; isAgentics(path: string): boolean }
export function settingFields(state: ViewerState, installedPath: string | null): SettingField[]
// Pure: the state with `values` applied, or the unchanged state and every problem.
export function applySettings(state: ViewerState, values: Record<string, unknown>, checks: FolderChecks): { state: ViewerState; problems: SettingProblem[] }

// agentics-viewer/server/agentics.ts (T05)
export function installedAgenticsPath(installedPlugins: string): string | null  // today's private readInstallPath, renamed and exported
export function isAgenticsFolder(path: string): boolean                        // existsSync(join(path, 'lib', 'status.mjs')); locateAgentics uses it
```

## Host guard in each viewer

**Produced by:** T02 (agent tree `server/app.ts`), T04 (agentics `server/app.ts`). **Consumed
by:** each viewer's own server start and tests.

```ts
// <viewer>/server/app.ts (both viewers, same shape)
export type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void
// existing, unchanged: true when Host is 127.0.0.1:<port> or localhost:<port> and Origin is absent or one of those
export function hostAllowed(headers: http.IncomingHttpHeaders, port: number): boolean
// new: wraps a handler with hostAllowed, taking the port from the socket the request came in on
export function guarded(handle: Handler): Handler
```

`guarded` body, both viewers:

```ts
export function guarded(handle: Handler): Handler {
  return (req, res) => {
    if (!hostAllowed(req.headers, req.socket.localPort ?? 0)) {
      res.writeHead(403).end()
      return
    }
    handle(req, res)
  }
}
```

## Messages between shell and host

**Produced by:** T06 (`viewer-shell/common/messages.ts`). **Consumed by:** T07 (host), T08
(tab reducer), T09 (host process), T10, T11 (shell main).

```ts
// viewer-shell/common/messages.ts
import type { SettingField, SettingProblem } from './contract.ts'

export type AppStateName = 'installing' | 'starting' | 'ready' | 'failed'
export type AppSpec = { id: string; dir: string }   // dir is absolute

export type ShellToHost =
  | { type: 'start'; port: number; apps: AppSpec[] }
  | { type: 'settings-get'; id: string }
  | { type: 'settings-save'; id: string; values: Record<string, unknown> }
  | { type: 'check-standalone' }
  | { type: 'stop' }

export type HostToShell =
  | { type: 'listening'; port: number }
  | { type: 'port-taken'; port: number }
  | { type: 'app'; id: string; state: AppStateName; version?: string; error?: string }
  | { type: 'standalone-running'; id: string; url: string }
  | { type: 'settings'; id: string; fields: SettingField[] | null; error?: string }
  | { type: 'saved'; id: string; problems: SettingProblem[] }

export const RESTART_EXIT_CODE = 75
```

`settings` carries `fields: null` and an `error` when the app isn't ready. `saved` for an app
that isn't ready carries one problem `{ key: '', message: '<id> is not running' }`.

## The host's copy of the contract

**Produced by:** T06 (`viewer-shell/common/contract.ts`). **Consumed by:** T06 boundary check,
T07, T11 (dialog draws `SettingField`).

The same `SettingField`, `SettingProblem` and `App` types as § App start contract, copied
verbatim (no `startApp`, no `StartOptions`), plus:

```ts
export const CONTRACT = 1
export type AppModule = { startApp: (options?: object) => Promise<unknown> }
```

## Host pure parts

**Produced by:** T06. **Consumed by:** T07.

```ts
// viewer-shell/host/router.ts
export type RouteRequest = { host: string | undefined; origin: string | undefined; path: string }
export type Route =
  | { kind: 'app'; id: string }
  | { kind: 'not-ready'; id: string }
  | { kind: 'forbidden' }
  | { kind: 'health' }
  | { kind: 'not-found' }
// apps: id → ready?
export function route(req: RouteRequest, port: number, apps: ReadonlyMap<string, boolean>): Route

// viewer-shell/host/boundary.ts
export type Checked = { ok: true; app: App } | { ok: false; error: string }
export function checkModule(mod: unknown, file: string): { ok: true; startApp: AppModule['startApp'] } | { ok: false; error: string }
export function checkApp(value: unknown, file: string): Checked
```

## Shell pure parts

**Produced by:** T08. **Consumed by:** T10, T11.

```ts
// viewer-shell/shell/config.ts
export type Theme = 'system' | 'light' | 'dark'
export type General = { theme: Theme; openAtLogin: boolean; reopenPages: boolean; port: number }
export const DEFAULT_GENERAL: General = { theme: 'system', openAtLogin: false, reopenPages: true, port: 5180 }
export type ViewerOverride = { shown?: boolean; dir?: string }
export type ShellSettings = { general: General; viewers: Record<string, ViewerOverride> }
export type Viewer = { id: string; title: string; dir: string; shown: boolean }   // dir absolute
export type Merged = { general: General; viewers: Viewer[]; settings: ShellSettings; notes: string[] }
export function mergeConfig(viewersText: string, settingsText: string | undefined, shellDir: string): { ok: true; config: Merged } | { ok: false; error: string }

// viewer-shell/shell/restore.ts
export function viewerOrigin(id: string, port: number): string   // `http://${id}.localhost:${port}`
export function restorableUrl(saved: string | undefined, id: string, port: number): string

// viewer-shell/shell/tabs.ts
import type { AppStateName, HostToShell } from '../common/messages.ts'
export type HostStatus = 'starting' | 'up' | 'port-taken' | 'down'
// standalone: the address a second copy answers at, while the warning shows;
// dismissedStandalone: the address the user dismissed, so the same finding doesn't come back
export type Tab = { id: string; title: string; state: AppStateName; version?: string; error?: string; standalone?: string; dismissedStandalone?: string }
export type ShellView = { host: { status: HostStatus; port: number; exitCode?: number | null; startedAt?: number }; tabs: Tab[]; front: string }
export type ShellEvent =
  | HostToShell
  | { type: 'host-spawned'; at: number }
  | { type: 'host-exit'; code: number | null }
  | { type: 'title'; id: string; title: string }
  | { type: 'front'; id: string }
  | { type: 'dismiss-standalone'; id: string }
export type Dot = 'busy' | 'ready' | 'failed' | 'host-down'
export function initialView(viewers: ReadonlyArray<{ id: string; title: string }>, port: number, front: string | undefined): ShellView
export function reduce(view: ShellView, event: ShellEvent): ShellView
export function dotOf(view: ShellView, tab: Tab): Dot
```

## Shell file and process helpers

**Produced by:** T09. **Consumed by:** T10, T11.

```ts
// viewer-shell/shell/store.ts
export function readText(file: string): string | undefined          // undefined when the file is absent
export function writeJsonAtomic(file: string, value: unknown): void  // mkdir -p, write <file>.tmp, rename
export function rotateLog(dir: string): string                       // host.log → host.prev.log; returns the new host.log path
export function tailLines(file: string, n: number): string           // last n lines, '' when absent

// viewer-shell/shell/host-process.ts
export type HostProcessOptions = {
  command: string; args: string[]; cwd: string; logFile: string
  onMessage: (m: HostToShell) => void
  onExit: (code: number | null, stopped: boolean) => void   // exactly once per start; stopped = stop() asked for it
  stopTimeoutMs?: number   // 5000 when left out
}
export class HostProcess {
  constructor(options: HostProcessOptions)
  start(message: Extract<ShellToHost, { type: 'start' }>): void   // spawns, then sends `start`; throws when already running
  send(message: ShellToHost): void                                // dropped when not running
  stop(): Promise<void>     // sends `stop`, waits stopTimeoutMs for exit, then kills the process tree
  get running(): boolean
}
```

## Preload API

**Produced by:** T10 (`viewer-shell/shell/preload.ts`, `viewer-shell/common/ui-api.ts`).
**Consumed by:** T10 chrome page, T11 dialog page and the main-process handlers.

```ts
// viewer-shell/common/ui-api.ts
import type { SettingField, SettingProblem } from './contract.ts'
import type { General } from '../shell/config.ts'
import type { ShellView } from '../shell/tabs.ts'

export type ViewerSettings = {
  id: string; title: string; shown: boolean; dir: string
  state: 'installing' | 'starting' | 'ready' | 'failed' | 'host-down' | 'hidden'   // hidden: Show this tab is off, so the host doesn't run it
  version?: string; error?: string
  fields: SettingField[] | null
}
export type SettingsSnapshot = {
  general: General; viewers: ViewerSettings[]
  hostStartedAt: number | null; shellVersion: string; nodeVersion: string
}
export type SettingsChanges = {
  general?: Partial<General>
  viewers: Record<string, { shown?: boolean; dir?: string; values?: Record<string, unknown> }>
}
// ok: false: the ids in problems were not saved; every other section was. General and the
// shell-owned rows are written only when no viewer has problems, under the id 'general'.
export type SaveResult = { ok: true } | { ok: false; problems: Record<string, SettingProblem[]> }
export type ChromeState = { view: ShellView; logTail: string }   // logTail: the log's last 12 lines, for the host-down banner

export interface ShellApi {
  // chrome page
  onView(listener: (state: ChromeState) => void): void
  selectTab(id: string): void
  openSettings(): void
  startHostAgain(): void
  dismissStandalone(id: string): void
  // dialog page
  loadSettings(): Promise<SettingsSnapshot>
  pickFolder(current: string | null): Promise<string | null>
  saveSettings(changes: SettingsChanges): Promise<SaveResult>
  closeSettings(): void
  restartHost(): void
  openLog(): void
}
// exposed as window.shell by the preload
```

The Windows app id, set by `app.setAppUserModelId` in `shell/main.ts` and on both shortcuts by
`scripts/shortcut.cjs`, so a pinned shortcut and the window share one taskbar button:
`vanillafairy.viewer-shell`.

IPC channel names (preload ↔ main): `view` (main → chrome), `select-tab`, `open-settings`,
`start-host-again`, `dismiss-standalone`, `close-settings`, `restart-host`, `open-log` (send),
and `load-settings`, `pick-folder`, `save-settings` (invoke).
