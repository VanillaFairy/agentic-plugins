import { describe, expect, test } from 'vitest'
import { checkApp, checkModule } from '../host/boundary.ts'

const FILE = 'C:/x/server/app-start.ts'
const good = () => ({
  contract: 1, app: 'a', version: '1.0.0', standaloneUrl: 'http://127.0.0.1:1',
  handle: () => {}, settings: { fields: () => [], save: async () => [] }, close: async () => {},
})

describe('checkModule', () => {
  test('a module exporting startApp passes', () => {
    const startApp = async () => good()
    expect(checkModule({ startApp }, FILE)).toEqual({ ok: true, startApp })
  })
  test.each([[{}], [{ startApp: 'no' }], [null], [undefined]])('%j is refused, naming the file', (mod) => {
    const r = checkModule(mod, FILE)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain(FILE)
    expect(!r.ok && r.error).toContain('startApp')
  })
})

describe('checkApp', () => {
  test('a complete app passes as itself', () => {
    const app = good()
    const r = checkApp(app, FILE)
    expect(r.ok && r.app).toBe(app)
  })
  test('another contract is refused, naming both numbers', () => {
    const r = checkApp({ ...good(), contract: 2 }, FILE)
    expect(!r.ok && r.error).toContain('contract 2')
    expect(!r.ok && r.error).toContain('contract 1')
    expect(!r.ok && r.error).toContain(FILE)
  })
  test('the contract is checked before the members', () => {
    const r = checkApp({ contract: 2 }, FILE)
    expect(!r.ok && r.error).toContain('contract 2')
  })
  test.each([
    ['app', { app: undefined }, ['app']],
    ['version', { version: 1 }, ['version']],
    ['standaloneUrl', { standaloneUrl: undefined }, ['standaloneUrl']],
    ['handle', { handle: 'x' }, ['handle']],
    ['close', { close: undefined }, ['close']],
    ['settings.save', { settings: { fields: () => [] } }, ['settings.save']],
    ['settings', { settings: undefined }, ['settings', 'settings.fields', 'settings.save']],
    ['two members', { app: undefined, close: undefined }, ['app', 'close']],
  ])('a missing %s is named', (_name, patch, names) => {
    const r = checkApp({ ...good(), ...patch }, FILE)
    expect(r.ok).toBe(false)
    for (const n of names) expect(!r.ok && r.error).toContain(n)
    expect(!r.ok && r.error).toContain(FILE)
  })
  test.each([[null], [undefined], ['app'], [42]])('%j is not an app', (value) => {
    const r = checkApp(value, FILE)
    expect(!r.ok && r.error).toContain('not an app')
  })
})
