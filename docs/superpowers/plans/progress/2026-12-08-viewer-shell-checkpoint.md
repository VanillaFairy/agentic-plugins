Status: DONE
# 2026-12-08-viewer-shell checkpoint

Wave: 1 — T01, T03, T04, T06
Integration head: fa68a08
Remaining: T02, T05, T07a, T07b, T08, T09, T10, T11, T12

## Tasks
| Task | Wave | Branch | State | Review cycles | Merge commit |
| T01 | 1 | sdd/2026-12-08-viewer-shell/T01 | merged | 1 | 6edb8c8 |
| T03 | 1 | sdd/2026-12-08-viewer-shell/T03 | merged | 2 | fa68a08 |
| T04 | 1 | sdd/2026-12-08-viewer-shell/T04 | merged | 1 | 136cca6 |
| T06 | 1 | sdd/2026-12-08-viewer-shell/T06 | merged | 1 | 6fe6b4a |

## Decisions and deviations
- W1 T06: common/contract.ts has a type-only `import type http from "node:http"` (App.handle uses http types per interfaces.md); conflicts literally with "no node:* in common/". Later tasks may assume it stays.

## Open issues and escalations
- T06 minor findings left for final review (see T06-review.md). viewer-shell suite not re-run on merged head: no node_modules until the orchestrator runs npm ci.

## Pending questions

## Knowledge entries
