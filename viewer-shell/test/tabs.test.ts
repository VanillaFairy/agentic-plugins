import { describe, expect, test } from 'vitest'
import { dotOf, initialView, reduce } from '../shell/tabs.ts'
import type { ShellEvent, ShellView } from '../shell/tabs.ts'

const viewers = [{ id: 'tree', title: 'Agent tree viewer' }, { id: 'agentics', title: 'Agentics viewer' }]
const start = () => initialView(viewers, 5180, undefined)

// Applies an event and checks the input view was left alone.
const step = (view: ShellView, event: ShellEvent): ShellView => {
  const before = structuredClone(view)
  const next = reduce(view, event)
  expect(view).toEqual(before)
  return next
}
const tab = (v: ShellView, id: string) => v.tabs.find((t) => t.id === id)!

describe('tabs', () => {
  test('starts with a starting tab per viewer', () => {
    const v = initialView(viewers, 5180, 'agentics')
    expect(v.tabs.map((t) => [t.id, t.title, t.state])).toEqual([
      ['tree', 'Agent tree viewer', 'starting'],
      ['agentics', 'Agentics viewer', 'starting'],
    ])
    expect(v.front).toBe('agentics')
    expect(v.host).toMatchObject({ status: 'starting', port: 5180 })
    expect(initialView(viewers, 5180, undefined).front).toBe('tree')
    expect(initialView(viewers, 5180, 'nope').front).toBe('tree')
    expect(initialView([], 5180, 'tree').front).toBe('')
  })

  test('the host reports its port or that it is taken', () => {
    const up = step(start(), { type: 'listening', port: 5200 })
    expect(up.host).toMatchObject({ status: 'up', port: 5200 })
    const taken = step(start(), { type: 'port-taken', port: 5181 })
    expect(taken.host).toMatchObject({ status: 'port-taken', port: 5181 })
  })

  test('port-taken then host-exit 1 still reads port-taken with that port', () => {
    let v = step(start(), { type: 'host-spawned', at: 1 })
    v = step(v, { type: 'port-taken', port: 5180 })
    v = step(v, { type: 'host-exit', code: 1 })
    expect(v.host).toMatchObject({ status: 'port-taken', port: 5180 })
  })

  test('a live page title leaves the configured name alone', () => {
    const v = step(start(), { type: 'title', id: 'tree', title: 'Agent tree viewer 3.4.0 : fix the parser' })
    expect(tab(v, 'tree')).toMatchObject({ title: 'Agent tree viewer 3.4.0 : fix the parser', name: 'Agent tree viewer' })
  })

  test('app messages move a tab through its states', () => {
    let v = step(start(), { type: 'app', id: 'tree', state: 'ready', version: '1.2.3' })
    expect(tab(v, 'tree')).toMatchObject({ state: 'ready', version: '1.2.3' })
    expect(tab(v, 'agentics').state).toBe('starting')
    v = step(v, { type: 'app', id: 'tree', state: 'failed', error: 'boom' })
    expect(tab(v, 'tree')).toMatchObject({ state: 'failed', version: '1.2.3', error: 'boom' })
    v = step(v, { type: 'app', id: 'tree', state: 'starting', error: 'ignored' })
    expect(tab(v, 'tree').state).toBe('starting')
    expect(tab(v, 'tree').error).toBeUndefined()
    expect(tab(v, 'tree').version).toBe('1.2.3')
  })

  test('a standalone warning shows until dismissed, and stays dismissed for that address', () => {
    const url = 'http://127.0.0.1:5173'
    let v = step(start(), { type: 'standalone-running', id: 'tree', url })
    expect(tab(v, 'tree').standalone).toBe(url)
    v = step(v, { type: 'dismiss-standalone', id: 'tree' })
    expect(tab(v, 'tree').standalone).toBeUndefined()
    expect(tab(v, 'tree').dismissedStandalone).toBe(url)
    v = step(v, { type: 'standalone-running', id: 'tree', url })
    expect(tab(v, 'tree').standalone).toBeUndefined()
    v = step(v, { type: 'standalone-running', id: 'tree', url: 'http://127.0.0.1:5174' })
    expect(tab(v, 'tree').standalone).toBe('http://127.0.0.1:5174')
  })

  test('a restart exit starts again; any other exit is down', () => {
    let v = step(start(), { type: 'listening', port: 5180 })
    v = step(v, { type: 'app', id: 'tree', state: 'ready' })
    const restarted = step(v, { type: 'host-exit', code: 75 })
    expect(restarted.host.status).toBe('starting')
    expect(restarted.tabs.every((t) => t.state === 'starting')).toBe(true)
    const down = step(v, { type: 'host-exit', code: 1 })
    expect(down.host).toMatchObject({ status: 'down', exitCode: 1 })
    expect(step(v, { type: 'host-exit', code: null }).host).toMatchObject({ status: 'down', exitCode: null })
  })

  test('a new host start resets the tabs but keeps titles', () => {
    let v = step(start(), { type: 'title', id: 'tree', title: 'Renamed' })
    v = step(v, { type: 'app', id: 'tree', state: 'failed', version: '2.0.0', error: 'bad' })
    v = step(v, { type: 'standalone-running', id: 'tree', url: 'u1' })
    v = step(v, { type: 'dismiss-standalone', id: 'tree' })
    v = step(v, { type: 'standalone-running', id: 'agentics', url: 'u2' })
    v = step(v, { type: 'host-exit', code: 1 })
    const n = step(v, { type: 'host-spawned', at: 1234 })
    expect(n.host.status).toBe('starting')
    expect(n.host.startedAt).toBe(1234)
    expect(n.host.exitCode).toBeUndefined()
    expect(n.tabs.every((t) => t.state === 'starting' && t.error === undefined && t.standalone === undefined)).toBe(true)
    expect(tab(n, 'tree')).toMatchObject({ title: 'Renamed', version: '2.0.0', dismissedStandalone: 'u1' })
  })

  test('titles and the front tab change only for a known tab', () => {
    const v = start()
    expect(tab(step(v, { type: 'title', id: 'tree', title: 'T' }), 'tree').title).toBe('T')
    expect(step(v, { type: 'title', id: 'ghost', title: 'T' })).toBe(v)
    expect(step(v, { type: 'front', id: 'agentics' }).front).toBe('agentics')
    expect(step(v, { type: 'front', id: 'ghost' })).toBe(v)
    expect(step(v, { type: 'settings', id: 'tree', fields: null })).toBe(v)
    expect(step(v, { type: 'saved', id: 'tree', problems: [] })).toBe(v)
    expect(step(v, { type: 'app', id: 'ghost', state: 'ready' })).toBe(v)
    expect(step(v, { type: 'standalone-running', id: 'ghost', url: 'u' })).toBe(v)
    expect(step(v, { type: 'dismiss-standalone', id: 'ghost' })).toBe(v)
  })

  test('the dot follows the host first, then the app', () => {
    const v = initialView(viewers, 5180, undefined)
    const t = v.tabs[0]
    const withHost = (status: ShellView['host']['status']): ShellView => ({ ...v, host: { ...v.host, status } })
    expect(dotOf(withHost('down'), { ...t, state: 'ready' })).toBe('host-down')
    expect(dotOf(withHost('port-taken'), { ...t, state: 'ready' })).toBe('host-down')
    expect(dotOf(withHost('starting'), { ...t, state: 'ready' })).toBe('busy')
    expect(dotOf(withHost('up'), { ...t, state: 'ready' })).toBe('ready')
    expect(dotOf(withHost('up'), { ...t, state: 'failed' })).toBe('failed')
    expect(dotOf(withHost('up'), { ...t, state: 'starting' })).toBe('busy')
    expect(dotOf(withHost('up'), { ...t, state: 'installing' })).toBe('busy')
  })
})
