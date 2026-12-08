# Viewer shell Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement
> this plan. It has a `pair` (T07a → T07b), so it can't run inline with executing-plans.

**Goal:** One desktop window that shows agent-tree-viewer and agentics-viewer as tabs and runs the
one server they need, while each viewer still starts on its own with its `start.bat`.

**Architecture:** Each viewer gains an app start (`server/app-start.ts`, `startApp()`) that does
everything its standalone start does except own a port, handing back a request handler, its
settings and a close; its standalone server start wraps that. A new `viewer-shell/` project holds
a host (one Node 26 process that loads both app starts and serves them on `<id>.localhost:5180`)
and an Electron shell (a `BaseWindow` with a chrome view, one sandboxed view per viewer, and a
Settings dialog overlay) that spawns, watches and stops the host.

**Tech Stack:** Node 26 (`.ts` run directly), TypeScript 7.0.2, vitest; Electron 45.6.1, esbuild
0.28.2, Preact 11.3.0. Windows only.

**Spec:** `docs/superpowers/specs/2026-12-08-viewer-shell-design.md` (approved 2026-12-08), with
its Settings mockup `docs/superpowers/specs/2026-12-08-viewer-shell-settings-mockup.html` and the
chosen icon `docs/superpowers/specs/2026-12-08-viewer-shell-icon.png`.

**Planned by:** claude-opus-5-5

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| final-review | opus | medium | |

## Global Constraints

- Node 26 or later runs the viewers and the host (`engines.node: ">=26"`); erasable TypeScript
  only in anything Node runs directly.
- Versions pinned exactly, no `^` or `~`: electron 45.6.1, esbuild 0.28.2, typescript 7.0.2,
  vitest 5.1.2, preact 11.3.0, @types/node 26.6.11 in `viewer-shell`.
- The viewers and the shell share no code (spec D2); the host reaches a viewer only through
  `<dir>/server/app-start.ts`.
- Host port default 5180; the viewers' own ports stay 5183 and 5192.
- Agent tree goes to 3.4.0 (T02), agentics to 6.7.0 (T05): MINOR, the standalone launch, port and
  URLs keep working.
- Every user-facing sentence: plain, sentence case, says what happened and what to do.

## Review Focus

What no task's tests exercise and is most likely to bite, most likely first. Each is a step of the
final hand check below.

1. Saving a viewer's settings while its tab holds live streams: the old app's `close()` must end
   them so the tab reloads onto the new app, not hang on a dead stream.
2. Changing Show this tab, a viewer's Folder or the Port: the views are rebuilt and the host
   restarts, leaving no second `node` host behind.
3. The window closed any way but the close button (Windows sign-out, `taskkill` without `/F`):
   the host still stops.
4. `node` missing from `PATH`, or older than 26: the banner says so in words a user can act on,
   instead of a bare exit code.
5. The port already taken by something else at launch: the banner names the port, and changing
   it in Settings brings both tabs up.

---

## Dependency Graph

| Task | Role | Depends On | Files Created/Modified |
|------|------|-----------|------------------------|
| T01 | — | — | `agent-tree-viewer/server/settings.ts`, `test/settings.test.ts` |
| T02 | — | T01 | `agent-tree-viewer/server/{app,app-start,main}.ts`, `test/{serve.ts,app.test.ts,app-start.test.ts}`, `package.json`, `CLAUDE.md` |
| T03 | — | — | `agentics-viewer/server/settings.ts`, `test/settings.test.ts` |
| T04 | — | — | `agentics-viewer/server/{app,serve}.ts`, `test/{serve.ts,app.test.ts,wiring.test.ts,start.test.ts}` |
| T05 | — | T03, T04 | `agentics-viewer/server/{agentics,app,app-start,serve}.ts`, `test/app-start.test.ts`, `package.json`, `CLAUDE.md`, agentics' spec §6.2 |
| T06 | — | — | `viewer-shell/{package.json,package-lock.json,.gitignore,tsconfig.json,vitest.config.ts}`, `common/{contract,messages}.ts`, `host/{router,boundary}.ts`, `test/{router,boundary}.test.ts` |
| T07a | red | T06 | `viewer-shell/test/host.test.ts`, `test/fixtures/**` (authored here) |
| T07b | green | T07a | `viewer-shell/host/{main,apps,server}.ts` (`test/host.test.ts` and fixtures READ-ONLY) |
| T08 | — | T06 | `viewer-shell/viewers.json`, `shell/{config,restore,tabs}.ts`, `test/{config,restore,tabs}.test.ts` |
| T09 | — | T06 | `viewer-shell/shell/{host-process,store}.ts`, `test/{host-process,store}.test.ts`, `test/fake-host.ts` |
| T10 | — | T07b, T08, T09, T02, T05 | `viewer-shell/shell/{main,preload}.ts`, `common/ui-api.ts`, `ui/chrome.{html,tsx,css}`, `scripts/build.mjs` |
| T11 | — | T10 | `viewer-shell/ui/dialog.{html,tsx,css}`, `scripts/build.mjs` |
| T12 | — | T06 | `viewer-shell/assets/icon.{png,ico}`, `scripts/{make-ico,shortcut}.cjs`, `start.bat`, `README.md`, repo `README.md` |

```dot
digraph deps {
    T01 -> T02;
    T03 -> T05; T04 -> T05;
    T06 -> T07a -> T07b;
    T06 -> T08; T06 -> T09; T06 -> T12;
    T07b -> T10; T08 -> T10; T09 -> T10; T02 -> T10; T05 -> T10;
    T10 -> T11;
}
```

**Wave Schedule:**
- Wave 1: T01, T03, T04, T06 — controller: sonnet/medium — four independent starts in three folders
- Between waves 1 and 2, the orchestrator runs `npm ci` in the main checkout's `viewer-shell/`, so wave 2's worktrees can junction its `node_modules`.
- Wave 2: T02, T05, T07a → T07b, T08, T09, T12 — controller: sonnet/high — six lines of work, a red/green chain among them, process tests that may need a fix round
- Wave 3: T10 — controller: sonnet/medium — one task, hand-checked against the real viewers
- Wave 4: T11 — controller: sonnet/medium — one task

## Task Index

| ID | Name | File | Description |
|----|------|------|-------------|
| T01 | Agent tree settings | tasks/T01-tree-settings.md | The viewer's three settings as fields, and a save that validates and writes its config |
| T02 | Agent tree app start | tasks/T02-tree-app-start.md | `startApp()` hands back handler, settings, close; `main.ts` becomes the server start; 3.4.0 |
| T03 | Agentics settings rules | tasks/T03-agentics-settings-rules.md | The five settings as fields, and the pure rules for applying changes to the state |
| T04 | Agentics handler | tasks/T04-agentics-handler.md | `createApp` hands back a handler; `serve.ts` owns the port and the host check |
| T05 | Agentics app start | tasks/T05-agentics-app-start.md | `startApp()` with settings saved through the running app's state; 6.7.0 |
| T06 | Shell project, host pure parts | tasks/T06-shell-scaffold-host-pure.md | `viewer-shell/` project, shared types, the router and the boundary check |
| T07a | Host tests (red) | tasks/T07a-host-tests.md | The real host against three fake app folders |
| T07b | Host (green) | tasks/T07b-host.md | Load, serve, report, save, restart, stop |
| T08 | Shell pure parts | tasks/T08-shell-pure.md | Config merge, page restore, tab states |
| T09 | Host process and files | tasks/T09-host-process-store.md | Spawn, log, stop-then-kill the host; the shell's file helpers |
| T10 | Shell window | tasks/T10-shell-window.md | The Electron window, tabs, keys, lifecycle and the settings handlers |
| T11 | Settings dialog | tasks/T11-settings-dialog.md | The dialog page, from the mockup |
| T12 | Launching it | tasks/T12-launch-icon.md | `start.bat`, the icon, shortcuts, READMEs |

## Final hand check

After the last wave and the final review, the orchestrator runs the shell with `start.bat` and
checks, with the user watching where it needs eyes:

1. Both tabs come up and show their viewers; the tab titles follow the pages; `Ctrl+1`/`Ctrl+2`,
   `Ctrl+Tab`, `F5`, `F12`, `Ctrl+Shift+L` do what spec §6 says.
2. The Settings dialog matches the mockup in light and dark; a bad value (staleMinutes 0) shows its
   problem in red and keeps the dialog open; a good one closes it and reloads only that tab, which
   comes back live (Review Focus 1).
3. Turning a tab off and on, and changing the port to 5181 and back, rebuild the tabs; `tasklist`
   shows one host `node` afterwards (Review Focus 2).
4. Closing the window stops the host; so does `taskkill /im electron.exe` without `/F` (Review Focus 3).
5. With a server already on 5180 the banner names the port (Review Focus 5); with `PATH` stripped of
   node, the banner says the server could not start (Review Focus 4).
6. With agentics' own `start.bat` running too, the agentics tab warns that it also runs on its own.

## Execution Handoff

Plan saved to `docs/superpowers/plans/2026-12-08-viewer-shell/plan.md`. It has a `pair`
(T07a → T07b), so it runs subagent-driven.
