// One slot per viewer: install if needed, import its app start, start it, and keep the app it
// returned. Slots run independently; every state change goes to `onUpdate`.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { App, AppModule } from '../common/contract.ts'
import type { AppSpec, AppStateName } from '../common/messages.ts'
import { checkApp, checkModule } from './boundary.ts'

export type AppUpdate = { id: string; state: AppStateName; version?: string; error?: string }
export type AppStatus = { id: string; state: AppStateName; error?: string }

export type Apps = {
  states(): AppStatus[]               // every app, in the order given
  app(id: string): App | undefined    // defined only while the app is ready
  startAll(): Promise<void>           // resolves once every slot is ready or failed; never rejects
  restart(id: string): Promise<void>  // close and start a ready app again; does nothing for another
  closeAll(): Promise<void>           // close every ready app; never rejects
}

type Slot = {
  spec: AppSpec
  file: string                        // the viewer's server/app-start.ts
  state: AppStateName
  error?: string
  app?: App                           // set exactly while state is 'ready'
  startApp?: AppModule['startApp']    // from the first successful import
}

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err))

function install(dir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('npm', ['install'], { cwd: dir, shell: true, windowsHide: true })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.on('error', reject)
    child.on('close', (code, signal) => {
      if (code === 0) return resolve()
      const tail = output.trimEnd().split(/\r?\n/).slice(-20).join('\n')
      reject(new Error(`npm install in ${dir} ended with ${code ?? signal}:\n${tail}`))
    })
  })
}

async function closeApp(id: string, app: App): Promise<void> {
  try {
    await app.close()
  } catch (err) {
    console.error(`[${id}] close() threw:`, err)
  }
}

// prebuilt: the viewers come from a release, with their pages built and nothing to install, and
// neither npm nor their sources at hand. Skip the install and tell each app start not to build.
export function createApps(specs: AppSpec[], onUpdate: (update: AppUpdate) => void, prebuilt = false): Apps {
  const slots: Slot[] = specs.map((spec) => ({ spec, file: join(spec.dir, 'server', 'app-start.ts'), state: 'starting' }))

  function update(slot: Slot, state: AppStateName, result: { app?: App; error?: string } = {}) {
    slot.state = state
    slot.app = result.app
    slot.error = result.error
    onUpdate({
      id: slot.spec.id,
      state,
      ...(result.app ? { version: result.app.version } : {}),
      ...(result.error !== undefined ? { error: result.error } : {}),
    })
  }

  function fail(slot: Slot, err: unknown) {
    console.error(`[${slot.spec.id}] failed:`, err)
    update(slot, 'failed', { error: errorMessage(err) })
  }

  // The state is already 'starting'. Throws when the app can't start or isn't an app.
  async function launch(slot: Slot, startApp: AppModule['startApp']) {
    const checked = checkApp(await startApp(prebuilt ? { build: false } : {}), slot.file)
    if (!checked.ok) throw new Error(checked.error)
    update(slot, 'ready', { app: checked.app })
  }

  async function run(slot: Slot) {
    const { dir } = slot.spec
    try {
      if (!prebuilt && !existsSync(join(dir, 'node_modules'))) {
        update(slot, 'installing')
        await install(dir)
      }
      const mod: unknown = await import(pathToFileURL(slot.file).href)
      const checked = checkModule(mod, slot.file)
      if (!checked.ok) throw new Error(checked.error)
      slot.startApp = checked.startApp
      update(slot, 'starting')
      await launch(slot, checked.startApp)
    } catch (err) {
      fail(slot, err)
    }
  }

  return {
    states: () => slots.map(({ spec, state, error }) => ({ id: spec.id, state, ...(error !== undefined ? { error } : {}) })),
    app: (id) => slots.find((slot) => slot.spec.id === id)?.app,
    startAll: async () => { await Promise.all(slots.map(run)) },
    async restart(id) {
      const slot = slots.find((s) => s.spec.id === id)
      const { app, startApp } = slot ?? {}
      if (!slot || !app || !startApp) return
      // Leaving 'ready' first: a second restart finds no app, and requests get the not-ready page.
      update(slot, 'starting')
      await closeApp(id, app)
      try {
        await launch(slot, startApp)
      } catch (err) {
        fail(slot, err)
      }
    },
    async closeAll() {
      await Promise.all(slots.map(({ spec, app }) => (app ? closeApp(spec.id, app) : undefined)))
    },
  }
}
