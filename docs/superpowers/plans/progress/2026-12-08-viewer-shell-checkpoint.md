Status: DONE
# 2026-12-08-viewer-shell checkpoint

Wave: final-fix
Integration head: 89a2543
Remaining: none

## Tasks
| Task | Wave | Branch | State | Review cycles | Merge commit |
| T01 | 1 | sdd/2026-12-08-viewer-shell/T01 | merged | 1 | 6edb8c8 |
| T03 | 1 | sdd/2026-12-08-viewer-shell/T03 | merged | 2 | fa68a08 |
| T04 | 1 | sdd/2026-12-08-viewer-shell/T04 | merged | 1 | 136cca6 |
| T06 | 1 | sdd/2026-12-08-viewer-shell/T06 | merged | 1 | 6fe6b4a |
| T02 | 2 | sdd/2026-12-08-viewer-shell/T02 | merged | 1 | b76e77f |
| T05 | 2 | sdd/2026-12-08-viewer-shell/T05 | merged | 1 | 78938de |
| T07a | 2 | sdd/2026-12-08-viewer-shell/T07a | merged | 1 | e6e4b80 |
| T07b | 2 | sdd/2026-12-08-viewer-shell/T07b | merged | 1 | 0f567b2 |
| T08 | 2 | sdd/2026-12-08-viewer-shell/T08 | merged | 1 | 64378d4 |
| T09 | 2 | sdd/2026-12-08-viewer-shell/T09 | merged | 2 | 00e558e |
| T12 | 2 | sdd/2026-12-08-viewer-shell/T12 | merged | 1 | 6fa7955 |
| T10 | 3 | sdd/2026-12-08-viewer-shell/T10 | merged | 1 | 7f5805a |
| T11 | 4 | sdd/2026-12-08-viewer-shell/T11 | merged | 2 | 8275dbd |
| final-fix | final | sdd/2026-12-08-viewer-shell/final-fix | merged | 1 | 89a2543 |

## Decisions and deviations
- W1 T06: common/contract.ts has a type-only `import type http from "node:http"` (App.handle uses http types per interfaces.md); conflicts literally with "no node:* in common/". Later tasks may assume it stays.

- W2 T07b: host `closeAll()` has no timeout and skips apps still inside `startApp()` on stop; T10 relies on T09's stop-then-kill fallback in the shell. `install()` uses `spawn('npm', [...], {shell:true})`, which makes Node 26 log a one-time DEP0190 warning into the host log (cosmetic).
- W2 T05: `startApp` locates the agentics plugin from the state read at start, so a saved `agentics_path` applies only when the host restarts the app (T07b's save does restart it). Save after `close()` returns `[]` and writes nothing.
- W2 T08: `dismiss-standalone` on a tab with no warning keeps an earlier dismissal; config rejects a non-object `general`/`viewers`/`viewers.<id>`, and drops overrides for ids viewers.json lacks without validation.
- W2 T07a: 12 behaviours the host tests leave open (unknown id in settings-get/save, order of saved vs restart messages, install failure, second start message, stop during starting, etc.; see T07a-test-author.md "Ambiguities"). T07b chose its own; T10 should not rely on them.
- W2 T02 stray: its standalone check left a node server on 5199 holding the worktree folder; stopped by the controller.

- W3 T10: main.ts is 552 lines (IPC handlers could split out later); bannerShowing() in main.ts and bannerFor() in chrome.tsx must change together; Ctrl+digit/F5 keys stay active while Settings is open; saved bounds are not checked against current monitors; `values` save not exercised on a real viewer. T10 added `declare global { Window.shell }` in common/ui-api.ts. T10 minors (7) are in T10-review.md.

- W4 T11: fix round (10 lines, Folder-row picker arg, null port, keys) then re-review ADDRESSED. Dialog hidden/failed/host-down/starting lines, light mode, Add/Remove, successful save and the pixel match vs mockup unchecked; dialog does not refresh snapshot after Restart server; ready viewer with null fields shows the "starting" line (review minor 1); shell rows stay dirty after a partial-failure save by design. T11 minors (5) in T11-review.md. Suite on 8275dbd: 122/122.

- final-fix: closed F1 (port-taken survives host-exit), F2 (Tab.name apart from live title), F3 (503 page meta refresh), F4 (views keep their creation origin; no test, Electron-only code). Suite on 89a2543: viewer-shell 125/125.

## Open issues and escalations
- T01-T12 minor review findings (T02 2, T05 5, T07a 4, T07b 6, T08 4, T09 2 + re-review) are in the *-review.md files for the final review.
- T06 minor findings left for final review (see T06-review.md). viewer-shell suite not re-run on merged head: no node_modules until the orchestrator runs npm ci.

## Pending questions

## Knowledge entries
- stop-standalone-server (W2, from T05; T10 references it)
- drive-shell-window-by-hand, link-viewer-node-modules (W3, from T10; T11 references both)
