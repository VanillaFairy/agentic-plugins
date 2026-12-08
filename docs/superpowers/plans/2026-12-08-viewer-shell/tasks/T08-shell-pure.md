# Task T08: The shell's config merge, page restore and tab states

rigor: tdd
size: ~20 turns (7 edit sites, 3 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | medium | |
| review | opus | medium | |
| fix | sonnet | medium | |
| re-review | opus | low | |

## References
- Read: `../shared/interfaces.md` § Shell pure parts and § Messages between shell and host
- Read: `../shared/architecture.md` § Module boundaries
- Read: `../knowledge/crlf-edits.md`
- Note: spec §6 (Files, Reopening pages, Tabs, Lifecycle) in `docs/superpowers/specs/2026-12-08-viewer-shell-design.md`.

## Dependencies
- Depends on: T06 (the project, `common/messages.ts`)
- Depended on by: T10, T11

## Scope
**Files:**
- Create: `viewer-shell/viewers.json`
- Create: `viewer-shell/shell/config.ts`, `viewer-shell/shell/restore.ts`, `viewer-shell/shell/tabs.ts`
- Create: `viewer-shell/test/config.test.ts`, `viewer-shell/test/restore.test.ts`, `viewer-shell/test/tabs.test.ts`

**BOUNDARY: you MUST NOT create or modify files outside this list.**

## What it is for
Three pure pieces of the Electron shell, kept out of Electron so they can be tested: which viewers
to show and with what settings (from the committed `viewers.json` and the user's
`settings.json`); which saved page a tab may reopen; and what each tab shows as host and app
messages arrive.

## Positive Constraints (DO)
- `viewers.json`, exactly:
  ```json
  {
    "viewers": [
      { "id": "tree", "title": "Agent tree viewer", "dir": "../agent-tree-viewer" },
      { "id": "agentics", "title": "Agentics viewer", "dir": "../agentics-viewer" }
    ]
  }
  ```
- **`shell/config.ts`**, `mergeConfig(viewersText, settingsText, shellDir)`. It may import
  `node:path` (no I/O); nothing else from Node. Every error names the file and the entry:
  - `viewersText` not JSON → `viewers.json is not valid JSON: <parser message>`; not
    `{ viewers: [...] }` → `viewers.json must hold { "viewers": [ … ] }`; an empty list →
    `viewers.json lists no viewers`.
  - Entry `i` (1-based): not an object, or `id` not matching `/^[a-z][a-z0-9-]*$/` →
    `viewers.json: entry <i> needs an "id" of lower-case letters, digits and dashes`; `title` not a
    non-empty string → `viewers.json: entry <i> ("<id>") needs a "title"`; `dir` likewise →
    `… needs a "dir"`; an id seen before → `viewers.json: "<id>" appears twice`.
  - `settingsText` undefined → `DEFAULT_GENERAL` and no overrides. Not JSON →
    `settings.json is not valid JSON: <parser message>`; not a plain object →
    `settings.json must hold an object`.
  - `general` (optional object): each key present is checked; unknown keys are ignored.
    `theme` → `settings.json: "general.theme" must be "system", "light" or "dark"`;
    `openAtLogin`/`reopenPages` → `settings.json: "general.<key>" must be true or false`;
    `port` → `settings.json: "general.port" must be a whole number from 1 to 65535`.
    Missing keys take `DEFAULT_GENERAL`'s.
  - `viewers` (optional object keyed by id): `shown` → `settings.json: "viewers.<id>.shown" must be true or false`;
    `dir` → `settings.json: "viewers.<id>.dir" must be a folder path` (a non-empty string). An id
    `viewers.json` lacks is dropped, with the note `settings.json: dropped settings for "<id>", which viewers.json does not list`.
  - Result `viewers`: `viewers.json`'s order; `shown` = override ?? `true`; `dir` =
    `resolve(shellDir, override.dir ?? entry.dir)`. `settings`: the general settings in force and
    the overrides that were kept (what the shell writes back).
- **`shell/restore.ts`**: `viewerOrigin(id, port)` = `` `http://${id}.localhost:${port}` ``.
  `restorableUrl(saved, id, port)`: `saved` parses as a URL whose `origin` equals
  `viewerOrigin(id, port)` → `saved` as given; anything else (undefined, unparsable, another
  origin, another port, another scheme) → `` `${viewerOrigin(id, port)}/` ``.
- **`shell/tabs.ts`**:
  - `initialView(viewers, port, front)`: one tab per viewer given (the caller passes only the shown
    ones), `title` from the viewer, `state: 'starting'`; `front` = the given id when it is one of
    them, else the first id, else `''`; `host: { status: 'starting', port }`.
  - `reduce(view, event)` returns a new view (never mutates):
    - `host-spawned` → host `starting`, `startedAt: event.at`, `exitCode` cleared; every tab
      `starting` with `error` and `standalone` cleared (titles, versions and dismissals kept).
    - `listening` → host `up`, `port` from the message.
    - `port-taken` → host `port-taken`, `port` from the message.
    - `app` → that tab's `state`; `version` when given (kept otherwise); `error` set when given
      with `failed`, cleared for any other state.
    - `standalone-running` → that tab's `standalone = url`, unless `url === dismissedStandalone`.
    - `dismiss-standalone` → `dismissedStandalone = standalone`, `standalone` cleared.
    - `host-exit` with `75` → host `starting`, every tab `starting`; any other code → host
      `down` with `exitCode`.
    - `title` → that tab's `title`. `front` → `front` when the id is a tab.
    - `settings`, `saved`, an unknown id → the same view object.
  - `dotOf(view, tab)`: host `down` or `port-taken` → `host-down`; host `starting` → `busy`;
    tab `ready` → `ready`; `failed` → `failed`; else `busy`.

## Negative Constraints (DO NOT)
- Do NOT read files, the clock, `process` or `electron` in these three modules.
- Do NOT mutate a view passed to `reduce`.

## Implementation Steps

### Step 1: Write the failing tests
`test/config.test.ts`, `test/restore.test.ts`, `test/tabs.test.ts`: one test per acceptance line
below, named as given. Build inputs in memory. For config errors, assert the error contains the
file name and the entry (the id, the entry number or the key) rather than the whole sentence,
except where a line quotes it. For `reduce`, derive each expected view from the rule, and check
the input view is unchanged after every call (`structuredClone` it first, compare after).

### Step 2: Run them to see them fail
Run: `cd viewer-shell && npx vitest run test/config.test.ts test/restore.test.ts test/tabs.test.ts`
Expected: FAIL, the modules don't exist.

### Step 3: Write `viewers.json`, `config.ts`, `restore.ts`, `tabs.ts`

### Step 4: Run them to see them pass
Run the same command, then `npm test`. Expected: PASS, `tsc --noEmit` clean.

### Step 5: Commit
```bash
git add viewer-shell/viewers.json viewer-shell/shell/config.ts viewer-shell/shell/restore.ts viewer-shell/shell/tabs.ts viewer-shell/test/config.test.ts viewer-shell/test/restore.test.ts viewer-shell/test/tabs.test.ts
git commit -m "feat(viewer-shell): merge the viewer list with the user's settings; tab states; which page to reopen"
```

## Acceptance Criteria
`test/config.test.ts`:
- [ ] the committed `viewers.json` with no settings file gives both viewers shown, dirs resolved against the shell folder, and `DEFAULT_GENERAL` → test 'the committed list alone gives both viewers with the defaults'
- [ ] `shown` and `dir` overrides apply per id, and an absolute override dir stays as given → test 'settings override shown and folder per viewer'
- [ ] each `general` key present replaces the default, the rest stay default → test 'general settings fill in over the defaults'
- [ ] an id `viewers.json` lacks is dropped from `settings.viewers` with a note naming it → test 'settings for an unknown viewer are dropped with a note'
- [ ] each broken viewer list gives its own error naming `viewers.json`, one `test.each` row per case, in test 'a broken viewer list is an error naming viewers.json':
  - [ ] text that is not JSON → `viewers.json is not valid JSON: …`
  - [ ] `[]` or `{}` → `viewers.json must hold { "viewers": [ … ] }`
  - [ ] `{ "viewers": [] }` → `viewers.json lists no viewers`
- [ ] each bad entry gives an error naming the entry, one `test.each` row per case, in test 'a bad viewer entry is an error naming the entry':
  - [ ] no `id` → names `entry 1`
  - [ ] an `id` with a capital or a space → names `entry 1`
  - [ ] a missing `title` → names the id
  - [ ] an empty `dir` → names the id
  - [ ] an id twice → names the id and `appears twice`
  - [ ] an entry that is a string → names `entry 1`
- [ ] each broken settings file gives its own error naming `settings.json`, one `test.each` row per case, in test 'a broken settings file is an error naming settings.json':
  - [ ] text that is not JSON
  - [ ] a JSON array
  - [ ] JSON `null`
- [ ] each bad general value gives an error naming its key, one `test.each` row per case, in test 'a bad general setting is an error naming its key':
  - [ ] `theme: "blue"`
  - [ ] `openAtLogin: "yes"`
  - [ ] `reopenPages: 1`
  - [ ] `port: 0`
  - [ ] `port: 65536`
  - [ ] `port: 80.5`
  - [ ] `port: "5180"`
- [ ] each bad viewer override gives an error naming it, one `test.each` row per case, in test 'a bad viewer override is an error naming it':
  - [ ] `viewers.tree.shown: "no"` → names `viewers.tree.shown`
  - [ ] `viewers.tree.dir: ""` → names `viewers.tree.dir`
  - [ ] `viewers.tree.dir: 3` → names `viewers.tree.dir`

`test/restore.test.ts`:
- [ ] a saved URL on the tab's own origin, with path and query, comes back as given → test 'a page on the tab’s own address reopens as it was'
- [ ] anything off the tab's own origin falls back to the tab's root, one `test.each` row per case, in test 'anything else falls back to the tab’s root':
  - [ ] `undefined`
  - [ ] `"not a url"`
  - [ ] another viewer's origin (`http://agentics.localhost:5180/x` for `tree`)
  - [ ] another port (`http://tree.localhost:5181/x`)
  - [ ] another scheme (`https://tree.localhost:5180/x`)
- [ ] `viewerOrigin('tree', 5180)` is `http://tree.localhost:5180` → test 'a tab’s origin is its id under localhost on the port'

`test/tabs.test.ts`:
- [ ] `initialView` makes one starting tab per viewer, front as given or the first → test 'starts with a starting tab per viewer'
- [ ] `listening` and `port-taken` set the host status and port → test 'the host reports its port or that it is taken'
- [ ] `app` sets state and version, keeps the version when absent, sets the error only with `failed` → test 'app messages move a tab through its states'
- [ ] `standalone-running` shows the warning, dismissing hides it, the same URL again stays hidden, a new URL shows → test 'a standalone warning shows until dismissed, and stays dismissed for that address'
- [ ] `host-exit` 75 restarts every tab as starting; another code marks the host down with the code → test 'a restart exit starts again; any other exit is down'
- [ ] `host-spawned` sets the host `starting` with `startedAt`, clears `exitCode`, and sets every tab `starting` with `error` and `standalone` cleared, keeping titles, versions and dismissals → test 'a new host start resets the tabs but keeps titles'
- [ ] `title` and `front` change only a known tab; `settings`, `saved` and unknown ids return the same view → test 'titles and the front tab change only for a known tab'
- [ ] `reduce` never mutates its input (checked in every tabs test)
- [ ] `dotOf` gives host-down, busy, ready, failed by the rule → test 'the dot follows the host first, then the app'
- [ ] No files outside Scope were modified
