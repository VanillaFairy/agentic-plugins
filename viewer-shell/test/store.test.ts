import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readText, rotateLog, tailLines, writeJsonAtomic } from '../shell/store.ts'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'store-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('readText', () => {
  test('reads a file, or nothing when it is missing', () => {
    writeFileSync(join(dir, 'a.txt'), 'héllo\nworld')
    expect(readText(join(dir, 'a.txt'))).toBe('héllo\nworld')
    expect(readText(join(dir, 'missing.txt'))).toBeUndefined()
  })
})

describe('writeJsonAtomic', () => {
  test('writes JSON through a temp file into folders it creates', () => {
    const file = join(dir, 'deep', 'er', 'settings.json')
    mkdirSync(join(dir, 'deep', 'er'), { recursive: true })
    writeFileSync(file + '.tmp', 'half-writ')
    writeJsonAtomic(file, { a: 1, list: ['x'] })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ a: 1, list: ['x'] })
    expect(existsSync(file + '.tmp')).toBe(false)
    const fresh = join(dir, 'new', 'folder', 'f.json')
    writeJsonAtomic(fresh, [1, 2])
    expect(JSON.parse(readFileSync(fresh, 'utf8'))).toEqual([1, 2])
  })
  test('replaces a file that is already there', () => {
    const file = join(dir, 'settings.json')
    writeJsonAtomic(file, { old: true })
    writeJsonAtomic(file, { fresh: 1 })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ fresh: 1 })
  })
})

describe('rotateLog', () => {
  test('keeps the previous run’s log', () => {
    const logs = join(dir, 'logs')
    const first = rotateLog(logs)
    expect(first).toBe(join(logs, 'host.log'))
    expect(existsSync(first)).toBe(false)

    writeFileSync(first, 'run one')
    expect(rotateLog(logs)).toBe(first)
    expect(existsSync(first)).toBe(false)
    expect(readFileSync(join(logs, 'host.prev.log'), 'utf8')).toBe('run one')

    writeFileSync(first, 'run two')
    rotateLog(logs)
    expect(readFileSync(join(logs, 'host.prev.log'), 'utf8')).toBe('run two')

    rotateLog(logs)
    expect(readFileSync(join(logs, 'host.prev.log'), 'utf8')).toBe('run two')
  })
})

describe('tailLines', () => {
  test('reads the end of the log', () => {
    const file = join(dir, 'host.log')
    writeFileSync(file, 'one\ntwo\nthree\nfour\n')
    expect(tailLines(file, 2)).toBe('three\nfour')
    expect(tailLines(file, 10)).toBe('one\ntwo\nthree\nfour')
    expect(tailLines(file, 0)).toBe('')
    writeFileSync(file, 'one\r\ntwo\r\nthree')
    expect(tailLines(file, 2)).toBe('two\nthree')
    expect(tailLines(join(dir, 'missing.log'), 5)).toBe('')
  })
})
