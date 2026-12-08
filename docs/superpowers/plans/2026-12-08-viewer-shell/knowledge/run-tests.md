---
roles: implementer, test-author, auditor, reviewer
---
# Run the tests

Each project runs its own tests from its own folder. `npm test` is `tsc --noEmit` then
`vitest run`, so a type error fails it.

```bash
cd agent-tree-viewer && npm test                 # or agentics-viewer, viewer-shell
cd agent-tree-viewer && npx vitest run test/app.test.ts   # one file while iterating
cd agent-tree-viewer && npx tsc --noEmit                 # types only
```

While iterating, run the one file you are changing. Run the project's full `npm test` once
before you commit.

In a worktree, `node_modules` is absent. Link it to the main checkout's before running anything
(PowerShell):

```powershell
New-Item -ItemType Junction -Path "<worktree>\<project>\node_modules" -Target "C:\work\claude\vanillafairy\<project>\node_modules"
```

T06 creates `viewer-shell/` and its dependencies: it runs `npm install` in its worktree and
commits `package-lock.json`. Every later `viewer-shell` task junctions to the main checkout's
`viewer-shell\node_modules`, which the orchestrator installs once T06 has merged (plan.md, Wave
Schedule). If that folder is missing, stop and report it; don't install in the worktree. Never delete a worktree folder recursively while the junction is in it:
`(Get-Item <path> -Force).Delete()` removes the link first.
