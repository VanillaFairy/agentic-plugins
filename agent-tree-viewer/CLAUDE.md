# CLAUDE.md — agent-tree-viewer

Conventions for changing the viewer.

## Versioning

`package.json`'s `version` follows [Semantic Versioning 2.0.0](https://semver.org/). Every change
that ships bumps it, in the same commit series as the change:

- MAJOR: anything a user or a script already relies on stops working: the config file's fields,
  the URL parameters, the launch commands or the default port, or the app start the viewer shell
  loads (`server/app-start.ts`: `startApp`, the `App` shape, `CONTRACT`).
- MINOR: a new feature that leaves all of that working.
- PATCH: a fix or a visual tweak that adds no feature.

## Where things come from

- `server/transcript.ts` turns transcript entries into the tree. A subagent's parent is whoever
  made the tool call its `agent-<id>.meta.json` names (`toolUseId`), or for a Workflow agent the
  call whose result names its run folder.
- `server/runs.ts` grafts agentics runs: a run's `run.json` names the session that started it
  (`session`), and its logs name every dispatched session, whose transcript is a top-level session
  file in the project directory of the dispatch's `cwd`. A program run under `.state/runs/` logs
  dispatches and returns in its `state.jsonl`; an execution logs only returns there, and its
  dispatches go to the effort's `.state/events.jsonl`, tagged with the execution's stamp. The two
  are matched by `seq`, never by read order. Runs and dispatched sessions are their own node kinds
  (`kind: 'run' | 'dispatched'` in `shared/model.ts`), painted apart from subagents. `runNodes` sorts a run's sessions into `kind: 'group'` cards, a folder
  and then an activity; `placeOf` is the one reader of agentics' thread names. A group has no
  transcript: its status, times and counts roll up from the sessions under it. The picker reads the
  same stores (`RunStores`) and folds each dispatched session into the row of the session that
  started its run (`foldRuns`); the stream of a folded session redirects to that session's.
- `server/sessions.ts` names sessions: the desktop app's records under
  `%APPDATA%\Claude\claude-code-sessions` first, then the transcript's own title entries.
- Claude Code's transcript format is undocumented. When a status or a name comes out wrong,
  look at the real files under `~/.claude/projects` before changing the rules.
