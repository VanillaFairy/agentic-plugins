# Task T07a: The host's integration tests (red)

rigor: pair
role: red
size: ~28 turns (8 edit sites, 4 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| test-author | sonnet | high | process lifecycle and timing; the tests must not flake |
| review | opus | medium | |
| fix | sonnet | high | |
| re-review | opus | low | |

## References
- Read: `../shared/architecture.md` § How the host runs
- Read: `../shared/interfaces.md` § Messages between shell and host and § The host's copy of the contract
- Read: `../knowledge/crlf-edits.md`
- Note: the spec's §5 (The host) is the behaviour under test; read it in `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`.

## Dependencies
- Depends on: T06 (the project, `common/`)
- Depended on by: T07b

## Scope
**Files:**
- Create: `viewer-shell/test/host.test.ts`
- Create: `viewer-shell/test/fixtures/good/package.json`, `viewer-shell/test/fixtures/good/server/app-start.ts`
- Create: `viewer-shell/test/fixtures/broken/package.json`, `viewer-shell/test/fixtures/broken/server/app-start.ts`
- Create: `viewer-shell/test/fixtures/throwing/package.json`, `viewer-shell/test/fixtures/throwing/server/app-start.ts`

**BOUNDARY: you MUST NOT create or modify files outside this list. You write tests only: no
file under `viewer-shell/host/` (T07b implements the host against your tests).**

## What it is for
The host is the one Node process that loads each viewer's app start and serves them all on one
port, by host name. These tests run the real host (`node host/main.ts`, spawned with an IPC
channel exactly as the shell will) against three tiny fake app folders, and pin what spec §5 says
it does. They will fail until T07b writes the host.

## Positive Constraints (DO)
- **The fakes** are plain modules, about ten lines each, not mocks. Each `package.json` is
  `{ "name": "<fixture>", "version": "1.0.0", "private": true, "type": "module" }`.
  - `good`: a module-level `let starts = 0`; `startApp()` increments it and returns an app with
    `contract: 1`, `app: 'fake-good'`, `version: '1.0.0'`,
    `standaloneUrl: process.env.FAKE_STANDALONE_URL ?? 'http://127.0.0.1:9'`, a `handle` that
    answers 200 JSON `{ app: 'good', path: req.url, starts }`, `settings` with one number field
    `n` and a `save` that returns `[{ key: 'n', message: 'Enter a number' }]` for a non-number and
    `[]` otherwise, and a `close` that writes an empty file `closed` beside its `package.json`
    (`join(import.meta.dirname, '..', 'closed')`).
  - `broken`: `startApp()` throws `new Error('broken on purpose')`.
  - `throwing`: a complete app (`app: 'fake-throwing'`, `standaloneUrl: 'http://127.0.0.1:9'`)
    whose `handle` throws `new Error('thrown')` synchronously for `/throw` and returns
    `Promise.reject(new Error('rejected'))` for `/reject`, and answers 200 otherwise.
  - The fakes are under `test/`, which `tsc --noEmit` checks: type `handle`'s parameters with
    `import type http from 'node:http'` and use only erasable syntax (Node runs them directly).
- **The harness** in `host.test.ts`:
  - Copy `test/fixtures` into a temp folder per test (`cpSync(..., { recursive: true })`) and
    `mkdirSync(<copy>/<fixture>/node_modules)` for each, so the host skips `npm install`, except
    where a test says otherwise.
  - Spawn `spawn(process.execPath, [join(import.meta.dirname, '..', 'host', 'main.ts')], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, FAKE_STANDALONE_URL } })`.
    Keep stdout/stderr in a string to print when a test fails.
  - A `next(predicate, timeoutMs)` helper that resolves with the first IPC message (past or
    future) matching the predicate and rejects on timeout, naming what it waited for.
  - Requests go through `http.request` to `127.0.0.1:<port>` with an explicit `host` header
    (fetch can't set `Host`).
  - Every test sends `{ type: 'start', port: 0, apps }` with absolute `dir`s, waits for
    `listening`, and reads the real port from it. `afterEach` kills a host still running and
    removes the temp folder.
  - Give each test a timeout of 30 s (the install test 120 s).
- **Assert invariants, and escalate ambiguity.** Where the spec doesn't fix a page's exact text,
  assert what the spec does fix (status, the app's id, the failure's message), not a golden page.

## Negative Constraints (DO NOT)
- Do NOT write any file under `viewer-shell/host/`.
- Do NOT use mocks, `vi.mock` or fake timers: the host is a real child process.
- Do NOT pin HTML page text beyond what the acceptance lines name.

## Failure Modes
- Interrupted mid-write, then run again: n/a: the host writes no durable state.
- An input deleted, renamed or removed: an app folder without `node_modules` → acceptance line
  'installs an app that has no node_modules, then starts it'; a module that throws on start →
  'one app failing on start leaves the others serving'.
- A value changed: an app's `package.json` version → 'a version change closes every app and exits 75'.
- Every path into a guarded state (ready, failed, restarting): start → ready, start → failed,
  settings save → starting → ready → acceptance lines below.
- Run from a linked worktree and from the main checkout: n/a: the host gets absolute folders.
- Each target that already exists: the port already taken → 'a taken port is reported and the host exits'.

## Implementation Steps

### Step 1: Write the fakes and the harness
As in Positive Constraints.

### Step 2: Write the tests, one per acceptance line below

### Step 3: Run them to see them fail for the right reason
Run: `cd viewer-shell && npx vitest run test/host.test.ts`
Expected: every test FAILS because `host/main.ts` does not exist (the child exits at once; the
first `next('listening')` rejects naming it). No test may fail for a harness bug: if one does,
fix the harness. `npx tsc --noEmit` must be clean.

### Step 4: Commit
```bash
git add viewer-shell/test/host.test.ts viewer-shell/test/fixtures
git commit -m "test(viewer-shell): the host's behaviour against three fake app folders"
```

## Acceptance Criteria
Each line is one test in `test/host.test.ts`, named as given.
- [ ] 'reports listening with the real port before any app' → the first message is `{ type: 'listening', port }` with a port > 0
- [ ] 'reports each app starting, then ready or failed' → `good` and `throwing` reach `{ type: 'app', state: 'ready', version: '1.0.0' }`, `broken` reaches `{ state: 'failed' }` with `error` containing `broken on purpose`, and each app's `starting` comes before its `ready`/`failed`
- [ ] 'sends each request to the app its host name names' → `good.localhost:<port>/x` answers 200 with `{ app: 'good', path: '/x' }`; `throwing.localhost:<port>/ok` answers 200 from `throwing`
- [ ] 'one app failing on start leaves the others serving' → `broken.localhost:<port>/` answers 503 and its body contains `broken on purpose`, while `good` still answers 200
- [ ] 'a folder with no app start fails naming the file' → an extra app whose `dir` is an empty temp folder (with a `node_modules` folder and a `package.json`) reports `failed` with an `error` containing `app-start.ts`, and the other apps still reach `ready`
- [ ] 'a handler that throws gets a 500 and the host stays up' → `/throw` answers 500, then `good` answers 200
- [ ] 'a handler whose promise rejects gets a 500 and the host stays up' → `/reject` answers 500, then `good` answers 200
- [ ] 'refuses a page from another site' → a request to `good.localhost:<port>` with `Origin: http://evil.example` answers 403 and never reaches the app
- [ ] 'answers health with every app state' → `localhost:<port>/health` answers 200 JSON with `app: 'viewer-shell-host'`, a string `version`, and `apps` `{ good: 'ready', broken: 'failed', throwing: 'ready' }`
- [ ] 'an unknown host name gets a page listing the apps' → `nothing.localhost:<port>/` answers 404 and its body contains `http://good.localhost:<port>` and `http://throwing.localhost:<port>`
- [ ] 'hands the shell an app’s settings fields' → `settings-get good` answers `{ type: 'settings', id: 'good', fields }` with the `n` field
- [ ] 'says why it has no settings for an app that is not ready' → `settings-get broken` answers `fields: null` and an `error`
- [ ] 'a refused save returns the problems and restarts nothing' → `settings-save good { n: 'x' }` answers `saved` with one problem on `n`; no `app` message for `good` follows within 1 s and `good` still reports `starts: 1`
- [ ] 'a good save restarts only that app' → `settings-save good { n: 5 }` answers `saved` with `[]`, then `good` goes `starting` → `ready`, `good`'s next answer reports `starts: 2`, its `closed` marker exists, and no `app` message for `throwing` arrives in that time
- [ ] 'reports a viewer that also runs on its own' → with `FAKE_STANDALONE_URL` pointing at a test server that answers `/api/health` with `{ app: 'fake-good' }`, a `standalone-running` message for `good` with that URL arrives after `good` is ready; none arrives for `throwing`
- [ ] 'checks for a standalone copy again when asked' → after the first `standalone-running`, `check-standalone` brings another for `good`
- [ ] 'a version change closes every app and exits 75' → writing `version: '1.0.1'` into the `good` copy's `package.json` makes the host exit with code 75 within 10 s, and `good`'s `closed` marker exists
- [ ] 'stop closes every app and exits 0' → `{ type: 'stop' }` makes the host exit with code 0, and `good`'s `closed` marker exists
- [ ] 'losing the shell stops the host' → `child.disconnect()` makes the host exit within 10 s
- [ ] 'a taken port is reported and the host exits' → with a test server already on a port, `start` with that port answers `{ type: 'port-taken', port }` and the host exits with a non-zero code
- [ ] 'installs an app that has no node_modules, then starts it' → with `good`'s `node_modules` removed, `good` reports `installing`, then `starting`, then `ready`
- [ ] `npx tsc --noEmit` is clean and every test fails only because the host is missing
- [ ] No files outside Scope were modified
