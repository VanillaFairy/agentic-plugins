import type { SettingField, SettingProblem } from './contract.ts'
import type { General } from '../shell/config.ts'
import type { ShellView } from '../shell/tabs.ts'

export type ViewerSettings = {
  id: string; title: string; shown: boolean; dir: string
  state: 'installing' | 'starting' | 'ready' | 'failed' | 'host-down' | 'hidden'   // hidden: Show this tab is off, so the host doesn't run it
  version?: string; error?: string
  fields: SettingField[] | null
}
export type SettingsSnapshot = {
  general: General; viewers: ViewerSettings[]
  hostStartedAt: number | null; shellVersion: string; nodeVersion: string
}
export type SettingsChanges = {
  general?: Partial<General>
  viewers: Record<string, { shown?: boolean; dir?: string; values?: Record<string, unknown> }>
}
// ok: false: the ids in problems were not saved; every other section was. General and the
// shell-owned rows are written only when no viewer has problems, under the id 'general'.
export type SaveResult = { ok: true } | { ok: false; problems: Record<string, SettingProblem[]> }
export type ChromeState = { view: ShellView; logTail: string }   // logTail: the log's last 12 lines, for the host-down banner

export interface ShellApi {
  // chrome page
  onView(listener: (state: ChromeState) => void): void
  selectTab(id: string): void
  openSettings(): void
  startHostAgain(): void
  dismissStandalone(id: string): void
  // dialog page
  loadSettings(): Promise<SettingsSnapshot>
  pickFolder(current: string | null): Promise<string | null>
  saveSettings(changes: SettingsChanges): Promise<SaveResult>
  closeSettings(): void
  restartHost(): void
  openLog(): void
}

// exposed as window.shell by the preload
declare global {
  interface Window { shell: ShellApi }
}
