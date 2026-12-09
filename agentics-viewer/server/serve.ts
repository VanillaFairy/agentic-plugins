// The viewer's standalone server start, run by main.ts. Wires the port, the health probe, the
// version watch and SIGINT around startApp (app-start.ts), which builds the app.

import http from 'node:http'
import net from 'node:net'
import { readFileSync, watchFile } from 'node:fs'
import { homedir } from 'node:os'
import { openBrowser } from './windows.ts'
import { readState, statePath } from './state.ts'
import { guarded, PACKAGE_VERSION } from './app.ts'
import { startApp, PACKAGE_JSON, type App } from './app-start.ts'
import { startDecision, RESTART_EXIT_CODE } from './start.ts'

// null while package.json is mid-write or otherwise unreadable.
function versionOnDisk(): string | null {
  try {
    const data = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as { version?: unknown }
    return typeof data.version === 'string' ? data.version : null
  } catch {
    return null
  }
}

function fetchHealth(port: number): Promise<unknown> {
  return fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) })
    .then((res) => res.json())
    .catch(() => null)
}

function accepts(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host, timeout: 1000 })
    const done = (open: boolean): void => {
      socket.destroy()
      resolve(open)
    }
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
    socket.once('timeout', () => done(false))
  })
}

function canBind(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = http.createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, '127.0.0.1', () => {
      probe.close(() => resolve(true))
    })
  })
}

// Windows lets 127.0.0.1 bind beside an app holding the port on 0.0.0.0 or ::, so a bind alone
// cannot tell; anything answering on either loopback also takes the port.
async function isPortFree(port: number): Promise<boolean> {
  const [v4, v6] = await Promise.all([accepts(port, '127.0.0.1'), accepts(port, '::1')])
  return !v4 && !v6 && (await canBind(port))
}

async function main(): Promise<void> {
  const stateFile = statePath(homedir())
  const { state, problem } = readState(stateFile)
  if (problem !== null) console.log(problem)
  const url = `http://127.0.0.1:${state.port}`
  // --open: also show the viewer in the default browser, whether this starts it or it already runs.
  const open = process.argv.includes('--open')

  const health = await fetchHealth(state.port)
  const portFree = await isPortFree(state.port)

  const decision = startDecision(health, portFree)
  if (decision === 'already-running') {
    console.log(`agentics viewer is already running at ${url}`)
    if (open) openBrowser(url)
    process.exit(0)
  }
  if (decision === 'port-taken') {
    console.log(`port ${state.port} is in use; set "port" in ~/.agentics-viewer/state.json`)
    process.exit(1)
  }

  let app: App
  try {
    app = await startApp()
  } catch (err) {
    console.error(String(err))
    process.exit(1)
  }
  const server = http.createServer(guarded(app.handle))
  server.listen(state.port, '127.0.0.1')
  await new Promise<void>((resolve) => server.on('listening', resolve))
  console.log(`agentics viewer ${PACKAGE_VERSION} at ${url}`)
  if (open) openBrowser(url)

  watchFile(PACKAGE_JSON, { interval: 2000 }, () => {
    const version = versionOnDisk()
    if (version === null || version === PACKAGE_VERSION) return
    console.log(`agentics viewer ${PACKAGE_VERSION} -> ${version}, restarting`)
    server.close()
    void app.close().then(() => process.exit(RESTART_EXIT_CODE))
  })

  process.on('SIGINT', () => {
    server.close()
    void app.close().then(() => process.exit(0))
  })
}

void main()
