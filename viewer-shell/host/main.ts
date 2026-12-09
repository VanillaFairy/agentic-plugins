// The host process: the shell spawns it with an IPC channel and talks to it in the messages of
// common/messages.ts. stdout and stderr are the shell's log.
import { readFileSync, watchFile } from 'node:fs'
import { join } from 'node:path'
import { RESTART_EXIT_CODE } from '../common/messages.ts'
import type { SettingProblem } from '../common/contract.ts'
import type { AppSpec, HostToShell, ShellToHost } from '../common/messages.ts'
import { createApps, errorMessage } from './apps.ts'
import type { Apps } from './apps.ts'
import { listen } from './server.ts'

const STANDALONE_PROBE_MS = 1000
const VERSION_POLL_MS = 1000
// The shell passes --prebuilt from a release: the viewers' pages are built, their sources absent.
const PREBUILT = process.argv.includes('--prebuilt')

let apps: Apps | undefined
let closing = false

function send(message: HostToShell, then?: () => void) {
  if (!process.send) return
  process.send(message, (err: Error | null) => {
    if (err) console.error(`could not send ${message.type} to the shell:`, err)
    then?.()
  })
}

// Closes every app and exits, once: a second stop, or the channel closing mid-stop, does nothing.
async function shutdown(code: number) {
  if (closing) return
  closing = true
  try {
    await apps?.closeAll()
  } catch (err) {
    console.error('closing the apps failed:', err)
  }
  process.exit(code)
}

const problem = (message: string): SettingProblem[] => [{ key: '', message }]

function whyNotReady(id: string): string {
  const status = apps?.states().find((s) => s.id === id)
  if (!status) return `${id} is not running`
  return status.state === 'failed' ? `${id} failed to start: ${status.error}` : `${id} is ${status.state}`
}

// A viewer that also runs on its own answers /api/health with its own app name.
async function probeStandalone(id: string) {
  const app = apps?.app(id)
  if (!app) return
  try {
    const res = await fetch(new URL('/api/health', app.standaloneUrl), { signal: AbortSignal.timeout(STANDALONE_PROBE_MS) })
    const body: unknown = await res.json()
    if ((body as { app?: unknown } | null)?.app === app.app) send({ type: 'standalone-running', id, url: app.standaloneUrl })
  } catch {
    // Nothing answers there, or not this viewer: it isn't running on its own.
  }
}

function readVersion(file: string): string | undefined {
  try {
    const { version } = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown }
    return typeof version === 'string' ? version : undefined
  } catch {
    return undefined // missing or half-written: counts as unchanged
  }
}

function watchVersions(specs: AppSpec[]) {
  for (const { id, dir } of specs) {
    const file = join(dir, 'package.json')
    const atStart = readVersion(file)
    watchFile(file, { interval: VERSION_POLL_MS }, () => {
      const now = readVersion(file)
      if (now === undefined || now === atStart) return
      console.log(`[${id}] version changed from ${atStart} to ${now}: restarting the host`)
      void shutdown(RESTART_EXIT_CODE)
    })
  }
}

async function start(port: number, specs: AppSpec[]) {
  if (apps) return console.error('ignoring a second start message')
  const running = createApps(specs, (update) => {
    send({ type: 'app', ...update })
    if (update.state === 'ready') void probeStandalone(update.id)
  }, PREBUILT)
  apps = running
  let boundPort: number
  try {
    boundPort = await listen(port, running)
  } catch (err) {
    console.error(`could not listen on 127.0.0.1:${port}:`, err)
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') send({ type: 'port-taken', port }, () => process.exit(1))
    else process.exit(1)
    return
  }
  send({ type: 'listening', port: boundPort })
  watchVersions(specs)
  await running.startAll()
}

function settingsGet(id: string) {
  const app = apps?.app(id)
  if (!app) return send({ type: 'settings', id, fields: null, error: whyNotReady(id) })
  try {
    send({ type: 'settings', id, fields: app.settings.fields() })
  } catch (err) {
    console.error(`[${id}] settings.fields() threw:`, err)
    send({ type: 'settings', id, fields: null, error: errorMessage(err) })
  }
}

async function settingsSave(id: string, values: Record<string, unknown>) {
  const app = apps?.app(id)
  if (!app) return send({ type: 'saved', id, problems: problem(`${id} is not running`) })
  let problems: SettingProblem[]
  try {
    problems = await app.settings.save(values)
  } catch (err) {
    console.error(`[${id}] settings.save() threw:`, err)
    return send({ type: 'saved', id, problems: problem(errorMessage(err)) })
  }
  send({ type: 'saved', id, problems })
  if (problems.length === 0) await apps?.restart(id)
}

async function handle(message: ShellToHost) {
  switch (message.type) {
    case 'start':
      return start(message.port, message.apps)
    case 'settings-get':
      return settingsGet(message.id)
    case 'settings-save':
      return settingsSave(message.id, message.values)
    case 'check-standalone':
      await Promise.all((apps?.states() ?? []).map(({ id }) => probeStandalone(id)))
      return
    case 'stop':
      return shutdown(0)
    default:
      console.error('ignoring an unknown message:', message)
  }
}

if (!process.send) {
  console.error('the host must be started with an IPC channel, as the shell does')
  process.exit(1)
}
process.on('message', (message: ShellToHost) => {
  handle(message).catch((err) => console.error(`handling ${message?.type} failed:`, err))
})
process.on('disconnect', () => void shutdown(0))
