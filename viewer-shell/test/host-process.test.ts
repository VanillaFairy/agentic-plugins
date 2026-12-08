import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HostProcess } from '../shell/host-process.ts'
import type { HostToShell, ShellToHost } from '../common/messages.ts'

const FAKE = join(import.meta.dirname, 'fake-host.ts')
const START: Extract<ShellToHost, { type: 'start' }> = { type: 'start', port: 4321, apps: [] }

let dir: string
let hosts: HostProcess[] = []
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'host-process-')) })
afterEach(async () => {
  for (const h of hosts) await h.stop()
  hosts = []
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

type Exit = { code: number | null; stopped: boolean }
function make(mode: string, extra: { stopTimeoutMs?: number; command?: string } = {}) {
  const messages: HostToShell[] = []
  const exits: Exit[] = []
  const logFile = join(dir, 'host.log')
  const host = new HostProcess({
    command: extra.command ?? process.execPath,
    args: [FAKE, mode],
    cwd: dir,
    logFile,
    onMessage: (m) => messages.push(m),
    onExit: (code, stopped) => exits.push({ code, stopped }),
    ...('stopTimeoutMs' in extra ? { stopTimeoutMs: extra.stopTimeoutMs } : {}),
  })
  hosts.push(host)
  return { host, messages, exits, logFile }
}

async function waitFor(check: () => boolean, ms = 5000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting')
    await new Promise((r) => setTimeout(r, 25))
  }
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '')
const isGone = (pid: number) => { try { process.kill(pid, 0); return false } catch { return true } }

describe('HostProcess', () => {
  test('sends start once spawned and passes the host’s messages on', async () => {
    const { host, messages } = make('obedient')
    host.start(START)
    await waitFor(() => messages.length > 0)
    expect(messages).toEqual([{ type: 'listening', port: 4321 }])
  })

  test('writes the host’s output to the log', async () => {
    const { host, logFile } = make('obedient')
    host.start(START)
    await waitFor(() => read(logFile).includes('out line') && read(logFile).includes('err line'))
  })

  test('stop asks the host to stop and waits for it', async () => {
    const { host, messages, exits } = make('obedient')
    host.start(START)
    await waitFor(() => messages.length > 0)
    await host.stop()
    expect(exits).toEqual([{ code: 0, stopped: true }])
    await pause(200)
    expect(exits).toHaveLength(1)
  })

  test('stop kills a host that does not stop in time', async () => {
    const { host, exits, logFile } = make('stubborn', { stopTimeoutMs: 300 })
    host.start(START)
    await waitFor(() => read(logFile).includes('grandchild'))
    await host.stop()
    expect(host.running).toBe(false)
    expect(exits).toHaveLength(1)
    expect(exits[0].stopped).toBe(true)
    await pause(200)
    expect(exits).toHaveLength(1)
  })

  test('stop kills the host’s own children too', async () => {
    const { host, logFile } = make('stubborn', { stopTimeoutMs: 300 })
    host.start(START)
    await waitFor(() => /grandchild \d+/.test(read(logFile)))
    const pid = Number(/grandchild (\d+)/.exec(read(logFile))![1])
    expect(isGone(pid)).toBe(false)
    try {
      await host.stop()
      await waitFor(() => isGone(pid))
    } finally {
      if (!isGone(pid)) process.kill(pid, 'SIGKILL') // the grandchild is detached: only the tree kill reaches it
    }
  })

  test('an exit nobody asked for is reported once', async () => {
    const { host, exits } = make('crash')
    host.start(START)
    await waitFor(() => exits.length > 0)
    await pause(200)
    expect(exits).toEqual([{ code: 3, stopped: false }])
  })

  test('a host that cannot start is reported once', async () => {
    const { host, exits, logFile } = make('obedient', { command: 'no-such-command-for-viewer-shell' })
    host.start(START)
    await waitFor(() => exits.length > 0)
    await pause(200)
    expect(exits).toEqual([{ code: null, stopped: false }])
    expect(host.running).toBe(false)
    await waitFor(() => read(logFile).includes('no-such-command-for-viewer-shell'))
  })

  test('stop right after a host that cannot start resolves', async () => {
    const { host, exits } = make('obedient', { command: 'no-such-command-for-viewer-shell', stopTimeoutMs: 300 })
    host.start(START)
    const settled = await Promise.race([host.stop().then(() => 'resolved'), pause(2000).then(() => 'pending')])
    expect(settled).toBe('resolved')
    expect(exits).toEqual([{ code: null, stopped: true }])
  })

  test('send is dropped when the host is not running', async () => {
    const { host, exits } = make('crash')
    expect(() => host.send({ type: 'check-standalone' })).not.toThrow()
    host.start(START)
    await waitFor(() => exits.length > 0)
    expect(() => host.send({ type: 'check-standalone' })).not.toThrow()
  })

  test('starting twice is refused', async () => {
    const { host } = make('obedient')
    host.start(START)
    expect(() => host.start(START)).toThrow('The host is already running')
  })

  test('stopping twice stops once', async () => {
    const { host, exits } = make('stubborn', { stopTimeoutMs: 300 })
    host.start(START)
    const first = host.stop()
    const second = host.stop()
    expect(second).toBe(first)
    await first
    await pause(200)
    expect(exits).toHaveLength(1)
  })

  test('running follows the host process', async () => {
    const { host, messages } = make('obedient')
    expect(host.running).toBe(false)
    host.start(START)
    expect(host.running).toBe(true)
    await waitFor(() => messages.length > 0)
    await host.stop()
    expect(host.running).toBe(false)
  })

  test('stop waits five seconds by default', async () => {
    const { host, logFile } = make('stubborn')
    host.start(START)
    await waitFor(() => read(logFile).includes('grandchild'))
    const began = Date.now()
    await host.stop()
    const took = Date.now() - began
    expect(took).toBeGreaterThan(4500)
    expect(took).toBeLessThan(8000)
  }, 15000)
})
