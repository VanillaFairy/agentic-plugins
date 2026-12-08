// The viewer's app start: everything serve.ts did except own a port. The viewer shell loads this
// file and serves `handle` itself; serve.ts is the standalone server start around it.

import type http from 'node:http'
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { realClock } from './clock.ts'
import { installedAgenticsPath, locateAgentics } from './agentics.ts'
import { showToast, pickFolder } from './windows.ts'
import { readState, statePath } from './state.ts'
import { createApp, PACKAGE_VERSION } from './app.ts'
import { needsBuild } from './start.ts'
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

const HERE = fileURLToPath(new URL('.', import.meta.url))
export const VIEWER_ROOT = join(HERE, '..')
export const PACKAGE_JSON = join(VIEWER_ROOT, 'package.json')

function newestMtimeUnder(dir: string): number {
  let newest = 0
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile()) {
        const mtime = statSync(full).mtimeMs
        if (mtime > newest) newest = mtime
      }
    }
  }
  walk(dir)
  return newest
}

function runViteBuild(): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile('npx', ['vite', 'build'], { cwd: VIEWER_ROOT, shell: true }, (err, stdout, stderr) => {
      const code = err === null ? 0 : typeof err.code === 'number' ? err.code : 1
      resolve({ code, output: stdout + stderr })
    })
  })
}

export async function startApp(options: StartOptions = {}): Promise<App> {
  const home = options.home ?? homedir()
  const stateFile = statePath(home)
  const { state } = readState(stateFile)

  if (options.build !== false) {
    // The bundle inlines package.json's version, so a bump alone makes dist stale.
    const newestSource = Math.max(
      newestMtimeUnder(join(VIEWER_ROOT, 'web')),
      statSync(PACKAGE_JSON).mtimeMs,
    )
    const distIndex = join(VIEWER_ROOT, 'dist', 'index.html')
    const distIndexMtime = existsSync(distIndex) ? statSync(distIndex).mtimeMs : null
    if (needsBuild(newestSource, distIndexMtime)) {
      const { code, output } = await runViteBuild()
      if (code !== 0) throw new Error(output)
    }
  }

  const installedPlugins = join(home, '.claude', 'plugins', 'installed_plugins.json')
  const app = createApp({
    stateFile,
    distDir: join(VIEWER_ROOT, 'dist'),
    clock: realClock,
    locate: () => locateAgentics({ override: state.agentics_path, installedPlugins }),
    installedAgentics: () => installedAgenticsPath(installedPlugins),
    toast: showToast,
    pickFolder,
    log: console.log,
  })

  return {
    contract: CONTRACT,
    app: 'agentics-viewer',
    version: PACKAGE_VERSION,
    standaloneUrl: `http://127.0.0.1:${state.port}`,
    handle: app.handle,
    settings: app.settings,
    close: app.close,
  }
}
