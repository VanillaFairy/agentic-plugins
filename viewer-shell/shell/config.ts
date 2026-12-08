import { resolve } from 'node:path'

export type Theme = 'system' | 'light' | 'dark'
export type General = { theme: Theme; openAtLogin: boolean; reopenPages: boolean; port: number }
export const DEFAULT_GENERAL: General = { theme: 'system', openAtLogin: false, reopenPages: true, port: 5180 }
export type ViewerOverride = { shown?: boolean; dir?: string }
export type ShellSettings = { general: General; viewers: Record<string, ViewerOverride> }
export type Viewer = { id: string; title: string; dir: string; shown: boolean }   // dir absolute
export type Merged = { general: General; viewers: Viewer[]; settings: ShellSettings; notes: string[] }

type Listed = { id: string; title: string; dir: string }
type Result<T> = { ok: true; value: T } | { ok: false; error: string }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v !== ''
const parse = (text: string, file: string): Result<unknown> => {
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch (e) {
    return { ok: false, error: `${file} is not valid JSON: ${(e as Error).message}` }
  }
}

function readViewerList(text: string): Result<Listed[]> {
  const parsed = parse(text, 'viewers.json')
  if (!parsed.ok) return parsed
  const root = parsed.value
  if (!isObject(root) || !Array.isArray(root.viewers)) return { ok: false, error: 'viewers.json must hold { "viewers": [ … ] }' }
  if (root.viewers.length === 0) return { ok: false, error: 'viewers.json lists no viewers' }
  const list: Listed[] = []
  for (const [index, entry] of root.viewers.entries()) {
    const n = index + 1
    if (!isObject(entry) || typeof entry.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(entry.id)) {
      return { ok: false, error: `viewers.json: entry ${n} needs an "id" of lower-case letters, digits and dashes` }
    }
    const { id, title, dir } = entry
    if (!isText(title)) return { ok: false, error: `viewers.json: entry ${n} ("${id}") needs a "title"` }
    if (!isText(dir)) return { ok: false, error: `viewers.json: entry ${n} ("${id}") needs a "dir"` }
    if (list.some((l) => l.id === id)) return { ok: false, error: `viewers.json: "${id}" appears twice` }
    list.push({ id, title, dir })
  }
  return { ok: true, value: list }
}

function readGeneral(raw: unknown): Result<General> {
  if (raw === undefined) return { ok: true, value: { ...DEFAULT_GENERAL } }
  if (!isObject(raw)) return { ok: false, error: 'settings.json: "general" must be an object' }
  const g: General = { ...DEFAULT_GENERAL }
  if ('theme' in raw) {
    if (raw.theme !== 'system' && raw.theme !== 'light' && raw.theme !== 'dark') {
      return { ok: false, error: 'settings.json: "general.theme" must be "system", "light" or "dark"' }
    }
    g.theme = raw.theme
  }
  for (const key of ['openAtLogin', 'reopenPages'] as const) {
    if (key in raw) {
      if (typeof raw[key] !== 'boolean') return { ok: false, error: `settings.json: "general.${key}" must be true or false` }
      g[key] = raw[key]
    }
  }
  if ('port' in raw) {
    const p = raw.port
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 1 || p > 65535) {
      return { ok: false, error: 'settings.json: "general.port" must be a whole number from 1 to 65535' }
    }
    g.port = p
  }
  return { ok: true, value: g }
}

function readOverrides(raw: unknown, listed: Listed[]): Result<{ kept: Record<string, ViewerOverride>; notes: string[] }> {
  const kept: Record<string, ViewerOverride> = {}
  const notes: string[] = []
  if (raw === undefined) return { ok: true, value: { kept, notes } }
  if (!isObject(raw)) return { ok: false, error: 'settings.json: "viewers" must be an object' }
  for (const [id, o] of Object.entries(raw)) {
    if (!listed.some((l) => l.id === id)) {
      notes.push(`settings.json: dropped settings for "${id}", which viewers.json does not list`)
      continue
    }
    if (!isObject(o)) return { ok: false, error: `settings.json: "viewers.${id}" must be an object` }
    const keep: ViewerOverride = {}
    if ('shown' in o) {
      if (typeof o.shown !== 'boolean') return { ok: false, error: `settings.json: "viewers.${id}.shown" must be true or false` }
      keep.shown = o.shown
    }
    if ('dir' in o) {
      if (!isText(o.dir)) return { ok: false, error: `settings.json: "viewers.${id}.dir" must be a folder path` }
      keep.dir = o.dir
    }
    kept[id] = keep
  }
  return { ok: true, value: { kept, notes } }
}

export function mergeConfig(viewersText: string, settingsText: string | undefined, shellDir: string): { ok: true; config: Merged } | { ok: false; error: string } {
  const list = readViewerList(viewersText)
  if (!list.ok) return list

  let rawSettings: Record<string, unknown> = {}
  if (settingsText !== undefined) {
    const parsed = parse(settingsText, 'settings.json')
    if (!parsed.ok) return parsed
    if (!isObject(parsed.value)) return { ok: false, error: 'settings.json must hold an object' }
    rawSettings = parsed.value
  }
  const general = readGeneral(rawSettings.general)
  if (!general.ok) return general
  const overrides = readOverrides(rawSettings.viewers, list.value)
  if (!overrides.ok) return overrides

  const { kept, notes } = overrides.value
  const viewers: Viewer[] = list.value.map((entry) => ({
    id: entry.id,
    title: entry.title,
    shown: kept[entry.id]?.shown ?? true,
    dir: resolve(shellDir, kept[entry.id]?.dir ?? entry.dir),
  }))
  return { ok: true, config: { general: general.value, viewers, settings: { general: general.value, viewers: kept }, notes } }
}
