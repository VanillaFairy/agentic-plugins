import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { DEFAULT_GENERAL, mergeConfig } from '../shell/config.ts'

const shellDir = resolve('/work/shell')
const viewersText = JSON.stringify({
  viewers: [
    { id: 'tree', title: 'Agent tree viewer', dir: '../agent-tree-viewer' },
    { id: 'agentics', title: 'Agentics viewer', dir: '../agentics-viewer' },
  ],
})
const merge = (settings: unknown, viewers = viewersText) =>
  mergeConfig(viewers, settings === undefined ? undefined : JSON.stringify(settings), shellDir)
const okConfig = (r: ReturnType<typeof mergeConfig>) => {
  if (!r.ok) throw new Error(r.error)
  return r.config
}
const errorOf = (r: ReturnType<typeof mergeConfig>) => {
  if (r.ok) throw new Error('expected an error')
  return r.error
}

describe('mergeConfig', () => {
  test('the committed list alone gives both viewers with the defaults', () => {
    const text = readFileSync(new URL('../viewers.json', import.meta.url), 'utf8')
    const c = okConfig(mergeConfig(text, undefined, shellDir))
    expect(c.viewers.map((v) => [v.id, v.shown, v.dir])).toEqual([
      ['tree', true, resolve(shellDir, '../agent-tree-viewer')],
      ['agentics', true, resolve(shellDir, '../agentics-viewer')],
    ])
    expect(c.general).toEqual(DEFAULT_GENERAL)
  })

  test('settings override shown and folder per viewer', () => {
    const abs = resolve('/elsewhere/agentics')
    const c = okConfig(merge({ viewers: { tree: { shown: false }, agentics: { dir: abs } } }))
    expect(c.viewers[0]).toMatchObject({ id: 'tree', shown: false, dir: resolve(shellDir, '../agent-tree-viewer') })
    expect(c.viewers[1]).toMatchObject({ id: 'agentics', shown: true, dir: abs })
    expect(c.settings.viewers).toEqual({ tree: { shown: false }, agentics: { dir: abs } })
  })

  test('a relative override folder resolves against the shell folder', () => {
    const c = okConfig(merge({ viewers: { tree: { dir: 'mine/tree' } } }))
    expect(c.viewers[0].dir).toBe(resolve(shellDir, 'mine/tree'))
  })

  test('general settings fill in over the defaults', () => {
    const c = okConfig(merge({ general: { theme: 'dark', port: 6000, extra: 1 } }))
    expect(c.general).toEqual({ ...DEFAULT_GENERAL, theme: 'dark', port: 6000 })
    expect(c.settings.general).toEqual(c.general)
    const d = okConfig(merge({ general: { openAtLogin: true, reopenPages: false } }))
    expect(d.general).toEqual({ ...DEFAULT_GENERAL, openAtLogin: true, reopenPages: false })
  })

  test('settings for an unknown viewer are dropped with a note', () => {
    const c = okConfig(merge({ viewers: { ghost: { shown: false }, tree: { shown: false } } }))
    expect(c.settings.viewers).toEqual({ tree: { shown: false } })
    expect(c.notes).toEqual(['settings.json: dropped settings for "ghost", which viewers.json does not list'])
  })

  test.each([
    ['text that is not JSON', 'nope', 'viewers.json is not valid JSON: '],
    ['an array', '[]', 'viewers.json must hold { "viewers": [ … ] }'],
    ['an object without viewers', '{}', 'viewers.json must hold { "viewers": [ … ] }'],
    ['an empty list', '{ "viewers": [] }', 'viewers.json lists no viewers'],
  ])('a broken viewer list is an error naming viewers.json: %s', (_name, text, expected) => {
    const e = errorOf(mergeConfig(text, undefined, shellDir))
    expect(e).toContain(expected)
  })

  test.each([
    ['no id', [{ title: 't', dir: 'd' }], ['entry 1']],
    ['an id with a capital', [{ id: 'Tree', title: 't', dir: 'd' }], ['entry 1']],
    ['an id with a space', [{ id: 'a b', title: 't', dir: 'd' }], ['entry 1']],
    ['a missing title', [{ id: 'tree', dir: 'd' }], ['"tree"', 'title']],
    ['an empty dir', [{ id: 'tree', title: 't', dir: '' }], ['"tree"', 'dir']],
    ['an id twice', [{ id: 'tree', title: 't', dir: 'd' }, { id: 'tree', title: 'u', dir: 'e' }], ['"tree"', 'appears twice']],
    ['an entry that is a string', ['tree'], ['entry 1']],
  ])('a bad viewer entry is an error naming the entry: %s', (_name, viewers, parts) => {
    const e = errorOf(mergeConfig(JSON.stringify({ viewers }), undefined, shellDir))
    expect(e).toContain('viewers.json')
    for (const p of parts) expect(e).toContain(p)
  })

  test.each([
    ['text that is not JSON', 'nope'],
    ['a JSON array', '[]'],
    ['JSON null', 'null'],
  ])('a broken settings file is an error naming settings.json: %s', (_name, text) => {
    expect(errorOf(mergeConfig(viewersText, text, shellDir))).toContain('settings.json')
  })

  test.each([
    ['theme', { theme: 'blue' }],
    ['openAtLogin', { openAtLogin: 'yes' }],
    ['reopenPages', { reopenPages: 1 }],
    ['port', { port: 0 }],
    ['port', { port: 65536 }],
    ['port', { port: 80.5 }],
    ['port', { port: '5180' }],
  ])('a bad general setting is an error naming its key: %s %j', (key, general) => {
    const e = errorOf(merge({ general }))
    expect(e).toContain('settings.json')
    expect(e).toContain(`general.${key}`)
  })

  test.each([
    ['shown', { shown: 'no' }],
    ['dir', { dir: '' }],
    ['dir', { dir: 3 }],
  ])('a bad viewer override is an error naming it: %s %j', (key, override) => {
    const e = errorOf(merge({ viewers: { tree: override } }))
    expect(e).toContain('settings.json')
    expect(e).toContain(`viewers.tree.${key}`)
  })
})
