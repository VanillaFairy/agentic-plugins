# Task T09: The shell's host process and its files

rigor: tdd
size: ~20 turns (5 edit sites, 4 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | high | stop-then-kill and exactly-once exit across real processes |
| review | opus | medium | |
| fix | sonnet | high | |
| re-review | opus | low | |

## References
- Read: `../shared/interfaces.md` § Shell file and process helpers and § Messages between shell and host
- Read: `../shared/architecture.md` § How the host runs and § Module boundaries
- Read: `../knowledge/crlf-edits.md`
- Note: spec §6 Lifecycle and Files in `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`.

## Dependencies
- Depends on: T06 (the project, `common/messages.ts`)
- Depended on by: T10, T11

## Scope
**Files:**
- Create: `viewer-shell/shell/host-process.ts`, `viewer-shell/shell/store.ts`
- Create: `viewer-shell/test/host-process.test.ts`, `viewer-shell/test/store.test.ts`
- Create: `viewer-shell/test/fake-host.ts` (a script the tests spawn; not a test file)

**BOUNDARY: you MUST NOT create or modify files outside this list.**

## What it is for
The Electron shell spawns the host, keeps its output in a log, and must never leave it running:
on close it asks the host to stop, waits up to 5 s, then kills the host's whole process tree. These
two Node-only modules hold that and the shell's small file chores, so vitest can test them
without Electron.

## Positive Constraints (DO)
- **`shell/host-process.ts`**, `HostProcess` as in `interfaces.md`:
  - `start(message)`: running already → `throw new Error('The host is already running')`. Else
    `spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true })`,
    pipe stdout and stderr into `createWriteStream(logFile, { flags: 'a' })`, pass every IPC
    message to `onMessage`, then `child.send(message)`.
  - `onExit(code, stopped)` is called exactly once per `start`: on the child's `exit`, or on a
    spawn `error` (a missing command) with `code: null`, whichever comes first. A spawn error is
    also written to the log. `stopped` is true when `stop()` was called for this run.
  - `send(message)`: only when running and connected; otherwise dropped silently.
  - `stop()`: not running → resolves at once. Else marks the run stopped, sends `{ type: 'stop' }`,
    and resolves when the child has exited. If it hasn't within `stopTimeoutMs` (default 5000),
    kill the process tree: `taskkill /pid <pid> /T /F` (`execFile`, `windowsHide: true`) on Windows,
    `child.kill('SIGKILL')` elsewhere, then wait for `exit`. Calling `stop()` twice returns the
    same promise.
- **`shell/store.ts`**:
  - `readText(file)`: the file's text, or `undefined` when it doesn't exist (other errors throw).
  - `writeJsonAtomic(file, value)`: `mkdirSync(dirname, { recursive: true })`, write
    `JSON.stringify(value, null, 2)` to `<file>.tmp`, `renameSync` over `file`.
  - `rotateLog(dir)`: `mkdirSync(dir, { recursive: true })`; when `host.log` exists, rename it
    over `host.prev.log`; return the `host.log` path (not created).
  - `tailLines(file, n)`: the last `n` lines joined with `\n` (without a trailing empty line), `''`
    when the file doesn't exist.
- **`test/fake-host.ts`**, run as `node test/fake-host.ts <mode>`; plain, erasable TypeScript:
  - every mode prints `out line` to stdout and `err line` to stderr at start;
  - `obedient`: answers `start` with `{ type: 'listening', port: <its port> }`; exits 0 on `stop`;
  - `stubborn`: ignores `stop`; spawns a grandchild `node -e "setInterval(() => {}, 1000)"`,
    prints `grandchild <pid>` to stdout, and stays alive;
  - `crash`: exits with code 3 right after start.

## Negative Constraints (DO NOT)
- Do NOT import `electron` in either module.
- Do NOT call `onExit` from `stop()` itself: it comes only from the child's `exit` or a spawn `error`.

## Failure Modes
- Interrupted mid-write, then run again: `writeJsonAtomic` writes `<file>.tmp` and renames, so the
  target is the old or the new file; a leftover `.tmp` is overwritten → acceptance line
  'writes JSON through a temp file into folders it creates'.
- An input deleted, renamed or removed: a missing file to read → 'reads a file, or nothing when it
  is missing'; a missing log folder or log → 'keeps the previous run’s log' and 'reads the end of
  the log'.
- A value changed: `writeJsonAtomic` over an existing file replaces it whole with the new value →
  'replaces a file that is already there'.
- Every path into a guarded state: n/a: these helpers guard nothing; the host process's states
  (running, stopping, exited) are the exactly-once lines in host-process.test.ts.
- Run from a linked worktree and from the main checkout: n/a: every path is given by the caller.
- Each target that already exists: `host.prev.log` absent or present → 'keeps the previous run’s
  log'; `settings.json` absent → 'writes JSON through a temp file…', present → 'replaces a file
  that is already there'; malformed is the reader's concern (`mergeConfig`, T08), not the writer's.

## Implementation Steps

### Step 1: Write the failing tests
`test/host-process.test.ts` and `test/store.test.ts`: one test per acceptance line below, named as
given. Spawn `process.execPath` with `[join(import.meta.dirname, 'fake-host.ts'), mode]`. Logs and
files go in a temp folder removed in `afterEach`; any still-running fake is killed there.
Check a process is gone with `try { process.kill(pid, 0); return false } catch { return true }`,
polled for up to 5 s.

### Step 2: Run them to see them fail
Run: `cd viewer-shell && npx vitest run test/host-process.test.ts test/store.test.ts`
Expected: FAIL, the modules don't exist.

### Step 3: Write `store.ts`, `host-process.ts` and `fake-host.ts`

### Step 4: Run them to see them pass
Run the same command, then `npm test`. Expected: PASS, `tsc --noEmit` clean.

### Step 5: Commit
```bash
git add viewer-shell/shell/host-process.ts viewer-shell/shell/store.ts viewer-shell/test/host-process.test.ts viewer-shell/test/store.test.ts viewer-shell/test/fake-host.ts
git commit -m "feat(viewer-shell): spawn, log and stop the host; the shell's file helpers"
```

## Acceptance Criteria
`test/host-process.test.ts`:
- [ ] `start` spawns the host, sends `start`, and passes its answer to `onMessage` → test 'sends start once spawned and passes the host’s messages on'
- [ ] stdout and stderr both land in the log file → test 'writes the host’s output to the log'
- [ ] `stop` on an obedient host resolves after it exits 0, and `onExit(0, true)` fires once → test 'stop asks the host to stop and waits for it'
- [ ] `stop` on a stubborn host with `stopTimeoutMs: 300` resolves, the host is gone, and `onExit` fires once with `stopped: true` → test 'stop kills a host that does not stop in time'
- [ ] after that kill, the stubborn host's grandchild is gone too → test 'stop kills the host’s own children too'
- [ ] a crash reports `onExit(3, false)` exactly once → test 'an exit nobody asked for is reported once'
- [ ] a command that can't start reports `onExit(null, false)` exactly once and writes the error to the log → test 'a host that cannot start is reported once'
- [ ] `send` before `start` and after exit doesn't throw → test 'send is dropped when the host is not running'
- [ ] `start` while running throws → test 'starting twice is refused'
- [ ] two `stop()` calls return the same promise and kill once → test 'stopping twice stops once'
- [ ] `running` is false before `start`, true after it, false once the host exited → test 'running follows the host process'
- [ ] with no `stopTimeoutMs`, a stubborn host is killed after about 5 s (between 4.5 and 8 s) → test 'stop waits five seconds by default' (timeout 15 s)

`test/store.test.ts`:
- [ ] `readText` returns the text, or `undefined` for a missing file → test 'reads a file, or nothing when it is missing'
- [ ] `writeJsonAtomic` creates missing folders and the file reads back as the value, a leftover `.tmp` notwithstanding → test 'writes JSON through a temp file into folders it creates'
- [ ] `writeJsonAtomic` over an existing file replaces it with the new value → test 'replaces a file that is already there'
- [ ] `rotateLog` moves `host.log` over `host.prev.log` and returns the `host.log` path; with no `host.log` it leaves `host.prev.log` alone → test 'keeps the previous run’s log'
- [ ] `tailLines` returns the last n lines, all lines when there are fewer, `''` for a missing file → test 'reads the end of the log'
- [ ] No files outside Scope were modified
