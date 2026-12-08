# Task T05: Agentics' app start and its settings

rigor: tdd
size: ~38 turns (12 edit sites, 10 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | high | the save writes the state file the running app also writes |
| review | opus | medium | |
| fix | sonnet | high | |
| re-review | opus | low | |

## References
- Read: `../shared/interfaces.md` § App start contract and § Agentics settings module and § Host guard in each viewer
- Read: `../shared/architecture.md` § Design decisions made while planning
- Read: `../knowledge/crlf-edits.md`
- Note: the spec's §4 says what the app start is and why; read it in `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`.

## Dependencies
- Depends on: T03 (`server/settings.ts`), T04 (`createApp` returns `handle`, `guarded`, `test/serve.ts`)
- Depended on by: the final hand check (the host loads this file)

## Scope
**Files:**
- Modify: `agentics-viewer/server/agentics.ts`
- Modify: `agentics-viewer/server/app.ts`
- Create: `agentics-viewer/server/app-start.ts`
- Modify: `agentics-viewer/server/serve.ts`
- Create: `agentics-viewer/test/app-start.test.ts`
- Modify: `agentics-viewer/package.json` (version only)
- Modify: `agentics-viewer/CLAUDE.md`
- Modify: `docs/superpowers/specs/2026-09-27-agentics-viewer-design.md` (§6.2, one bullet)

**BOUNDARY: you MUST NOT modify any file outside this list.**

## What it is for
The viewer shell runs both viewers in one Node process on one port. Agentics gets an *app start*,
`startApp()`, that does everything `serve.ts` does today except own a port, and hands back its
handler, its settings and a close. `serve.ts` becomes the standalone server start: probe the port,
`startApp()`, listen, open, restart on a version bump. The user's `start.bat` keeps working.

Agentics keeps its state in memory and writes the whole file on every change, so a settings save
must go through that in-memory state (architecture.md § Design decisions). That's why
`settings` is built inside `createApp`.

## Positive Constraints (DO)
- **`server/agentics.ts`**: rename the private `readInstallPath` to an exported
  `installedAgenticsPath`, add `export function isAgenticsFolder(path: string): boolean`
  (`existsSync(join(path, 'lib', 'status.mjs'))`), and have `locateAgentics` use both. Its
  behaviour doesn't change.
- **`server/app.ts`**
  - `AppDeps` gains `installedAgentics?: () => string | null` (default `() => null`).
  - `createApp` returns `{ handle, close, settings }` where
    ```ts
    const folderChecks: FolderChecks = {
      isFolder: (p) => existsSync(p) && statSync(p).isDirectory(),
      isAgentics: isAgenticsFolder,
    }
    const settings = {
      fields: (): SettingField[] => settingFields(state, (deps.installedAgentics ?? (() => null))()),
      save: async (values: Record<string, unknown>): Promise<SettingProblem[]> => {
        const result = applySettings(state, values, folderChecks)
        if (result.problems.length === 0) saveState(result.state)
        return result.problems
      },
    }
    ```
    `state` and `saveState` are the ones `createApp` already has, so the app's later writes
    (`last`, `recent`, `alerted`) carry the saved values.
  - `close()` sets a `closed` flag first, and `saveState` does nothing once it is set. A
    `runPair` already in flight when the host restarts the app after a save can't be stopped, and
    without the flag its late `saveState` would write the old instance's state over the new one's.
- **`server/app-start.ts`** (new): `CONTRACT`, `StartOptions`, `App`, `startApp` exactly as in
  `interfaces.md` § App start contract; `export type { SettingField, SettingProblem } from './settings.ts'`.
  Move `VIEWER_ROOT`, `PACKAGE_JSON`, `newestMtimeUnder` and `runViteBuild` here from `serve.ts`.
  `startApp(options = {})`:
  1. `home = options.home ?? homedir()`; `stateFile = statePath(home)`; `{ state } = readState(stateFile)`
     (no printing: `createApp` already logs a read problem through `deps.log`).
  2. If `options.build !== false` and `needsBuild(...)` as `serve.ts` computes it today: run the
     build; a non-zero exit throws `new Error(output)`.
  3. `installedPlugins = join(home, '.claude', 'plugins', 'installed_plugins.json')`;
     `createApp({ stateFile, distDir: join(VIEWER_ROOT, 'dist'), clock: realClock, locate: () => locateAgentics({ override: state.agentics_path, installedPlugins }), installedAgentics: () => installedAgenticsPath(installedPlugins), toast: showToast, pickFolder, log: console.log })`.
  4. Return `{ contract: CONTRACT, app: 'agentics-viewer', version: PACKAGE_VERSION, standaloneUrl: \`http://127.0.0.1:${state.port}\`, handle: app.handle, settings: app.settings, close: app.close }`.
- **`server/serve.ts`** keeps the state read (for the port and its message), `fetchHealth`,
  `isPortFree`, `startDecision`, `openBrowser`, the version watch and SIGINT. In place of the build
  and `createApp`:
  ```ts
  let app: App
  try {
    app = await startApp()
  } catch (err) {
    console.error(String(err))
    process.exit(1)
  }
  const server = http.createServer(guarded(app.handle))
  ```
  Update its header comment (it wires the port, the probe, the version watch and SIGINT around
  `startApp`).
- `package.json` version `6.6.0` → `6.7.0` (MINOR).
- `CLAUDE.md`, Versioning, MAJOR line: add "the app start the viewer shell loads
  (`server/app-start.ts`: `startApp`, the `App` shape, `CONTRACT`)".
- Agentics' own spec §6.2, a new last bullet: "`server/app-start.ts`'s `startApp()` does all of
  the above except own a port, and hands back the request handler, the settings the viewer shell
  shows, and `close`. `serve.ts` is the standalone server start around it. The viewer shell
  (`docs/superpowers/specs/2026-12-08-viewer-shell-design.md`) calls `startApp()` directly."

## Negative Constraints (DO NOT)
- Do NOT write the state file anywhere but through `saveState` inside `createApp`.
- Do NOT change any route or stream behaviour.
- Do NOT print from `startApp` beyond what the build already prints.
- Do NOT change `settings.ts` (T03 owns its rules) or `start.bat`.

## Failure Modes
- Interrupted mid-write, then run again: `writeState` already writes `<file>.tmp` and renames;
  this task adds no new write path → n/a: no new writer, `saveState` is the existing one.
- An input deleted, renamed or removed: the state file absent at start → `readState` gives the
  defaults and a save writes a full file → acceptance line 'a save into a home with no state file writes the defaults plus the change'.
- A value changed: the saved value wins over the in-memory one, and the app's next write keeps it
  → acceptance line 'a good value saves, is read back, and keeps what the app owns'. The old
  instance, once closed, never writes again, so it can't put its older values back over the new
  instance's → 'after close, nothing writes the state file'.
- Every path into a guarded state: the rules are T03's; here, a bad value must not reach the file
  → acceptance line 'a bad value comes back as a problem and leaves the file untouched'.
- Run from a linked worktree and from the main checkout: n/a: reads only the given `home`.
- Each target that already exists: absent → as above; present with `last`/`alerted` → kept
  (acceptance line above); malformed → `readState` already falls back to defaults and reports it,
  and a save then writes a whole valid file; that is today's behaviour for every write the app
  makes → n/a: unchanged by this task.

## Implementation Steps

### Step 1: Write the failing tests

```ts
// agentics-viewer/test/app-start.test.ts
import { afterEach, describe, expect, test } from 'vitest'
import http from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONTRACT, startApp, type App } from '../server/app-start.ts'
import { DEFAULT_STATE, readState, statePath, writeState, type ViewerState } from '../server/state.ts'

const version = (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version
const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => { while (cleanups.length > 0) await cleanups.pop()!() })
const tempDir = (): string => { const d = mkdtempSync(join(tmpdir(), 'agx-start-')); cleanups.push(() => rmSync(d, { recursive: true, force: true })); return d }

async function started(seed?: ViewerState): Promise<{ app: App; home: string }> {
  const home = tempDir()
  if (seed !== undefined) writeState(statePath(home), seed)
  const app = await startApp({ home, build: false })
  cleanups.push(() => app.close())
  return { app, home }
}

describe('startApp', () => {
  test('answers its health through a server it does not own, under any host name', async () => {
    const { app } = await started()
    const server = http.createServer(app.handle)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
    const port = (server.address() as { port: number }).port
    const body = await new Promise<string>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { host: `agentics.localhost:${port}` } }, (res) => {
        let text = ''
        res.on('data', (c) => (text += c))
        res.on('end', () => resolve(text))
      }).on('error', reject)
    })
    expect(JSON.parse(body)).toMatchObject({ app: 'agentics-viewer', version })
  })

  test('describes itself by the contract', async () => {
    const { app } = await started()
    expect(app.contract).toBe(CONTRACT)
    expect(app.app).toBe('agentics-viewer')
    expect(app.version).toBe(version)
    expect(app.standaloneUrl).toBe(`http://127.0.0.1:${DEFAULT_STATE.port}`)
  })

  test('gives the standalone address from the state file', async () => {
    const { app } = await started({ ...DEFAULT_STATE, port: 6321 })
    expect(app.standaloneUrl).toBe('http://127.0.0.1:6321')
  })

  test('a good value saves, is read back, and keeps what the app owns', async () => {
    const root = tempDir()
    const seed: ViewerState = { ...DEFAULT_STATE, port: 6321, roots: [root], recent: ['C:\\a'], last: { project: 'C:\\a', effort: 'e' }, alerted: { 'c:/a': { e: 2 } } }
    const { app, home } = await started(seed)
    expect(await app.settings.save({ depth: 2 })).toEqual([])
    expect(app.settings.fields().find((f) => f.key === 'depth')).toMatchObject({ value: 2 })
    const onDisk = readState(statePath(home)).state
    expect(onDisk).toMatchObject({ depth: 2, port: 6321, roots: [root], recent: ['C:\\a'], last: seed.last, alerted: seed.alerted })
  })

  test('a save into a home with no state file writes the defaults plus the change', async () => {
    const { app, home } = await started()
    expect(await app.settings.save({ port: 6400 })).toEqual([])
    expect(readState(statePath(home)).state).toMatchObject({ ...DEFAULT_STATE, port: 6400 })
  })

  test('a bad value comes back as a problem and leaves the file untouched', async () => {
    const { app, home } = await started({ ...DEFAULT_STATE, port: 6321 })
    const before = readFileSync(statePath(home), 'utf8')
    const problems = await app.settings.save({ depth: 0 })
    expect(problems.map((p) => p.key)).toEqual(['depth'])
    expect(readFileSync(statePath(home), 'utf8')).toBe(before)
  })

  test('a picked folder must hold the agentics plugin', async () => {
    const { app } = await started()
    const plugin = tempDir()
    expect((await app.settings.save({ agentics_path: plugin })).map((p) => p.key)).toEqual(['agentics_path'])
    mkdirSync(join(plugin, 'lib'))
    writeFileSync(join(plugin, 'lib', 'status.mjs'), '')
    expect(await app.settings.save({ agentics_path: plugin })).toEqual([])
  })

  test('close ends an open stream', async () => {
    const { app } = await started()
    const server = http.createServer(app.handle)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
    const port = (server.address() as { port: number }).port
    const missing = join(tempDir(), 'no-such-project')
    const ended = await new Promise<boolean>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: `/api/stream?project=${encodeURIComponent(missing)}` }, (res) => {
        res.once('data', () => { void app.close() })   // the stream is open: now close the app
        res.on('end', () => resolve(true))
        setTimeout(() => resolve(false), 5000)
      }).on('error', reject)
    })
    expect(ended).toBe(true)
  })

  test('after close, nothing writes the state file', async () => {
    const { app, home } = await started({ ...DEFAULT_STATE, port: 6321 })
    const before = readFileSync(statePath(home), 'utf8')
    await app.close()
    await app.settings.save({ depth: 3 })
    expect(readFileSync(statePath(home), 'utf8')).toBe(before)
  })

  test('the empty plugin choice names the installed plugin', async () => {
    const home = tempDir()
    mkdirSync(join(home, '.claude', 'plugins'), { recursive: true })
    writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'agentics@vanillafairy': [{ installPath: 'C:\\cache\\agentics\\9.9.9' }] } }))
    const app = await startApp({ home, build: false })
    cleanups.push(() => app.close())
    expect(app.settings.fields().find((f) => f.key === 'agentics_path')).toMatchObject({ emptyHint: 'C:\\cache\\agentics\\9.9.9' })
  })
})
```

### Step 2: Run them to see them fail
Run: `cd agentics-viewer && npx vitest run test/app-start.test.ts`
Expected: FAIL, cannot find `../server/app-start.ts`.

### Step 3: Make the changes in Positive Constraints
`agentics.ts`, `app.ts`, `app-start.ts`, `serve.ts`, then the version, `CLAUDE.md` and the spec bullet.

### Step 4: Run them to see them pass, and check the standalone start by hand
Run: `cd agentics-viewer && npx vitest run test/app-start.test.ts`, then `npm test`.
Expected: PASS, the whole suite green (`agentics.test.ts`'s `locateAgentics` tests unchanged).

Then the standalone path, as in T04 (temp `USERPROFILE`/`HOME` with port 5197 if 5192 is busy):
expected `{"app":"agentics-viewer","version":"6.7.0"}` from `/api/health`. Paste it.

### Step 5: Commit
```bash
git add agentics-viewer/server/agentics.ts agentics-viewer/server/app.ts agentics-viewer/server/app-start.ts agentics-viewer/server/serve.ts agentics-viewer/test/app-start.test.ts agentics-viewer/package.json agentics-viewer/CLAUDE.md docs/superpowers/specs/2026-09-27-agentics-viewer-design.md
git commit -m "feat(agentics-viewer): an app start the viewer shell can host, with its settings; 6.7.0"
```

## Acceptance Criteria
- [ ] `app.handle` on a server the test owns answers `/api/health` with the viewer's name and version under `agentics.localhost:<port>` → test 'answers its health through a server it does not own, under any host name'
- [ ] `contract`, `app`, `version` and the default `standaloneUrl` match the contract → test 'describes itself by the contract'
- [ ] `standaloneUrl` follows the state file's port → test 'gives the standalone address from the state file'
- [ ] a good save returns `[]`, `fields()` reads it back, and the file keeps `port`, `roots`, `recent`, `last`, `alerted` → test 'a good value saves, is read back, and keeps what the app owns'
- [ ] with no state file, a save writes the defaults plus the change → test 'a save into a home with no state file writes the defaults plus the change'
- [ ] a bad save returns a problem on its key and leaves the file byte-identical → test 'a bad value comes back as a problem and leaves the file untouched'
- [ ] `agentics_path` accepts only a folder with `lib/status.mjs`, through the real file system → test 'a picked folder must hold the agentics plugin'
- [ ] `close()` ends an open `/api/stream` response and resolves (the shell relies on this when a settings save restarts the app) → test 'close ends an open stream'
- [ ] once closed, the app never writes the state file again → test 'after close, nothing writes the state file'
- [ ] the empty plugin choice's hint is the installed plugin's path from `installed_plugins.json` → test 'the empty plugin choice names the installed plugin'
- [ ] `locateAgentics` behaves as before (its existing tests pass)
- [ ] the standalone start answers health as 6.7.0 (pasted output)
- [ ] `package.json` is `6.7.0`; `CLAUDE.md` lists the app start as MAJOR-if-broken; agentics' spec §6.2 has the bullet
- [ ] No files outside Scope were modified
