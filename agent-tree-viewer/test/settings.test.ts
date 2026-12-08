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

  it('refuses to save when the file exists but cannot be read', () => {
    const h = home()
    mkdirSync(configPath(h), { recursive: true })
    const problems = saveSettings(h, { maxAgeDays: 4 })
    expect(problems.map(p => p.key)).toEqual(['maxAgeDays'])
    expect(problems[0]?.message).toContain(configPath(h))
    expect(existsSync(`${configPath(h)}.tmp`)).toBe(false)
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
