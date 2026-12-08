# Task T04: Agentics' app hands back a handler instead of listening

rigor: verify
size: ~26 turns (9 edit sites, 5 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | low | the task dictates each edit |
| review | opus | medium | |
| fix | sonnet | low | |
| re-review | opus | low | |

## References
- Read: `../shared/interfaces.md` § Host guard in each viewer
- Read: `../shared/architecture.md` § Design decisions made while planning
- Read: `../knowledge/crlf-edits.md`

## Dependencies
- Depends on: —
- Depended on by: T05

## Scope
**Files:**
- Modify: `agentics-viewer/server/app.ts`
- Modify: `agentics-viewer/server/serve.ts`
- Create: `agentics-viewer/test/serve.ts` (test helper)
- Modify: `agentics-viewer/test/app.test.ts` (the harness only, ~lines 155–221)
- Modify: `agentics-viewer/test/wiring.test.ts` (the harness only, ~lines 122–170)
- Modify: `agentics-viewer/test/start.test.ts` (the first `main.ts` test's setup only, ~lines 62–84)

**BOUNDARY: you MUST NOT modify any file outside this list.**

## What it is for
The viewer shell will serve agentics from its own server, on its own port, under the host name
`agentics.localhost`. So `createApp` must stop owning a port: it hands back a request handler, and
whoever owns the server (today's `serve.ts`, later the shell's host) listens and checks `Host`. No
behaviour a user sees changes: the standalone viewer serves and guards exactly as before. T05 then
adds the app start around this.

## Positive Constraints (DO)
- **`server/app.ts`**
  - `AppDeps` loses `port`.
  - Add `export type Handler` and `export function guarded(handle)` exactly as in
    `interfaces.md` § Host guard in each viewer. Keep `hostAllowed` as it is.
  - `createApp(deps)` returns `{ handle: Handler; close(): Promise<void> }`. `handle` is today's
    `http.createServer` callback without the `hostAllowed` check. Remove `boundPort`, the
    `listening` handler, `http.createServer` and `listen`.
  - `close()` does what it does today (heartbeat, streams, watchers, schedulers, `keys.clear()`)
    and returns `Promise.resolve()`.
- **`server/serve.ts`**: build the app without `port`, then
  ```ts
  const server = http.createServer(guarded(app.handle))
  server.listen(state.port, '127.0.0.1')
  await new Promise<void>((resolve) => server.on('listening', resolve))
  ```
  and in both the version watch and SIGINT: `server.close()` before `void app.close().then(...)`.
- **`test/serve.ts`** (helper, no tests of its own):
  ```ts
  import http from 'node:http'
  import type { Handler } from '../server/app.ts'

  export async function serve(handle: Handler): Promise<{ port: number; base: string; close: () => Promise<void> }> {
    const server = http.createServer(handle)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    return { port, base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) }
  }
  ```
- **The three test harnesses**: drop `port: 0` from the deps, then
  ```ts
  const app = createApp(deps)
  const served = await serve(guarded(app.handle))
  cleanups.push(() => served.close())
  cleanups.push(() => app.close())   // pushed last so it runs first: open streams end before the server closes
  ```
  and take `port` and `base` from `served`. Every test body stays as it is; the 'health and host
  checks' tests now exercise `guarded`.

## Negative Constraints (DO NOT)
- Do NOT change any route, response, stream or state behaviour inside `handle`.
- Do NOT change any test's body or assertions, only the three harness setups.
- Do NOT add `startApp` or settings here (T05).

## Implementation Steps

### Step 1: Make the edits above
`app.ts`, then `serve.ts`, then `test/serve.ts`, then the three harnesses.

### Step 2: Prove nothing a user sees changed
Run: `cd agentics-viewer && npm test`
Expected: PASS: the same number of tests as before the change (count them first with
`npx vitest run` on the base commit), the guard tests included.

Then the standalone path:
```bash
cd agentics-viewer && node server/main.ts &
sleep 8; curl -s http://127.0.0.1:5192/api/health; curl -s -o /dev/null -w "%{http_code}\n" -H "Host: agentics.localhost:5192" http://127.0.0.1:5192/api/health
kill %1
```
(If 5192 is busy because the user's own viewer runs, it says "already running": then set
`USERPROFILE` and `HOME` to a temp folder holding `.agentics-viewer/state.json` with `{"port": 5197}`
and use 5197.) Expected: `{"app":"agentics-viewer","version":"6.6.0"}`, then `403`. Paste both
lines into your report.

### Step 3: Commit
```bash
git add agentics-viewer/server/app.ts agentics-viewer/server/serve.ts agentics-viewer/test/serve.ts agentics-viewer/test/app.test.ts agentics-viewer/test/wiring.test.ts agentics-viewer/test/start.test.ts
git commit -m "refactor(agentics-viewer): the app hands back a handler; serve.ts owns the port and the host check"
```
(No version bump: nothing a user sees changed. T05 bumps for the feature.)

## Acceptance Criteria
- [ ] `createApp` neither creates a server nor listens; it returns `handle` and `close`
- [ ] `guarded` and `Handler` are exported from `server/app.ts` as in `interfaces.md`
- [ ] `serve.ts` serves `guarded(app.handle)` on the state's port and closes the server on SIGINT and on a version change
- [ ] `npm test` passes with the same test count as before, no test body changed
- [ ] the standalone start answers health and 403s `Host: agentics.localhost:<port>` (pasted output)
- [ ] No files outside Scope were modified
