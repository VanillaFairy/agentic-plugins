// The host's copy of the app start contract. The viewers declare the same types themselves.
import type http from 'node:http'

export const CONTRACT = 1
export type AppModule = { startApp: (options?: object) => Promise<unknown> }

export type SettingField = { key: string; group: string; label: string; hint?: string } & (
  | { kind: 'number'; value: number; unit?: string; min?: number; max?: number }
  | { kind: 'folder'; value: string | null; emptyLabel?: string; emptyHint?: string }
  | { kind: 'folders'; value: string[]; canAdd: boolean }
)
export type SettingProblem = { key: string; message: string }

export interface App {
  contract: 1
  app: string            // the same name /api/health reports
  version: string        // package.json's version
  standaloneUrl: string  // `http://127.0.0.1:${port from the viewer's own settings}`
  handle(req: http.IncomingMessage, res: http.ServerResponse): void  // no Host check inside
  settings: {
    fields(): SettingField[]
    save(values: Record<string, unknown>): Promise<SettingProblem[]>  // [] means saved
  }
  close(): Promise<void>
}
