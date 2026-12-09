// Pure: is a loaded module, and what it returned, an app start this shell understands?
import { CONTRACT } from '../common/contract.ts'
import type { App, AppModule } from '../common/contract.ts'

export type Checked = { ok: true; app: App } | { ok: false; error: string }

export function checkModule(mod: unknown, file: string):
  { ok: true; startApp: AppModule['startApp'] } | { ok: false; error: string } {
  const startApp = typeof mod === 'object' && mod !== null ? (mod as Record<string, unknown>).startApp : undefined
  if (typeof startApp === 'function') return { ok: true, startApp: startApp as AppModule['startApp'] }
  return { ok: false, error: `${file} does not export a startApp function` }
}

export function checkApp(value: unknown, file: string): Checked {
  if (typeof value !== 'object' || value === null) {
    return { ok: false, error: `${file}: startApp() returned ${value === null ? 'null' : typeof value}, not an app` }
  }
  const v = value as Record<string, unknown>
  if (v.contract !== CONTRACT) {
    return {
      ok: false,
      error: `${file}: startApp() returned contract ${JSON.stringify(v.contract)}; this shell understands contract ${CONTRACT}`,
    }
  }
  const settings = typeof v.settings === 'object' && v.settings !== null ? v.settings as Record<string, unknown> : undefined
  const missing: string[] = []
  if (typeof v.app !== 'string') missing.push('app')
  if (typeof v.version !== 'string') missing.push('version')
  if (typeof v.standaloneUrl !== 'string') missing.push('standaloneUrl')
  if (typeof v.handle !== 'function') missing.push('handle')
  if (!settings) missing.push('settings')
  if (typeof settings?.fields !== 'function') missing.push('settings.fields')
  if (typeof settings?.save !== 'function') missing.push('settings.save')
  if (typeof v.close !== 'function') missing.push('close')
  if (missing.length) return { ok: false, error: `${file}: startApp() returned an app without ${missing.join(', ')}` }
  return { ok: true, app: value as App }
}
