// The viewer's app start: everything a start does except own a port. The viewer shell loads this
// file; server/main.ts serves it standalone.

import type http from 'node:http'
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_NAME, PACKAGE_VERSION, createApp } from './app.ts'
import { readConfig } from './config.ts'
import { Listing } from './listing.ts'
import { saveSettings, settingFields } from './settings.ts'
import type { SettingField, SettingProblem } from './settings.ts'

export type { SettingField, SettingProblem } from './settings.ts'

export const CONTRACT = 1

export interface StartOptions {
  home?: string    // folder that holds the viewer's settings folder; os.homedir() when left out
  build?: boolean  // rebuild dist/ when its sources are newer; true when left out
}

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

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DAY_MS = 24 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000

function newestUnder(dir: string): number {
  let newest = 0
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) newest = Math.max(newest, statSync(join(entry.parentPath, entry.name)).mtimeMs)
  }
  return newest
}

function buildIfStale(): Promise<void> {
  const built = join(ROOT, 'dist', 'index.html')
  const sources = Math.max(newestUnder(join(ROOT, 'web')), newestUnder(join(ROOT, 'shared')), statSync(join(ROOT, 'package.json')).mtimeMs)
  if (existsSync(built) && statSync(built).mtimeMs >= sources) return Promise.resolve()
  console.log('building the page…')
  return new Promise((done, fail) => {
    execFile('npx', ['vite', 'build'], { cwd: ROOT, shell: true }, (err, stdout, stderr) => {
      if (err === null) done()
      else fail(new Error(stdout + stderr))
    })
  })
}

export async function startApp(options: StartOptions = {}): Promise<App> {
  const home = options.home ?? homedir()
  const { config } = readConfig(home, [])
  if (options.build !== false) await buildIfStale()

  // A test's temp home never reads the real desktop records.
  const appData = options.home === undefined ? (process.env.APPDATA ?? join(home, 'AppData', 'Roaming')) : join(home, 'AppData', 'Roaming')
  const listing = new Listing({
    projectsDir: join(home, '.claude', 'projects'),
    desktopDir: join(appData, 'Claude', 'claude-code-sessions'),
    maxAgeMs: config.maxAgeDays * DAY_MS,
    pidDir: join(home, '.claude', 'sessions'),
  })
  const app = createApp({ distDir: join(ROOT, 'dist'), listing, staleMs: config.staleMinutes * MINUTE_MS, now: Date.now })
  return {
    contract: CONTRACT,
    app: APP_NAME,
    version: PACKAGE_VERSION,
    standaloneUrl: `http://127.0.0.1:${config.port}`,
    handle: app.handle,
    settings: {
      fields: () => settingFields(readConfig(home, []).config),
      save: async values => saveSettings(home, values),
    },
    close: async () => {
      await app.close()
      await listing.close()
    },
  }
}
