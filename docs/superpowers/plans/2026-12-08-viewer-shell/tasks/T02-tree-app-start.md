# Task T02: Agent tree's app start

rigor: tdd
size: ~38 turns (13 edit sites, 9 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | medium | |
| review | opus | medium | |
| fix | sonnet | medium | |
| re-review | opus | low | |

## References
- Read: `../shared/interfaces.md` § App start contract and § Agent tree settings module and § Host guard in each viewer
- Read: `../shared/architecture.md` § Design decisions made while planning
- Read: `../knowledge/crlf-edits.md`
- Note: the spec's §4 says what the app start is and why; read it in `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`.

## Dependencies
- Depends on: T01 (`server/settings.ts`)
- Depended on by: the final hand check (the host loads this file)

## Scope
**Files:**
- Modify: `agent-tree-viewer/server/app.ts`
- Create: `agent-tree-viewer/server/app-start.ts`
- Modify: `agent-tree-viewer/server/main.ts`
- Create: `agent-tree-viewer/test/serve.ts` (test helper)
- Modify: `agent-tree-viewer/test/app.test.ts`
- Create: `agent-tree-viewer/test/app-start.test.ts`
- Modify: `agent-tree-viewer/package.json` (version only)
- Modify: `agent-tree-viewer/CLAUDE.md`

**BOUNDARY: you MUST NOT modify any file outside this list.**

## What it is for
The viewer shell runs both viewers in one Node process on one port. For that, the viewer is split
in two: an *app start* (`startApp()`) that does everything today's start does except own a port,
and hands back a request handler, its settings and a close; and the *server start*
(`server/main.ts`) that, standalone, probes the port, calls `startApp()` and listens. The user's
`start.bat` keeps working exactly as today.

## Positive Constraints (DO)
- **`server/app.ts`**
  - `AppDeps` loses `port`.
  - Add `export type Handler` and `export function guarded(handle)` exactly as in
    `interfaces.md` § Host guard in each viewer. Keep `hostAllowed` as it is.
  - `createApp(deps)` returns `{ handle: Handler; close: () => Promise<void> }`. `handle` is
    today's `http.createServer` callback without the `hostAllowed` check, and it parses the URL
    against `'http://internal'` instead of the port. No `http.createServer`, no `listen`.
  - `close` ends every stream as today (clear each timer, end each client, clear the map) and
    resolves; there is no server to close.
  - Update the file's header comment: it is the viewer's request handler now.
- **`server/app-start.ts`** (new): `CONTRACT`, `StartOptions`, `App`, `startApp` exactly as in
  `interfaces.md` § App start contract; `export type { SettingField, SettingProblem } from './settings.ts'`.
  Move `ROOT`, `newestUnder` and `buildIfStale` here from `main.ts`, unchanged. `startApp(options = {})`:
  1. `home = options.home ?? homedir()`; `{ config } = readConfig(home, [])` (no argv: `--port`
     belongs to the server start; don't print the config problem here, `main.ts` prints it).
  2. `if (options.build !== false) await buildIfStale()`.
  3. `appData = options.home === undefined ? (process.env.APPDATA ?? join(home, 'AppData', 'Roaming')) : join(home, 'AppData', 'Roaming')`,
     so a test's temp home never reads the real desktop records.
  4. Build the `Listing` as `main.ts` does today, from `home` and `appData` (`DAY_MS` and
     `MINUTE_MS` move here with it; `main.ts` keeps neither); then
     `createApp({ distDir: join(ROOT, 'dist'), listing, staleMs: config.staleMinutes * MINUTE_MS, now: Date.now })`.
  5. Return `{ contract: CONTRACT, app: APP_NAME, version: PACKAGE_VERSION, standaloneUrl: \`http://127.0.0.1:${config.port}\`, handle: app.handle, settings, close }` where
     `settings.fields = () => settingFields(readConfig(home, []).config)` (read fresh each call),
     `settings.save = async values => saveSettings(home, values)`, and
     `close = async () => { await app.close(); await listing.close() }`.
- **`server/main.ts`** keeps: reading the config with argv, printing its problem, the health probe,
  `portFree`, `openBrowser`, the messages. Then:
  ```ts
  let app: App
  try {
    app = await startApp()
  } catch (err) {
    console.error(String(err))
    process.exit(1)
  }
  const server = http.createServer(guarded(app.handle))
  server.listen(config.port, '127.0.0.1')
  await once(server, 'listening')
  console.log(`agent tree viewer ${app.version} at ${url}`)
  if (open) openBrowser(url)
  process.on('SIGINT', () => {
    server.close()
    void app.close().then(() => process.exit(0))
  })
  ```
  (`once` from `node:events`.) The `--port` override stays a server-start concern.
- **`test/serve.ts`** (helper, no tests of its own):
  ```ts
  import http from 'node:http'
  import { once } from 'node:events'
  import type { Handler } from '../server/app.ts'

  export async function serve(handle: Handler): Promise<{ port: number; base: string; close: () => Promise<void> }> {
    const server = http.createServer(handle)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    return { port, base: `http://127.0.0.1:${port}`, close: () => new Promise<void>(done => server.close(() => done())) }
  }
  ```
- **`test/app.test.ts`**: 'the page' builds `createApp` without `port`, serves
  `guarded(app.handle)` through `serve`, and fetches from `base`. Add a `describe('guarded')`
  with the tests in Step 1.
- `package.json` version `3.3.6` → `3.4.0` (MINOR: a new feature, the standalone launch, port and
  URLs keep working).
- `CLAUDE.md`, Versioning, MAJOR line: add "the app start the viewer shell loads
  (`server/app-start.ts`: `startApp`, the `App` shape, `CONTRACT`)" to what a breaking change
  of is MAJOR.

## Negative Constraints (DO NOT)
- Do NOT change any route, response or stream behaviour inside `handle`.
- Do NOT read `process.argv` in `app-start.ts`.
- Do NOT print anything from `startApp` except what `buildIfStale` already prints.
- Do NOT change `start.bat`, `config.ts` or `settings.ts`.

## Implementation Steps

### Step 1: Write the failing tests

Add to `test/app.test.ts` (and rewrite 'the page' as described above):

```ts
import http from 'node:http'
import { guarded } from '../server/app.ts'
import { serve } from './serve.ts'

const status = (port: number, host: string, origin?: string): Promise<number> =>
  new Promise((done, fail) => {
    const headers: Record<string, string> = { host }
    if (origin !== undefined) headers.origin = origin
    http.get({ host: '127.0.0.1', port, path: '/', headers }, res => { res.resume(); done(res.statusCode ?? 0) }).on('error', fail)
  })

describe('guarded', () => {
  const ok: http.RequestListener = (_req, res) => { res.writeHead(200).end() }

  it('lets a page served from this server through, by either local name', async () => {
    const s = await serve(guarded(ok))
    try {
      expect(await status(s.port, `127.0.0.1:${s.port}`)).toBe(200)
      expect(await status(s.port, `localhost:${s.port}`, `http://localhost:${s.port}`)).toBe(200)
    } finally { await s.close() }
  })

  it('refuses another host name and another site', async () => {
    const s = await serve(guarded(ok))
    try {
      expect(await status(s.port, 'evil.example:1')).toBe(403)
      expect(await status(s.port, `tree.localhost:${s.port}`)).toBe(403)
      expect(await status(s.port, `127.0.0.1:${s.port}`, 'http://evil.example')).toBe(403)
    } finally { await s.close() }
  })
})
```

Create `test/app-start.test.ts`:

```ts
import http from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { guarded } from '../server/app.ts'
import { CONTRACT, startApp, type App } from '../server/app-start.ts'
import { DEFAULT_CONFIG, configPath } from '../server/config.ts'
import { serve } from './serve.ts'

const version = (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version
const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => { while (cleanups.length > 0) await cleanups.pop()!() })

async function started(config?: object): Promise<{ app: App; home: string }> {
  const home = mkdtempSync(join(tmpdir(), 'tree-start-'))
  cleanups.push(() => rmSync(home, { recursive: true, force: true }))
  if (config !== undefined) {
    mkdirSync(dirname(configPath(home)), { recursive: true })
    writeFileSync(configPath(home), JSON.stringify(config))
  }
  const app = await startApp({ home, build: false })
  cleanups.push(() => app.close())
  return { app, home }
}

describe('startApp', () => {
  it('answers its health through a server it does not own, under any host name', async () => {
    const { app } = await started()
    const server = http.createServer(app.handle)   // no guard: the owner of the port decides
    server.listen(0, '127.0.0.1')
    await new Promise(done => server.once('listening', done))
    cleanups.push(() => new Promise<void>(done => server.close(() => done())))
    const port = (server.address() as { port: number }).port
    const body = await new Promise<string>((done, fail) => {
      http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { host: `tree.localhost:${port}` } }, res => {
        let text = ''
        res.on('data', c => (text += c))
        res.on('end', () => done(text))
      }).on('error', fail)
    })
    expect(JSON.parse(body)).toMatchObject({ app: 'agent-tree-viewer', version })
  })

  it('describes itself by the contract', async () => {
    const { app } = await started()
    expect(app.contract).toBe(CONTRACT)
    expect(app.app).toBe('agent-tree-viewer')
    expect(app.version).toBe(version)
    expect(app.standaloneUrl).toBe(`http://127.0.0.1:${DEFAULT_CONFIG.port}`)
  })

  it('gives the standalone address from the configured port', async () => {
    const { app } = await started({ port: 6123 })
    expect(app.standaloneUrl).toBe('http://127.0.0.1:6123')
  })

  it('a good value saves and is read back by fields', async () => {
    const { app, home } = await started({ port: 6123 })
    expect(await app.settings.save({ staleMinutes: 33 })).toEqual([])
    expect(app.settings.fields().find(f => f.key === 'staleMinutes')).toMatchObject({ value: 33 })
    expect(JSON.parse(readFileSync(configPath(home), 'utf8'))).toMatchObject({ port: 6123, staleMinutes: 33 })
  })

  it('a bad value comes back as a problem on its key and leaves the file untouched', async () => {
    const { app, home } = await started({ port: 6123 })
    const before = readFileSync(configPath(home), 'utf8')
    const problems = await app.settings.save({ port: 0 })
    expect(problems.map(p => p.key)).toEqual(['port'])
    expect(readFileSync(configPath(home), 'utf8')).toBe(before)
  })

  it('close ends an open session stream', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tree-close-'))
    cleanups.push(() => rmSync(home, { recursive: true, force: true }))
    const id = '11111111-2222-3333-4444-555555555555'
    const project = join(home, '.claude', 'projects', 'repo')
    mkdirSync(project, { recursive: true })
    writeFileSync(join(project, `${id}.jsonl`), `${JSON.stringify({ type: 'user', cwd: join(home, 'repo'), message: { content: 'say hello' } })}\n`)
    const app = await startApp({ home, build: false })
    const s = await serve(guarded(app.handle))
    cleanups.push(() => s.close())
    const ended = await new Promise<boolean>((resolve, reject) => {
      http.get(`${s.base}/api/sessions/${id}/stream`, res => {
        expect(res.statusCode).toBe(200)
        res.once('data', () => { void app.close() })   // the stream is live: now close the app
        res.on('end', () => resolve(true))
        setTimeout(() => resolve(false), 5000)
      }).on('error', reject)
    })
    expect(ended).toBe(true)
  })

  it('serves the page through the guarded handler', async () => {
    const { app } = await started()
    const s = await serve(guarded(app.handle))
    cleanups.push(() => s.close())
    expect((await fetch(`${s.base}/api/sessions`)).status).toBe(200)
  })
})
```

### Step 2: Run them to see them fail
Run: `cd agent-tree-viewer && npx vitest run test/app.test.ts test/app-start.test.ts`
Expected: FAIL: `guarded` is not exported; `../server/app-start.ts` does not exist.

### Step 3: Make the changes in Positive Constraints
`app.ts`, then `app-start.ts`, then `main.ts`, then the version and `CLAUDE.md`.

### Step 4: Run them to see them pass, and check the standalone start by hand
Run: `cd agent-tree-viewer && npx vitest run test/app.test.ts test/app-start.test.ts`, then `npm test`.
Expected: PASS, the whole suite green.

Then the standalone path, which no test covers (it would need a vite build):
```bash
cd agent-tree-viewer && node server/main.ts --port 5199 &
sleep 8; curl -s http://127.0.0.1:5199/api/health; curl -s -o /dev/null -w "%{http_code}\n" -H "Host: evil.example" http://127.0.0.1:5199/api/health
kill %1
```
Expected: `{"app":"agent-tree-viewer","version":"3.4.0"}`, then `403`. Paste both lines into your report.

### Step 5: Commit
```bash
git add agent-tree-viewer/server/app.ts agent-tree-viewer/server/app-start.ts agent-tree-viewer/server/main.ts agent-tree-viewer/test/serve.ts agent-tree-viewer/test/app.test.ts agent-tree-viewer/test/app-start.test.ts agent-tree-viewer/package.json agent-tree-viewer/CLAUDE.md
git commit -m "feat(agent-tree-viewer): split an app start the viewer shell can host; 3.4.0"
```

## Acceptance Criteria
- [ ] `guarded` lets `127.0.0.1:<port>` and `localhost:<port>` through, with and without a matching Origin → test 'lets a page served from this server through, by either local name'
- [ ] `guarded` answers 403 to another host, to `tree.localhost:<port>` and to a foreign Origin → test 'refuses another host name and another site'
- [ ] `app.handle` on a server the test owns answers `/api/health` with the viewer's name and version under a host name that isn't its own → test 'answers its health through a server it does not own, under any host name'
- [ ] `contract`, `app`, `version` and the default `standaloneUrl` match the contract → test 'describes itself by the contract'
- [ ] `standaloneUrl` follows the config file's port → test 'gives the standalone address from the configured port'
- [ ] `settings.save` with a good value returns `[]`, writes the file, and `settings.fields()` reads it back → test 'a good value saves and is read back by fields'
- [ ] `settings.save` with a bad value returns a problem on its key and leaves the file byte-identical → test 'a bad value comes back as a problem on its key and leaves the file untouched'
- [ ] `close()` ends a live session stream and resolves (the shell relies on this when a settings save restarts the app) → test 'close ends an open session stream'
- [ ] the guarded handler serves `/api/sessions` → test 'serves the page through the guarded handler'
- [ ] 'the page' test still passes through `serve`
- [ ] the standalone start answers health on `--port 5199` and 403s a foreign Host (pasted output)
- [ ] `package.json` is `3.4.0`; `CLAUDE.md` lists the app start as MAJOR-if-broken
- [ ] No files outside Scope were modified
