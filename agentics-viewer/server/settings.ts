// The settings the shell's dialog shows for agentics, and the rules for changing them. Pure:
// whether a path is a folder or an agentics plugin comes in as `checks`.
import type { ViewerState } from './state.ts'

export type SettingField = { key: string; group: string; label: string; hint?: string } & (
  | { kind: 'number'; value: number; unit?: string; min?: number; max?: number }
  | { kind: 'folder'; value: string | null; emptyLabel?: string; emptyHint?: string }
  | { kind: 'folders'; value: string[]; canAdd: boolean }
)
export type SettingProblem = { key: string; message: string }
export type FolderChecks = { isFolder(path: string): boolean; isAgentics(path: string): boolean }

export function settingFields(state: ViewerState, installedPath: string | null): SettingField[] {
  const finding = 'Finding projects'
  return [
    {
      key: 'roots', group: finding, kind: 'folders', canAdd: true, value: state.roots,
      label: 'Look for projects in these folders',
      hint: 'A folder counts as a project when it holds agentics work.',
    },
    {
      key: 'depth', group: finding, kind: 'number', min: 1, value: state.depth,
      label: 'Search this many folders deep',
      hint: 'Deeper finds more projects and takes longer.',
    },
    { key: 'recent', group: finding, kind: 'folders', canAdd: false, value: state.recent, label: 'Recent projects' },
    {
      key: 'agentics_path', group: 'Agentics plugin', kind: 'folder', value: state.agentics_path,
      label: 'Use a folder I pick',
      hint: "For a checkout of the plugin you're working on.",
      emptyLabel: 'Use the installed plugin',
      emptyHint: installedPath ?? 'No installed plugin found',
    },
    {
      key: 'port', group: 'When started on its own', kind: 'number', min: 1, max: 65535, value: state.port,
      label: 'Port',
      hint: "Used when you run start.bat in the viewer's folder. Inside this window it shares the server's port.",
    },
  ]
}

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')
const isWhole = (v: unknown, min: number, max = Infinity): boolean =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

type Check = (value: unknown, state: ViewerState, checks: FolderChecks) => string | undefined

const rules: Record<string, Check> = {
  roots(value, _state, checks) {
    if (!isStrings(value)) return 'Enter a list of folders.'
    if (value.length === 0) return 'Add at least one folder.'
    const missing = value.find(p => !checks.isFolder(p))
    return missing === undefined ? undefined : `No folder at ${missing}.`
  },
  depth: value => (isWhole(value, 1) ? undefined : 'Enter a whole number, 1 or more.'),
  recent(value, state) {
    if (!isStrings(value)) return 'Enter a list of folders.'
    return value.every(p => state.recent.includes(p)) ? undefined : 'Recent projects can only be removed here.'
  },
  agentics_path(value, _state, checks) {
    if (value === null) return undefined
    if (typeof value !== 'string') return 'Pick a folder or use the installed plugin.'
    return checks.isAgentics(value) ? undefined : `No agentics plugin at ${value}: it has no lib/status.mjs.`
  },
  port: value => (isWhole(value, 1, 65535) ? undefined : 'Enter a port from 1 to 65535.'),
}

export function applySettings(
  state: ViewerState,
  values: Record<string, unknown>,
  checks: FolderChecks,
): { state: ViewerState; problems: SettingProblem[] } {
  const problems: SettingProblem[] = []
  for (const [key, value] of Object.entries(values)) {
    const rule = Object.hasOwn(rules, key) ? rules[key] : undefined
    const message = rule ? rule(value, state, checks) : 'Unknown setting'
    if (message !== undefined) problems.push({ key, message })
  }
  if (problems.length > 0) return { state, problems }
  const applied: Record<string, unknown> = { ...values }
  if ('recent' in values) applied.recent = state.recent.filter(p => (values.recent as string[]).includes(p))
  return { state: { ...state, ...applied }, problems: [] }
}
