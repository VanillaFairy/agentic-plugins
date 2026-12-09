import { describe, expect, test } from 'vitest'
import { route } from '../host/router.ts'

const PORT = 5180
const apps = new Map([['tree', true], ['agentics', false]])
const r = (host: string | undefined, path = '/', origin?: string) => route({ host, origin, path }, PORT, apps)

describe('route', () => {
  test('a ready app gets its own requests', () => {
    expect(r('tree.localhost:5180', '/api/sessions')).toEqual({ kind: 'app', id: 'tree' })
  })
  test('an app that is not ready is named so the page can say why', () => {
    expect(r('agentics.localhost:5180')).toEqual({ kind: 'not-ready', id: 'agentics' })
  })
  test('host names are matched without regard to case', () => {
    expect(r('TREE.localhost:5180')).toEqual({ kind: 'app', id: 'tree' })
  })
  test('a page from the same app may call it', () => {
    expect(r('tree.localhost:5180', '/api/x', 'http://tree.localhost:5180')).toEqual({ kind: 'app', id: 'tree' })
  })
  test.each([
    ['http://evil.example'],
    ['http://agentics.localhost:5180'],
    ['http://tree.localhost:5181'],
    ['null'],
  ])('a page from %s may not call the tree app', (origin) => {
    expect(r('tree.localhost:5180', '/api/x', origin)).toEqual({ kind: 'forbidden' })
  })
  test('health answers on both local names', () => {
    expect(r('localhost:5180', '/health')).toEqual({ kind: 'health' })
    expect(r('127.0.0.1:5180', '/health')).toEqual({ kind: 'health' })
  })
  test.each([
    [undefined, '/'],
    ['localhost:5180', '/'],
    ['127.0.0.1:5180', '/api/health'],
    ['tree.localhost:5181', '/'],
    ['other.localhost:5180', '/'],
    ['tree.localhost', '/'],
    ['evil.example:5180', '/health'],
  ])('%s %s is not found', (host, path) => {
    expect(r(host, path)).toEqual({ kind: 'not-found' })
  })
})
