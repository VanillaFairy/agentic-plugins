# Task T07b: The host (green)

rigor: pair
role: green
size: ~34 turns (6 edit sites, 13 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | xhigh | process lifecycle: install, import, restart, close and exit must each end exactly once |
| review | opus | medium | |
| fix | sonnet | xhigh | |
| re-review | opus | low | |

## References
- Read: `../shared/architecture.md` § Module boundaries and § How the host runs
- Read: `../shared/interfaces.md` § Messages between shell and host and § The host's copy of the contract and § Host pure parts
- Read: `../knowledge/crlf-edits.md`
- Note: the spec's §5 (The host) is the behaviour; read it in `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`.

## Dependencies
- Depends on: T07a (the locked tests), T06 (`router.ts`, `boundary.ts`, `common/`)
- Depended on by: T10 (the shell spawns it)

## Scope
**Files:**
- Create: `viewer-shell/host/main.ts`
- Create: `viewer-shell/host/apps.ts`
- Create: `viewer-shell/host/server.ts`
- Read only: `viewer-shell/host/router.ts`, `viewer-shell/host/boundary.ts`, `viewer-shell/common/*.ts`

**BOUNDARY: you MUST NOT modify any file outside this list.**
- Do NOT modify `viewer-shell/test/host.test.ts` or anything under `viewer-shell/test/fixtures/`:
  authored by T07a and locked. If a test is wrong, escalate; never edit it.

## What it is for
The host is the one Node process the shell spawns. It loads each viewer's app start, serves every
app on one port by host name, reports each app's state to the shell, saves settings through the
apps, and restarts on a version bump. T07a's tests say exactly what it must do.

## Positive Constraints (DO)
- **`host/apps.ts`**: one slot per app. A slot runs, in order: `npm install` when
  `<dir>/node_modules` is absent (state `installing`; `spawn('npm', ['install'], { cwd: dir, shell: true, windowsHide: true })`,
  a non-zero exit fails the slot with the output's last 20 lines); `import(pathToFileURL(join(dir, 'server', 'app-start.ts')).href)`;
  `checkModule`; state `starting`; `await startApp()`; `checkApp`; then `ready` with the app's
  version, or `failed` with the error's message at any step. Slots start independently: one
  failing never stops or delays reporting another. Report every state change to a callback the
  host's `main.ts` turns into an `app` message.
  - `restart(id)`: `close()` the app (a throwing close is logged, not fatal), state `starting`,
    call the same module's `startApp()` again, check it, `ready` or `failed`.
  - `closeAll()`: `close()` every ready app, each in its own try/catch, all awaited.
  - While a slot isn't `ready`, it has no app: the router sees it as not ready.
- **`host/server.ts`**: `http.createServer` bound to `127.0.0.1:<port>`. For each request call
  `route({ host: req.headers.host, origin: req.headers.origin, path: <pathname> }, port, readyMap)` and answer:
  - `app`: call `app.handle(req, res)` inside try/catch; if it returns a thenable, attach a
    rejection handler. A throw or rejection logs the error with the app's id and, if
    `!res.headersSent`, answers 500 `text/plain` naming the app; then `res.end()` if still open.
  - `not-ready`: 503, a short HTML page naming the app and its state, with the error (HTML-escaped)
    when it failed, and saying the page reloads when the app is ready.
  - `forbidden`: 403, empty.
  - `health`: 200 JSON `{ app: 'viewer-shell-host', version: <viewer-shell package.json version>, apps: { <id>: <state> } }`.
  - `not-found`: 404, an HTML page listing each app's id and `http://<id>.localhost:<port>/` as a link.
  The real port is the one the server reports after `listening` (the shell may ask for 0).
- **`host/main.ts`**: the IPC glue.
  - On `start`: bind first. `EADDRINUSE` → send `port-taken` with the asked port and exit 1. On
    `listening` → send `listening` with the real port, then start every slot. Watch each app's
    `package.json` with `fs.watchFile(file, { interval: 1000 })`; when its `version` differs from
    the one read at start (unreadable mid-write counts as unchanged), `closeAll()` then
    `process.exit(RESTART_EXIT_CODE)`.
  - When a slot becomes `ready`, and on every `check-standalone`: for each ready app, `GET
    <standaloneUrl>/api/health` with a 1 s timeout; if the JSON's `app` equals the app's `app`,
    send `standalone-running` with the id and `standaloneUrl`. A failed probe sends nothing.
  - `settings-get`: ready → `settings` with `fields()`; not ready → `fields: null` and an `error`
    saying the app's state (and its error when failed). A throwing `fields()` → `fields: null` and
    its message.
  - `settings-save`: not ready → `saved` with `[{ key: '', message: '<id> is not running' }]`.
    Ready → `await save(values)`; send `saved` with the problems; when they are `[]`, then
    `restart(id)`. A throwing `save` → `saved` with `[{ key: '', message: <its message> }]`, no restart.
  - `stop`, and the IPC channel's `disconnect`: `closeAll()`, then `process.exit(0)`. Run this at
    most once, whichever comes first (a second `stop` while closing does nothing).
  - Every error is logged with `console.error` and an id where there is one. stdout/stderr are
    the shell's log.
- Use only erasable TypeScript syntax and `.ts` import extensions: Node runs these files directly.

## Negative Constraints (DO NOT)
- Do NOT modify any test or fixture (read-only, see Scope).
- Do NOT import `electron` or anything from `shell/` or `ui/`.
- Do NOT retry a failed app on your own: the shell decides when to restart.
- Do NOT add dependencies.

## Implementation Steps

### Step 1: Read the locked tests
Read `viewer-shell/test/host.test.ts` and the fixtures end to end, then spec §5.

### Step 2: Implement `apps.ts`, `server.ts`, `main.ts`

### Step 3: Run the tests until they pass
Run: `cd viewer-shell && npx vitest run test/host.test.ts`, then `npm test`.
Expected: every test PASSES, `tsc --noEmit` clean. Run the host file three times in a row to
check for flakes: `for i in 1 2 3; do npx vitest run test/host.test.ts || break; done`.

### Step 4: Commit
```bash
git add viewer-shell/host/main.ts viewer-shell/host/apps.ts viewer-shell/host/server.ts
git commit -m "feat(viewer-shell): the host serves every viewer's app start on one port"
```

## Acceptance Criteria
- [ ] every test in `test/host.test.ts` passes, three runs in a row
- [ ] `npm test` in `viewer-shell` is green, `tsc --noEmit` clean
- [ ] `host/` imports nothing from `shell/`, `ui/` or `electron`
- [ ] no test or fixture file changed (`git diff --stat` on `test/` is empty)
- [ ] No files outside Scope were modified
