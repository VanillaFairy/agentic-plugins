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
