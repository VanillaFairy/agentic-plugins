import type { SettingField, SettingProblem } from './contract.ts'

export type AppStateName = 'installing' | 'starting' | 'ready' | 'failed'
export type AppSpec = { id: string; dir: string }   // dir is absolute

export type ShellToHost =
  | { type: 'start'; port: number; apps: AppSpec[] }
  | { type: 'settings-get'; id: string }
  | { type: 'settings-save'; id: string; values: Record<string, unknown> }
  | { type: 'check-standalone' }
  | { type: 'stop' }

export type HostToShell =
  | { type: 'listening'; port: number }
  | { type: 'port-taken'; port: number }
  | { type: 'app'; id: string; state: AppStateName; version?: string; error?: string }
  | { type: 'standalone-running'; id: string; url: string }
  | { type: 'settings'; id: string; fields: SettingField[] | null; error?: string }
  | { type: 'saved'; id: string; problems: SettingProblem[] }

export const RESTART_EXIT_CODE = 75
