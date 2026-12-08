// Spawns the host, keeps its output in a log, and never leaves it running: stop() asks, waits, then
// kills the whole process tree. Node only, so vitest can run it without Electron.
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import type { HostToShell, ShellToHost } from '../common/messages.ts'

export type HostProcessOptions = {
  command: string
  args: string[]
  cwd: string
  logFile: string
  onMessage: (m: HostToShell) => void
  onExit: (code: number | null, stopped: boolean) => void
  stopTimeoutMs?: number
}

type Run = { child: ChildProcess; ended: boolean; stopped: boolean; done: Promise<void>; stopping?: Promise<void> }

export class HostProcess {
  private readonly options: HostProcessOptions
  private run: Run | undefined

  constructor(options: HostProcessOptions) {
    this.options = options
  }

  get running(): boolean {
    return this.run !== undefined && !this.run.ended
  }

  start(message: Extract<ShellToHost, { type: 'start' }>): void {
    if (this.running) throw new Error('The host is already running')
    const { command, args, cwd, logFile, onMessage, onExit } = this.options
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true })
    let markDone = () => {}
    const done = new Promise<void>((resolve) => { markDone = resolve })
    const run: Run = { child, ended: false, stopped: false, done }
    this.run = run

    const log = createWriteStream(logFile, { flags: 'a' })
    log.on('error', () => {}) // a log that cannot be written must not take the shell down
    child.stdout?.pipe(log, { end: false })
    child.stderr?.pipe(log, { end: false })
    child.on('close', () => log.end())

    const finish = (code: number | null) => {
      if (run.ended) return
      run.ended = true
      markDone() // stop() continues after this tick, so after onExit even if onExit throws
      onExit(code, run.stopped)
    }
    child.on('message', (m) => onMessage(m as HostToShell))
    child.on('exit', (code) => finish(code))
    child.on('error', (err) => {
      if (child.pid !== undefined) return // a failed send or kill: the process itself is still there
      log.end(`Could not start ${command}: ${err.message}\n`)
      finish(null)
    })
    child.send(message, () => {})
  }

  send(message: ShellToHost): void {
    const run = this.run
    if (!run || run.ended || !run.child.connected) return
    run.child.send(message, () => {})
  }

  stop(): Promise<void> {
    const run = this.run
    if (!run || run.ended) return Promise.resolve()
    if (run.stopping) return run.stopping
    run.stopped = true
    run.stopping = new Promise<void>((resolve) => {
      const timer = setTimeout(() => killTree(run.child), this.options.stopTimeoutMs ?? 5000)
      void run.done.then(() => {
        clearTimeout(timer)
        resolve()
      })
      this.send({ type: 'stop' })
    })
    return run.stopping
  }
}

function killTree(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid !== undefined) {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, (err) => {
      if (err) child.kill('SIGKILL')
    })
  } else {
    child.kill('SIGKILL')
  }
}
