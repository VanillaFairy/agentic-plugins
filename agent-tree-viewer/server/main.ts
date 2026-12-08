// Starts the viewer on its own port: reads the config, starts the app, serves it behind the host
// guard, and with --open shows it in the default browser. When the viewer already runs on the
// port, only opens it.

import http from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { APP_NAME, guarded } from './app.ts'
import { startApp, type App } from './app-start.ts'
import { configPath, readConfig } from './config.ts'

function health(port: number): Promise<unknown> {
  return fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) })
    .then(res => res.json())
    .catch(() => null)
}

function portFree(port: number): Promise<boolean> {
  return new Promise(done => {
    const probe = http.createServer()
    probe.once('error', () => done(false))
    probe.listen(port, '127.0.0.1', () => probe.close(() => done(true)))
  })
}

function openBrowser(url: string): void {
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  spawn(cmd, args, { detached: true, stdio: 'ignore' })
    .on('error', err => console.error('could not open the browser', err))
    .unref()
}

async function main(): Promise<void> {
  const { config, problem } = readConfig(homedir(), process.argv.slice(2))
  if (problem !== undefined) console.log(`${configPath(homedir())}: ${problem}`)
  const url = `http://127.0.0.1:${config.port}`
  const open = process.argv.includes('--open')

  const running = await health(config.port)
  if (typeof running === 'object' && running !== null && (running as Record<string, unknown>).app === APP_NAME) {
    console.log(`agent tree viewer is already running at ${url}`)
    if (open) openBrowser(url)
    return
  }
  if (!(await portFree(config.port))) {
    console.log(`port ${config.port} is in use. Pass --port <n>, or set "port" in ${configPath(homedir())}`)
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
  server.listen(config.port, '127.0.0.1')
  await once(server, 'listening')
  console.log(`agent tree viewer ${app.version} at ${url}`)
  if (open) openBrowser(url)

  process.on('SIGINT', () => {
    server.close()
    void app.close().then(() => process.exit(0))
  })
}

void main()
