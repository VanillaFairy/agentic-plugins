# Task T03: Agentics' settings fields and rules

rigor: tdd
size: ~13 turns (2 edit sites, 4 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | medium | |
| review | opus | medium | |
| fix | sonnet | medium | |
| re-review | opus | low | |

## References
- Read: `../shared/interfaces.md` § App start contract and § Agentics settings module
- Read: `../knowledge/crlf-edits.md`

## Dependencies
- Depends on: —
- Depended on by: T05

## Scope
**Files:**
- Create: `agentics-viewer/server/settings.ts`
- Create: `agentics-viewer/test/settings.test.ts`
- Read only: `agentics-viewer/server/state.ts` (`ViewerState`, `DEFAULT_STATE`)

**BOUNDARY: you MUST NOT modify any file outside this list.**

## What it is for
The viewer shell's Settings dialog draws a viewer's settings from field descriptions the viewer
hands it, and saves them through the viewer. This module is the pure half for agentics: which
fields it shows, and what a changed set of values does to its `ViewerState`. It touches no file
system: whether a path is a folder, or an agentics plugin, comes in as `checks`. T05 wires it into
the running app, which owns the state and writes it.

## Positive Constraints (DO)
- Declare `SettingField`, `SettingProblem` and `FolderChecks` exactly as in `interfaces.md`.
- `settingFields(state, installedPath)` returns these five fields in this order (copy the words
  exactly; they come from the approved mockup):

  | key | group | kind | label | hint | other |
  |---|---|---|---|---|---|
  | `roots` | `Finding projects` | folders | `Look for projects in these folders` | `A folder counts as a project when it holds agentics work.` | `canAdd: true` |
  | `depth` | `Finding projects` | number | `Search this many folders deep` | `Deeper finds more projects and takes longer.` | `min: 1` |
  | `recent` | `Finding projects` | folders | `Recent projects` | — | `canAdd: false` |
  | `agentics_path` | `Agentics plugin` | folder | `Use a folder I pick` | `For a checkout of the plugin you're working on.` | `emptyLabel: 'Use the installed plugin'`, `emptyHint: installedPath ?? 'No installed plugin found'` |
  | `port` | `When started on its own` | number | `Port` | `Used when you run start.bat in the viewer's folder. Inside this window it shares the server's port.` | `min: 1, max: 65535` |

  Each `value` is the state's value for that key.
- `applySettings(state, values, checks)` checks every key in `values`:
  - `roots`: an array of strings, else `Enter a list of folders.`; empty, else `Add at least one folder.`;
    every entry `checks.isFolder(p)`, else `No folder at <p>.` (the first one missing).
  - `depth`: a whole number ≥ 1, else `Enter a whole number, 1 or more.`
  - `recent`: an array of strings, else `Enter a list of folders.`; every entry already in
    `state.recent`, else `Recent projects can only be removed here.` The applied list is
    `state.recent.filter(p => values.recent.includes(p))`, so the order stays the state's.
  - `agentics_path`: `null`, or a string with `checks.isAgentics(p)`, else for a string
    `No agentics plugin at <p>: it has no lib/status.mjs.`, and for any other type
    `Pick a folder or use the installed plugin.`
  - `port`: a whole number from 1 to 65535, else `Enter a port from 1 to 65535.`
  - any other key (`last` and `alerted` included: they are not settings): `Unknown setting`.
  Any problem → `{ state, problems }` with the very same `state` object and every problem.
  None → `{ state: { ...state, ...applied }, problems: [] }`.

## Negative Constraints (DO NOT)
- Do NOT import `node:fs` or anything that reads the disk in `settings.ts`.
- Do NOT change `state.ts`.
- Do NOT let a call change `last`, `alerted` or any key it was not given.

## Implementation Steps

### Step 1: Write the failing tests

```ts
// agentics-viewer/test/settings.test.ts
import { describe, expect, test } from 'vitest'
import { DEFAULT_STATE, type ViewerState } from '../server/state.ts'
import { applySettings, settingFields, type FolderChecks } from '../server/settings.ts'

const folders = new Set(['C:\\work', 'C:\\play', 'C:\\agentics'])
const checks: FolderChecks = { isFolder: p => folders.has(p), isAgentics: p => p === 'C:\\agentics' }
const state: ViewerState = {
  ...DEFAULT_STATE,
  port: 5192, roots: ['C:\\work'], depth: 4, agentics_path: null,
  recent: ['C:\\a', 'C:\\b', 'C:\\c'],
  last: { project: 'C:\\a', effort: 'e1' },
  alerted: { 'c:/a': { e1: 3 } },
}

describe('settingFields', () => {
  test('describes the five settings with their current values', () => {
    const fields = settingFields(state, 'C:\\plugins\\agentics')
    expect(fields.map(f => f.key)).toEqual(['roots', 'depth', 'recent', 'agentics_path', 'port'])
    for (const f of fields) expect(f.value).toEqual(state[f.key as keyof ViewerState])
    expect(fields.find(f => f.key === 'roots')).toMatchObject({ kind: 'folders', canAdd: true, group: 'Finding projects' })
    expect(fields.find(f => f.key === 'recent')).toMatchObject({ kind: 'folders', canAdd: false, group: 'Finding projects' })
    expect(fields.find(f => f.key === 'depth')).toMatchObject({ kind: 'number', min: 1 })
    expect(fields.find(f => f.key === 'port')).toMatchObject({ kind: 'number', min: 1, max: 65535, group: 'When started on its own' })
  })

  test('names the installed plugin as the empty choice', () => {
    const plugin = settingFields(state, 'C:\\plugins\\agentics').find(f => f.key === 'agentics_path')
    expect(plugin).toMatchObject({ kind: 'folder', group: 'Agentics plugin', emptyLabel: 'Use the installed plugin', emptyHint: 'C:\\plugins\\agentics' })
    const none = settingFields(state, null).find(f => f.key === 'agentics_path')
    expect(none?.kind === 'folder' && none.emptyHint).toBe('No installed plugin found')
  })
})

describe('applySettings', () => {
  test('applies good values and keeps everything it was not given', () => {
    const r = applySettings(state, { roots: ['C:\\work', 'C:\\play'], depth: 2, port: 6000, agentics_path: 'C:\\agentics' }, checks)
    expect(r.problems).toEqual([])
    expect(r.state).toMatchObject({ roots: ['C:\\work', 'C:\\play'], depth: 2, port: 6000, agentics_path: 'C:\\agentics' })
    expect(r.state.recent).toEqual(state.recent)
    expect(r.state.last).toEqual(state.last)
    expect(r.state.alerted).toEqual(state.alerted)
  })

  test('removing recent projects keeps the order the state had', () => {
    expect(applySettings(state, { recent: ['C:\\c', 'C:\\a'] }, checks).state.recent).toEqual(['C:\\a', 'C:\\c'])
    expect(applySettings(state, { recent: [] }, checks).state.recent).toEqual([])
  })

  test('the installed plugin is chosen with null', () => {
    const picked = { ...state, agentics_path: 'C:\\agentics' }
    expect(applySettings(picked, { agentics_path: null }, checks).state.agentics_path).toBeNull()
  })

  test.each([
    ['roots', 'C:\\work', 'Enter a list of folders.'],
    ['roots', [], 'Add at least one folder.'],
    ['roots', ['C:\\work', 'C:\\gone'], 'No folder at C:\\gone.'],
    ['depth', 0, 'Enter a whole number, 1 or more.'],
    ['depth', 2.5, 'Enter a whole number, 1 or more.'],
    ['recent', ['C:\\a', 'C:\\new'], 'Recent projects can only be removed here.'],
    ['recent', 'C:\\a', 'Enter a list of folders.'],
    ['agentics_path', 'C:\\work', 'No agentics plugin at C:\\work: it has no lib/status.mjs.'],
    ['agentics_path', 7, 'Pick a folder or use the installed plugin.'],
    ['port', 0, 'Enter a port from 1 to 65535.'],
    ['port', 65536, 'Enter a port from 1 to 65535.'],
    ['last', null, 'Unknown setting'],
    ['alerted', {}, 'Unknown setting'],
  ])('refuses %s = %j', (key, value, message) => {
    const r = applySettings(state, { [key]: value }, checks)
    expect(r.problems).toEqual([{ key, message }])
    expect(r.state).toBe(state)
  })

  test('one bad key keeps every good one from applying, and all problems come back', () => {
    const r = applySettings(state, { depth: 2, port: 0, roots: [] }, checks)
    expect(r.state).toBe(state)
    expect(r.problems.map(p => p.key).sort()).toEqual(['port', 'roots'])
  })

  test('accepts the edges of each range', () => {
    expect(applySettings(state, { depth: 1, port: 1 }, checks).problems).toEqual([])
    expect(applySettings(state, { port: 65535 }, checks).problems).toEqual([])
  })
})
```

### Step 2: Run them to see them fail
Run: `cd agentics-viewer && npx vitest run test/settings.test.ts`
Expected: FAIL, cannot find `../server/settings.ts`.

### Step 3: Write `server/settings.ts`
Implement the two functions by the rules above. Keep one check function per key in a
`Record<string, (value, state, checks) => string | undefined>` table and one `apply` step for
`recent` (the filter); every other key applies as given.

### Step 4: Run them to see them pass
Run: `cd agentics-viewer && npx vitest run test/settings.test.ts`, then `npm test`.
Expected: PASS, the whole suite green.

### Step 5: Commit
```bash
git add agentics-viewer/server/settings.ts agentics-viewer/test/settings.test.ts
git commit -m "feat(agentics-viewer): describe the viewer's settings and the rules for changing them"
```
(No version bump here: T05 bumps once for the whole app start.)

## Acceptance Criteria
- [ ] `settingFields` returns `roots`, `depth`, `recent`, `agentics_path`, `port` in order, with the state's values, kinds, groups and ranges from the table → test 'describes the five settings with their current values'
- [ ] `agentics_path`'s empty choice is 'Use the installed plugin' with the installed path as its hint, or 'No installed plugin found' → test 'names the installed plugin as the empty choice'
- [ ] good values apply, and `recent`, `last`, `alerted` stay as they were when not given → test 'applies good values and keeps everything it was not given'
- [ ] `recent` keeps the state's order after removals, and may become empty → test 'removing recent projects keeps the order the state had'
- [ ] `agentics_path: null` chooses the installed plugin → test 'the installed plugin is chosen with null'
- [ ] each listed bad value is one problem with its exact message, and the state object is returned unchanged → test 'refuses %s = %j'
- [ ] with one bad key nothing applies and every problem comes back → test 'one bad key keeps every good one from applying, and all problems come back'
- [ ] `depth: 1`, `port: 1`, `port: 65535` are accepted → test 'accepts the edges of each range'
- [ ] `settings.ts` imports nothing that touches the disk
- [ ] No files outside Scope were modified
