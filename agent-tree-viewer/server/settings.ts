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

function readObject(file: string): Record<string, unknown> | 'absent' | 'malformed' | 'unreadable' {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'unreadable'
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
  if (current === 'unreadable') {
    return Object.keys(values).map(key => ({ key, message: `${file} could not be read. Close whatever is using it, then save again.` }))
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
