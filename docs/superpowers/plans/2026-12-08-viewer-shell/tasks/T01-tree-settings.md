# Task T01: Agent tree's settings fields and save

rigor: tdd
size: ~14 turns (2 edit sites, 4 files)

## Dispatch
| Stage | Model | Effort | Why |
|---|---|---|---|
| implement | sonnet | medium | |
| review | opus | medium | |
| fix | sonnet | medium | |
| re-review | opus | low | |

## References
- Read: `../shared/interfaces.md` § App start contract and § Agent tree settings module
- Read: `../knowledge/crlf-edits.md`

## Dependencies
- Depends on: —
- Depended on by: T02

## Scope
**Files:**
- Create: `agent-tree-viewer/server/settings.ts`
- Create: `agent-tree-viewer/test/settings.test.ts`
- Read only: `agent-tree-viewer/server/config.ts` (`Config`, `configPath`, `DEFAULT_CONFIG`)

**BOUNDARY: you MUST NOT modify any file outside this list.**

## What it is for
The viewer shell's Settings dialog draws a viewer's settings from field descriptions the viewer
hands it, and saves them through the viewer. This module is agent tree's half: it describes the
three settings in `~/.agent-tree-viewer/config.json` and writes changed values back with the
viewer's own rules. T02 wires it into the app start.

## Positive Constraints (DO)
- Declare `SettingField` and `SettingProblem` in `settings.ts` exactly as in `interfaces.md`.
- `settingFields(config)` returns these three fields, in this order (copy the words exactly; they
  come from the approved mockup):

  | key | group | kind | label | hint | unit | min | max |
  |---|---|---|---|---|---|---|---|
  | `maxAgeDays` | `Sessions` | number | `Leave out sessions untouched for more than` | `Older sessions drop out of the list on the left.` | `days` | 1 | |
  | `staleMinutes` | `Sessions` | number | `Show a running agent as stopped after` | `Counted from the last line its transcript wrote.` | `minutes` | 1 | |
  | `port` | `When started on its own` | number | `Port` | `Used when you run start.bat in the viewer's folder. Inside this window it shares the server's port.` | | 1 | 65535 |

  `value` is the config's value for that key.
- `saveSettings(home, values)`:
  1. Read `configPath(home)`. Absent → start from `{}`. Present but not JSON, or JSON that isn't a
     plain object → return, for every key in `values`, `{ key, message: '<configPath(home)> is not valid JSON. Fix or delete it, then save again.' }`
     and write nothing.
  2. Check every key in `values`:
     - `maxAgeDays`: a whole number ≥ 1, else `Enter a whole number of days, 1 or more.`
     - `staleMinutes`: a whole number ≥ 1, else `Enter a whole number of minutes, 1 or more.`
     - `port`: a whole number from 1 to 65535, else `Enter a port from 1 to 65535.`
     - any other key: `Unknown setting`.
     A value must already be a `number` (the dialog sends numbers); a numeric string is a problem.
  3. Any problem → return them all, write nothing.
  4. Otherwise merge `values` over the file's object (keys you weren't given, known or not, stay
     as they were), `mkdirSync(dirname(file), { recursive: true })`, write `<file>.tmp`, then
     `renameSync` it over the file. Return `[]`.

## Negative Constraints (DO NOT)
- Do NOT change `config.ts` or how the viewer reads its config.
- Do NOT accept `--port` or any argv here: the command line belongs to the standalone server start.
- Do NOT write the file when any key has a problem.

## Failure Modes
- Interrupted mid-write, then run again: the write goes to `<file>.tmp` and is renamed, so the
  config file is either the old or the new one; a `.tmp` left behind is overwritten → acceptance
  line 'a leftover temp file does not block a save'.
- An input deleted, renamed or removed: no config file or no `.agent-tree-viewer` folder →
  acceptance line 'saves into a new file when there is none'.
- A value changed: the given value wins, every key not given keeps the file's value → acceptance
  line 'keeps what it was not given'.
- Every path into a guarded state: each key's check → acceptance lines for each key below.
- Run from a linked worktree and from the main checkout: n/a: reads only the given `home`.
- Each target that already exists: absent → 'saves into a new file when there is none';
  identical → 'saving the values already there leaves them'; different → 'keeps what it was not
  given'; malformed → 'refuses to save over a file that is not JSON'.

## Implementation Steps

### Step 1: Write the failing tests

```ts
// agent-tree-viewer/test/settings.test.ts
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, configPath } from '../server/config.ts'
import { saveSettings, settingFields } from '../server/settings.ts'

const homes: string[] = []
afterEach(() => { while (homes.length > 0) rmSync(homes.pop()!, { recursive: true, force: true }) })
const home = (): string => { const h = mkdtempSync(join(tmpdir(), 'tree-settings-')); homes.push(h); return h }
const writeFile = (h: string, text: string): void => { mkdirSync(dirname(configPath(h)), { recursive: true }); writeFileSync(configPath(h), text) }
const readFile = (h: string): Record<string, unknown> => JSON.parse(readFileSync(configPath(h), 'utf8')) as Record<string, unknown>

describe('settingFields', () => {
  it('describes the three settings with their current values', () => {
    const config = { port: 6001, maxAgeDays: 3, staleMinutes: 7 }
    const fields = settingFields(config)
    expect(fields.map(f => f.key)).toEqual(['maxAgeDays', 'staleMinutes', 'port'])
    for (const f of fields) {
      expect(f.kind).toBe('number')
      expect(f.kind === 'number' && f.value).toBe(config[f.key as keyof typeof config])
    }
    expect(fields.find(f => f.key === 'port')).toMatchObject({ group: 'When started on its own', min: 1, max: 65535 })
    expect(fields.find(f => f.key === 'maxAgeDays')).toMatchObject({ group: 'Sessions', unit: 'days', min: 1 })
    expect(fields.find(f => f.key === 'staleMinutes')).toMatchObject({ group: 'Sessions', unit: 'minutes', min: 1 })
  })
})

describe('saveSettings', () => {
  it('saves into a new file when there is none', () => {
    const h = home()
    expect(saveSettings(h, { maxAgeDays: 5 })).toEqual([])
    expect(readFile(h).maxAgeDays).toBe(5)
  })

  it('keeps what it was not given', () => {
    const h = home()
    writeFile(h, JSON.stringify({ port: 6001, staleMinutes: 9, future: 'kept' }))
    expect(saveSettings(h, { maxAgeDays: 2 })).toEqual([])
    expect(readFile(h)).toMatchObject({ port: 6001, staleMinutes: 9, future: 'kept', maxAgeDays: 2 })
  })

  it('saving the values already there leaves them', () => {
    const h = home()
    const before = { port: 6001, maxAgeDays: 3, staleMinutes: 7 }
    writeFile(h, JSON.stringify(before))
    expect(saveSettings(h, before)).toEqual([])
    expect(readFile(h)).toMatchObject(before)
  })

  it.each([
    ['maxAgeDays', 0], ['maxAgeDays', 1.5], ['maxAgeDays', '3'],
    ['staleMinutes', 0], ['staleMinutes', -2], ['staleMinutes', null],
    ['port', 0], ['port', 65536], ['port', 80.5], ['port', '5183'],
  ])('refuses %s = %j and writes nothing', (key, value) => {
    const h = home()
    const before = JSON.stringify({ port: 6001 })
    writeFile(h, before)
    const problems = saveSettings(h, { [key]: value })
    expect(problems.map(p => p.key)).toEqual([key])
    expect(problems[0]?.message.length).toBeGreaterThan(0)
    expect(readFileSync(configPath(h), 'utf8')).toBe(before)
  })

  it('accepts the edges of each range', () => {
    const h = home()
    expect(saveSettings(h, { maxAgeDays: 1, staleMinutes: 1, port: 1 })).toEqual([])
    expect(saveSettings(h, { port: 65535 })).toEqual([])
    expect(readFile(h)).toMatchObject({ maxAgeDays: 1, staleMinutes: 1, port: 65535 })
  })

  it('refuses an unknown key and saves none of the others', () => {
    const h = home()
    const problems = saveSettings(h, { maxAgeDays: 4, colour: 'red' })
    expect(problems).toEqual([{ key: 'colour', message: 'Unknown setting' }])
    expect(existsSync(configPath(h))).toBe(false)
  })

  it('reports every bad key at once', () => {
    const problems = saveSettings(home(), { maxAgeDays: 0, port: 0 })
    expect(problems.map(p => p.key).sort()).toEqual(['maxAgeDays', 'port'])
  })

  it('refuses to save over a file that is not JSON', () => {
    const h = home()
    writeFile(h, '{port:')
    const problems = saveSettings(h, { maxAgeDays: 4, port: 6000 })
    expect(problems.map(p => p.key).sort()).toEqual(['maxAgeDays', 'port'])
    expect(problems[0]?.message).toContain(configPath(h))
    expect(readFileSync(configPath(h), 'utf8')).toBe('{port:')
  })

  it('refuses to save over a file that holds JSON but not an object', () => {
    const h = home()
    writeFile(h, '[1, 2]')
    expect(saveSettings(h, { maxAgeDays: 4 }).map(p => p.key)).toEqual(['maxAgeDays'])
    expect(readFileSync(configPath(h), 'utf8')).toBe('[1, 2]')
  })

  it('a leftover temp file does not block a save', () => {
    const h = home()
    writeFile(h, JSON.stringify({ port: 6001 }))
    writeFileSync(`${configPath(h)}.tmp`, 'torn')
    expect(saveSettings(h, { maxAgeDays: 6 })).toEqual([])
    expect(readFile(h)).toMatchObject({ port: 6001, maxAgeDays: 6 })
  })

  it('a saved value is what the next settingFields shows', () => {
    const h = home()
    saveSettings(h, { staleMinutes: 21 })
    const config = { ...DEFAULT_CONFIG, ...readFile(h) } as typeof DEFAULT_CONFIG
    expect(settingFields(config).find(f => f.key === 'staleMinutes')).toMatchObject({ value: 21 })
  })
})
```

### Step 2: Run them to see them fail
Run: `cd agent-tree-viewer && npx vitest run test/settings.test.ts`
Expected: FAIL, cannot find `../server/settings.ts`.

### Step 3: Write `server/settings.ts`

```ts
// The viewer's settings as the viewer shell's Settings dialog shows and saves them.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { type Config, configPath } from './config.ts'

export type SettingField = { key: string; group: string; label: string; hint?: string } & (
  | { kind: 'number'; value: number; unit?: string; min?: number; max?: number }
  | { kind: 'folder'; value: string | null; emptyLabel?: string; emptyHint?: string }
  | { kind: 'folders'; value: string[]; canAdd: boolean }
)
export type SettingProblem = { key: string; message: string }

const OWN_PORT_HINT = "Used when you run start.bat in the viewer's folder. Inside this window it shares the server's port."

export function settingFields(config: Config): SettingField[] {
  return [
    { key: 'maxAgeDays', group: 'Sessions', kind: 'number', label: 'Leave out sessions untouched for more than', hint: 'Older sessions drop out of the list on the left.', value: config.maxAgeDays, unit: 'days', min: 1 },
    { key: 'staleMinutes', group: 'Sessions', kind: 'number', label: 'Show a running agent as stopped after', hint: 'Counted from the last line its transcript wrote.', value: config.staleMinutes, unit: 'minutes', min: 1 },
    { key: 'port', group: 'When started on its own', kind: 'number', label: 'Port', hint: OWN_PORT_HINT, value: config.port, min: 1, max: 65535 },
  ]
}

const whole = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): boolean => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

const CHECKS: Record<string, (v: unknown) => string | undefined> = {
  maxAgeDays: v => (whole(v, 1) ? undefined : 'Enter a whole number of days, 1 or more.'),
  staleMinutes: v => (whole(v, 1) ? undefined : 'Enter a whole number of minutes, 1 or more.'),
  port: v => (whole(v, 1, 65535) ? undefined : 'Enter a port from 1 to 65535.'),
}

function readObject(file: string): Record<string, unknown> | 'absent' | 'malformed' {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return 'absent'
  }
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : 'malformed'
  } catch {
    return 'malformed'
  }
}

export function saveSettings(home: string, values: Record<string, unknown>): SettingProblem[] {
  const file = configPath(home)
  const current = readObject(file)
  if (current === 'malformed') {
    return Object.keys(values).map(key => ({ key, message: `${file} is not valid JSON. Fix or delete it, then save again.` }))
  }
  const problems: SettingProblem[] = []
  for (const [key, value] of Object.entries(values)) {
    const check = CHECKS[key]
    const message = check === undefined ? 'Unknown setting' : check(value)
    if (message !== undefined) problems.push({ key, message })
  }
  if (problems.length > 0) return problems
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify({ ...(current === 'absent' ? {} : current), ...values }, null, 2))
  renameSync(tmp, file)
  return []
}
```

### Step 4: Run them to see them pass
Run: `cd agent-tree-viewer && npx vitest run test/settings.test.ts`, then `npm test`.
Expected: PASS, and the whole suite stays green.

### Step 5: Commit
```bash
git add agent-tree-viewer/server/settings.ts agent-tree-viewer/test/settings.test.ts
git commit -m "feat(agent-tree-viewer): describe and save the viewer's settings for the viewer shell"
```
(No version bump here: T02 bumps once for the whole app start.)

## Acceptance Criteria
- [ ] `settingFields` returns `maxAgeDays`, `staleMinutes`, `port` in that order, each `kind: 'number'` with the config's value, groups, units and ranges as in the table → test 'describes the three settings with their current values'
- [ ] `saveSettings` with no config file writes a new one → test 'saves into a new file when there is none'
- [ ] keys not given, known or unknown to the viewer, keep their file values → test 'keeps what it was not given'
- [ ] saving the file's own values returns `[]` and leaves them → test 'saving the values already there leaves them'
- [ ] a bad `maxAgeDays`, `staleMinutes` or `port` (each listed case) is a problem on that key, and the file is unchanged → test 'refuses %s = %j and writes nothing'
- [ ] 1, 1, 1 and 65535 are accepted → test 'accepts the edges of each range'
- [ ] an unknown key is `{ key, message: 'Unknown setting' }`, and nothing is written → test 'refuses an unknown key and saves none of the others'
- [ ] every bad key is reported in one call → test 'reports every bad key at once'
- [ ] a config file that is not JSON gets a problem on every given key naming the file, and stays as it was → test 'refuses to save over a file that is not JSON'
- [ ] a config file holding a JSON array is treated as malformed → test 'refuses to save over a file that holds JSON but not an object'
- [ ] a leftover `.tmp` doesn't block a save → test 'a leftover temp file does not block a save'
- [ ] a saved value shows in the next `settingFields` → test 'a saved value is what the next settingFields shows'
- [ ] No files outside Scope were modified
