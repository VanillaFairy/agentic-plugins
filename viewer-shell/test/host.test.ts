// The real host (node host/main.ts, spawned with an IPC channel as the shell does) against three
// fake app folders. Spec §5 is the behaviour under test.
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, onTestFailed, test } from 'vitest'
import { RESTART_EXIT_CODE } from '../common/messages.ts'
import type { AppSpec, HostToShell, ShellToHost } from '../common/messages.ts'

const VIEWER_SHELL = join(import.meta.dirname, '..')
const HOST_MAIN = join(VIEWER_SHELL, 'host', 'main.ts')
const FIXTURES = join(import.meta.dirname, 'fixtures')
const FIXTURE_IDS = ['good', 'broken', 'throwing']
const LIMIT = { timeout: 30_000 }

type Msg = HostToShell
type Exit = { code: number | null; signal: NodeJS.Signals | null }

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

// Type guards over host messages, so next() can say what it waited for and hand back the message.
const guard = <K extends Msg['type']>(type: K, also: (m: Extract<Msg, { type: K }>) => boolean = () => true) =>
  (m: Msg): m is Extract<Msg, { type: K }> => m.type === type && also(m as Extract<Msg, { type: K }>)
const appIs = (id: string, state?: 'installing' | 'starting' | 'ready' | 'failed') =>
  guard('app', (m) => m.id === id && (state === undefined || m.state === state))
const settled = (id: string) => guard('app', (m) => m.id === id && (m.state === 'ready' || m.state === 'failed'))

class Host {
  readonly child: ChildProcess
  readonly messages: Msg[] = []
  readonly exited: Promise<Exit>
  output = ''
  hasExited = false
  private channelClosed = false
  private watchers = new Set<() => void>()

  constructor(env: Record<string, string>, args: string[]) {
    const base: Record<string, string | undefined> = { ...process.env }
    delete base.FAKE_STANDALONE_URL
    this.child = spawn(process.execPath, [HOST_MAIN, ...args], {
      cwd: VIEWER_SHELL,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: { ...base, ...env },
    })
    this.child.stdout?.on('data', (d) => { this.output += d })
    this.child.stderr?.on('data', (d) => { this.output += d })
    this.child.on('error', (e) => { this.output += `child error: ${e}\n` })
    this.child.on('message', (m) => { this.messages.push(m as Msg); this.notify() })
    // The channel is read to its end before 'disconnect', but give a last message a moment anyway.
    this.child.on('disconnect', () => setTimeout(() => { this.channelClosed = true; this.notify() }, 50))
    this.exited = new Promise((resolve) => {
      this.child.once('exit', (code, signal) => { this.hasExited = true; resolve({ code, signal }) })
    })
    onTestFailed(() => {
      console.log(`--- host stdout/stderr ---\n${this.output}\n--- host messages ---\n${JSON.stringify(this.messages, null, 1)}`)
    })
  }

  private notify() { for (const w of [...this.watchers]) w() }

  send(m: ShellToHost) {
    this.child.send(m, (err) => { if (err) this.output += `send failed: ${err.message}\n` })
  }

  // First message, past or future, at index `from` or later, that matches. Rejects on timeout or when
  // the host's channel closes first, naming what it waited for.
  next<T extends Msg>(what: string, match: (m: Msg) => m is T, timeoutMs = 10_000, from = 0): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined
      const finish = (act: () => void) => {
        this.watchers.delete(check)
        if (timer) clearTimeout(timer)
        act()
      }
      const check = () => {
        const found = this.messages.slice(from).find(match)
        if (found) finish(() => resolve(found))
        else if (this.channelClosed) {
          finish(() => reject(new Error(`the host's channel closed while waiting for ${what}; messages so far: ${JSON.stringify(this.messages)}`)))
        }
      }
      timer = setTimeout(() => {
        finish(() => reject(new Error(`timed out after ${timeoutMs} ms waiting for ${what}; messages so far: ${JSON.stringify(this.messages)}`)))
      }, timeoutMs)
      this.watchers.add(check)
      check()
    })
  }

  async exitWithin(ms: number, what: string): Promise<Exit> {
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`the host did not exit within ${ms} ms: ${what}`)), ms)
    })
    try {
      return await Promise.race([this.exited, timeout])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  appMessages(id: string, from = 0) {
    return this.messages.slice(from).filter(guard('app', (m) => m.id === id))
  }
}

const cleanups: Array<() => void | Promise<void>> = []
afterEach(async () => {
  const todo = cleanups.splice(0).reverse()
  for (const c of todo) await c()
})

function spawnHost(env: Record<string, string> = {}, args: string[] = []): Host {
  const host = new Host(env, args)
  cleanups.push(async () => {
    if (host.hasExited) return
    host.child.kill()
    await host.exitWithin(5_000, 'after kill').catch(() => {})
  })
  return host
}

type Prepared = { tmp: string; appsDir: string; dir: (id: string) => string }

// A temp copy of the fixtures; every app gets a node_modules folder so the host skips npm install.
function prepare(withoutModules: string[] = []): Prepared {
  const tmp = mkdtempSync(join(tmpdir(), 'viewer-shell-host-'))
  cleanups.push(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  const appsDir = join(tmp, 'apps')
  cpSync(FIXTURES, appsDir, { recursive: true })
  for (const id of FIXTURE_IDS) {
    if (!withoutModules.includes(id)) mkdirSync(join(appsDir, id, 'node_modules'))
  }
  return { tmp, appsDir, dir: (id) => join(appsDir, id) }
}

type Launched = Prepared & { host: Host; port: number }

async function launch(prep: Prepared, opts: { env?: Record<string, string>; extraApps?: AppSpec[]; args?: string[] } = {}): Promise<Launched> {
  const host = spawnHost(opts.env, opts.args)
  const apps: AppSpec[] = [...FIXTURE_IDS.map((id) => ({ id, dir: prep.dir(id) })), ...(opts.extraApps ?? [])]
  host.send({ type: 'start', port: 0, apps })
  const listening = await host.next('{ type: listening }', guard('listening'))
  return { ...prep, host, port: listening.port }
}

const startHost = (opts: { env?: Record<string, string>; withoutModules?: string[] } = {}) =>
  launch(prepare(opts.withoutModules), { env: opts.env })

// Waits until the three fixture apps are each ready or failed.
async function allSettled(host: Host) {
  for (const id of FIXTURE_IDS) await host.next(`${id} ready or failed`, settled(id))
}

type Reply = { status: number; body: string; json: <T = Record<string, unknown>>() => T }

// fetch can't set Host, so requests go through http.request with an explicit Host header.
function get(port: number, site: string, path = '/', headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path, method: 'GET', agent: false, headers: { host: `${site}:${port}`, ...headers } },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8')
          resolve({ status: res.statusCode ?? 0, body, json: <T,>() => JSON.parse(body) as T })
        })
      },
    )
    req.setTimeout(10_000, () => req.destroy(new Error(`GET ${site}:${port}${path} timed out`)))
    req.on('error', reject)
    req.end()
  })
}

async function waitFor(what: string, cond: () => boolean, ms = 5_000) {
  const until = Date.now() + ms
  while (!cond()) {
    if (Date.now() > until) throw new Error(`timed out after ${ms} ms waiting for ${what}`)
    await sleep(50)
  }
}

// A test server on port 0; returns its port and the "METHOD url" lines it saw.
async function serve(handler: http.RequestListener): Promise<{ port: number; seen: string[] }> {
  const seen: string[] = []
  const server = http.createServer((req, res) => { seen.push(`${req.method} ${req.url}`); handler(req, res) })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanups.push(() => { server.closeAllConnections(); return new Promise<void>((resolve) => server.close(() => resolve())) })
  return { port: (server.address() as net.AddressInfo).port, seen }
}

const bumpVersion = (file: string, version: string, indent = 2) => {
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  writeFileSync(file, JSON.stringify({ ...pkg, version }, null, indent))
}

describe('the host', () => {
  test('reports listening with the real port before any app', LIMIT, async () => {
    const { host, port } = await startHost()
    await allSettled(host)
    expect(host.messages[0]).toMatchObject({ type: 'listening' })
    expect(host.messages.filter((m) => m.type === 'listening')).toHaveLength(1)
    expect(Number.isInteger(port)).toBe(true)
    expect(port).toBeGreaterThan(0)
    // It is the port the host is really bound to.
    const r = await get(port, 'localhost', '/health')
    expect(r.status).toBe(200)
  })

  test('reports each app starting, then ready or failed', LIMIT, async () => {
    const { host } = await startHost()
    await allSettled(host)
    for (const id of FIXTURE_IDS) {
      const mine = host.appMessages(id)
      const starting = mine.findIndex((m) => m.state === 'starting')
      const end = mine.findIndex((m) => m.state === 'ready' || m.state === 'failed')
      expect(starting, `${id} reports starting`).toBeGreaterThanOrEqual(0)
      expect(starting, `${id} starting comes before its end state`).toBeLessThan(end)
      // Each app reaches exactly one of ready / failed, and nothing installs when node_modules exists.
      expect(mine.filter((m) => m.state === 'ready' || m.state === 'failed')).toHaveLength(1)
      expect(mine.some((m) => m.state === 'installing')).toBe(false)
    }
    expect(host.messages.find(appIs('good', 'ready'))).toMatchObject({ version: '1.0.0' })
    expect(host.messages.find(appIs('throwing', 'ready'))).toMatchObject({ version: '1.0.0' })
    const failed = host.messages.find(appIs('broken', 'failed'))
    expect(failed?.error).toContain('broken on purpose')
    expect(host.appMessages('broken').some((m) => m.state === 'ready')).toBe(false)
  })

  test('sends each request to the app its host name names', LIMIT, async () => {
    const { host, port } = await startHost()
    await allSettled(host)
    const x = await get(port, 'good.localhost', '/x')
    expect(x.status).toBe(200)
    expect(x.json()).toMatchObject({ app: 'good', path: '/x' })
    const q = await get(port, 'good.localhost', '/x?y=1')
    expect(q.json()).toMatchObject({ app: 'good', path: '/x?y=1' })
    const t = await get(port, 'throwing.localhost', '/ok')
    expect(t.status).toBe(200)
    expect(t.json()).toMatchObject({ app: 'throwing' })
  })

  test('one app failing on start leaves the others serving', LIMIT, async () => {
    const { host, port } = await startHost()
    await allSettled(host)
    const broken = await get(port, 'broken.localhost', '/')
    expect(broken.status).toBe(503)
    expect(broken.body).toContain('broken on purpose')
    expect((await get(port, 'good.localhost', '/')).status).toBe(200)
    expect((await get(port, 'throwing.localhost', '/ok')).status).toBe(200)
  })

  test('the page for an app that is not ready reloads itself', LIMIT, async () => {
    const { host, port } = await startHost()
    await allSettled(host)
    const broken = await get(port, 'broken.localhost', '/')
    expect(broken.status).toBe(503)
    expect(broken.body).toMatch(/<meta http-equiv="refresh" content="\d+">/)
  })

  test('a folder with no app start fails naming the file', LIMIT, async () => {
    const prep = prepare()
    const emptyDir = join(prep.tmp, 'empty')
    mkdirSync(join(emptyDir, 'node_modules'), { recursive: true })
    writeFileSync(join(emptyDir, 'package.json'), JSON.stringify({ name: 'empty', version: '1.0.0', private: true, type: 'module' }))
    const { host } = await launch(prep, { extraApps: [{ id: 'empty', dir: emptyDir }] })
    const failed = await host.next('empty failed', appIs('empty', 'failed'))
    expect(failed.error).toContain('app-start.ts')
    await host.next('good ready', appIs('good', 'ready'))
    await host.next('throwing ready', appIs('throwing', 'ready'))
  })

  test('a handler that throws gets a 500 and the host stays up', LIMIT, async () => {
    const { host, port } = await startHost()
    await allSettled(host)
    expect((await get(port, 'throwing.localhost', '/throw')).status).toBe(500)
    expect((await get(port, 'good.localhost', '/')).status).toBe(200)
    expect(host.hasExited).toBe(false)
    await waitFor('the thrown error in the host output', () => host.output.includes('thrown'))
  })

  test('a handler whose promise rejects gets a 500 and the host stays up', LIMIT, async () => {
    const { host, port } = await startHost()
    await allSettled(host)
    expect((await get(port, 'throwing.localhost', '/reject')).status).toBe(500)
    expect((await get(port, 'good.localhost', '/')).status).toBe(200)
    expect(host.hasExited).toBe(false)
    await waitFor('the rejection in the host output', () => host.output.includes('rejected'))
  })

  test('refuses a page from another site', LIMIT, async () => {
    const { host, port } = await startHost()
    await allSettled(host)
    const evil = await get(port, 'good.localhost', '/', { origin: 'http://evil.example' })
    expect(evil.status).toBe(403)
    const otherApp = await get(port, 'good.localhost', '/', { origin: `http://throwing.localhost:${port}` })
    expect(otherApp.status).toBe(403)
    // The check comes before the app: the throwing handler would have answered 500, a failed app 503.
    expect((await get(port, 'throwing.localhost', '/throw', { origin: 'http://evil.example' })).status).toBe(403)
    expect((await get(port, 'broken.localhost', '/', { origin: 'http://evil.example' })).status).toBe(403)
    // Its own origin is allowed, and the refused requests never reached good's handler (hits counts them).
    const own = await get(port, 'good.localhost', '/', { origin: `http://good.localhost:${port}` })
    expect(own.status).toBe(200)
    expect(own.json()).toMatchObject({ app: 'good', hits: 1 })
  })

  test('answers health with every app state', LIMIT, async () => {
    const { host, port } = await startHost()
    await allSettled(host)
    for (const site of ['localhost', '127.0.0.1']) {
      const r = await get(port, site, '/health')
      expect(r.status).toBe(200)
      const body = r.json<{ app: string; version: unknown; apps: unknown }>()
      expect(body.app).toBe('viewer-shell-host')
      expect(typeof body.version).toBe('string')
      expect(body.apps).toEqual({ good: 'ready', broken: 'failed', throwing: 'ready' })
    }
  })

  test('an unknown host name gets a page listing the apps', LIMIT, async () => {
    const { host, port } = await startHost()
    await allSettled(host)
    const r = await get(port, 'nothing.localhost', '/')
    expect(r.status).toBe(404)
    expect(r.body).toContain(`http://good.localhost:${port}`)
    expect(r.body).toContain(`http://throwing.localhost:${port}`)
    // Only /health on localhost / 127.0.0.1 is the host's own; other names and paths are unknown too.
    expect((await get(port, 'nothing.localhost', '/health')).status).toBe(404)
    expect((await get(port, 'localhost', '/')).status).toBe(404)
    // A host name that is not <id>.localhost:<this port> never reaches an app.
    expect((await get(port, 'evil.example', '/')).status).toBe(404)
    expect((await get(port, 'good.localhost', '/')).json()).toMatchObject({ hits: 1 })
  })

  test('hands the shell an app’s settings fields', LIMIT, async () => {
    const { host } = await startHost()
    await allSettled(host)
    const mark = host.messages.length
    host.send({ type: 'settings-get', id: 'good' })
    const reply = await host.next('settings for good', guard('settings', (m) => m.id === 'good'), 10_000, mark)
    expect(reply.fields).toHaveLength(1)
    expect(reply.fields?.[0]).toMatchObject({ key: 'n', kind: 'number', value: 1 })
  })

  test('says why it has no settings for an app that is not ready', LIMIT, async () => {
    const { host } = await startHost()
    await allSettled(host)
    const mark = host.messages.length
    host.send({ type: 'settings-get', id: 'broken' })
    const reply = await host.next('settings for broken', guard('settings', (m) => m.id === 'broken'), 10_000, mark)
    expect(reply.fields).toBeNull()
    expect(typeof reply.error).toBe('string')
    expect(reply.error).not.toBe('')
  })

  test('a refused save returns the problems and restarts nothing', LIMIT, async () => {
    const { host, port, dir } = await startHost()
    await allSettled(host)
    const mark = host.messages.length
    host.send({ type: 'settings-save', id: 'good', values: { n: 'x' } })
    const saved = await host.next('saved for good', guard('saved', (m) => m.id === 'good'), 10_000, mark)
    expect(saved.problems).toEqual([{ key: 'n', message: 'Enter a number' }])
    await sleep(1_000)
    expect(host.appMessages('good', mark)).toEqual([])
    expect(existsSync(join(dir('good'), 'closed'))).toBe(false)
    expect((await get(port, 'good.localhost', '/')).json()).toMatchObject({ starts: 1 })
  })

  test('a save for an app that is not ready says so and restarts nothing', LIMIT, async () => {
    const { host } = await startHost()
    await allSettled(host)
    const mark = host.messages.length
    host.send({ type: 'settings-save', id: 'broken', values: { n: 5 } })
    const saved = await host.next('saved for broken', guard('saved', (m) => m.id === 'broken'), 10_000, mark)
    expect(saved.problems).toEqual([{ key: '', message: 'broken is not running' }])
    await sleep(500)
    expect(host.appMessages('broken', mark)).toEqual([])
  })

  test('a good save restarts only that app', LIMIT, async () => {
    const { host, port, dir } = await startHost()
    await allSettled(host)
    const mark = host.messages.length
    host.send({ type: 'settings-save', id: 'good', values: { n: 5 } })
    const saved = await host.next('saved for good', guard('saved', (m) => m.id === 'good'), 10_000, mark)
    expect(saved.problems).toEqual([])
    const starting = await host.next('good starting again', appIs('good', 'starting'), 10_000, mark)
    const ready = await host.next('good ready again', appIs('good', 'ready'), 10_000, mark)
    expect(host.messages.indexOf(starting)).toBeLessThan(host.messages.indexOf(ready))
    expect(existsSync(join(dir('good'), 'closed'))).toBe(true)
    // The same module's startApp ran a second time, and only after close() ran.
    expect((await get(port, 'good.localhost', '/')).json()).toMatchObject({ starts: 2, closedAtStart: true })
    await sleep(500)
    expect(host.appMessages('throwing', mark)).toEqual([])
    expect(host.appMessages('broken', mark)).toEqual([])
  })

  test('reports a viewer that also runs on its own', LIMIT, async () => {
    const standalone = await serve((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ app: 'fake-good' }))
    })
    const url = `http://127.0.0.1:${standalone.port}`
    const { host } = await startHost({ env: { FAKE_STANDALONE_URL: url } })
    await allSettled(host)
    const running = await host.next('standalone-running for good', guard('standalone-running', (m) => m.id === 'good'))
    expect(running.url).toBe(url)
    expect(host.messages.indexOf(running)).toBeGreaterThan(host.messages.indexOf(host.messages.find(appIs('good', 'ready'))!))
    expect(standalone.seen).toContain('GET /api/health')
    await sleep(500)
    expect(host.messages.filter(guard('standalone-running', (m) => m.id !== 'good'))).toEqual([])
  })

  test('checks for a standalone copy again when asked', LIMIT, async () => {
    const standalone = await serve((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ app: 'fake-good' }))
    })
    const { host } = await startHost({ env: { FAKE_STANDALONE_URL: `http://127.0.0.1:${standalone.port}` } })
    await allSettled(host)
    const first = await host.next('first standalone-running for good', guard('standalone-running', (m) => m.id === 'good'))
    const mark = host.messages.indexOf(first) + 1
    const requestsBefore = standalone.seen.length
    host.send({ type: 'check-standalone' })
    await host.next('a second standalone-running for good', guard('standalone-running', (m) => m.id === 'good'), 10_000, mark)
    expect(standalone.seen.length).toBeGreaterThan(requestsBefore)
    expect(host.messages.filter(guard('standalone-running', (m) => m.id !== 'good'))).toEqual([])
  })

  test('a version change closes every app and exits 75', LIMIT, async () => {
    const { host, dir } = await startHost()
    await allSettled(host)
    bumpVersion(join(dir('good'), 'package.json'), '1.0.1')
    const exit = await host.exitWithin(10_000, 'after good’s package.json version changed')
    expect(exit.code).toBe(75)
    expect(RESTART_EXIT_CODE).toBe(75)
    expect(existsSync(join(dir('good'), 'closed'))).toBe(true)
  })

  test('a version change in any app restarts the host', LIMIT, async () => {
    const { host, dir } = await startHost()
    await allSettled(host)
    bumpVersion(join(dir('throwing'), 'package.json'), '2.0.0')
    expect((await host.exitWithin(10_000, 'after throwing’s package.json version changed')).code).toBe(75)
    expect(existsSync(join(dir('good'), 'closed'))).toBe(true)
  })

  test('a package.json change that keeps the version leaves the host running', LIMIT, async () => {
    const { host, port, dir } = await startHost()
    await allSettled(host)
    const file = join(dir('good'), 'package.json')
    bumpVersion(file, '1.0.0', 4)
    await sleep(3_000)
    expect(host.hasExited).toBe(false)
    expect(existsSync(join(dir('good'), 'closed'))).toBe(false)
    expect((await get(port, 'good.localhost', '/')).json()).toMatchObject({ starts: 1 })
    // It is still watching: a real bump afterwards restarts it.
    bumpVersion(file, '1.0.1')
    expect((await host.exitWithin(10_000, 'after the version changed')).code).toBe(75)
  })

  test('stop closes every app and exits 0', LIMIT, async () => {
    const { host, dir } = await startHost()
    await allSettled(host)
    host.send({ type: 'stop' })
    const exit = await host.exitWithin(10_000, 'after stop')
    expect(exit.code).toBe(0)
    expect(existsSync(join(dir('good'), 'closed'))).toBe(true)
  })

  test('losing the shell stops the host', LIMIT, async () => {
    const { host } = await startHost()
    await allSettled(host)
    host.child.disconnect()
    await host.exitWithin(10_000, 'after the IPC channel closed')
  })

  test('a taken port is reported and the host exits', LIMIT, async () => {
    const taken = net.createServer()
    await new Promise<void>((resolve) => taken.listen(0, '127.0.0.1', resolve))
    cleanups.push(() => new Promise<void>((resolve) => taken.close(() => resolve())))
    const port = (taken.address() as net.AddressInfo).port
    const prep = prepare()
    const host = spawnHost()
    host.send({ type: 'start', port, apps: FIXTURE_IDS.map((id) => ({ id, dir: prep.dir(id) })) })
    const reply = await host.next('port-taken', guard('port-taken'))
    expect(reply.port).toBe(port)
    const exit = await host.exitWithin(10_000, 'after port-taken')
    expect(exit.code).not.toBeNull()
    expect(exit.code).not.toBe(0)
    expect(exit.code).not.toBe(RESTART_EXIT_CODE)
    // The host binds before it starts any app, so a taken port starts none.
    expect(host.messages.some((m) => m.type === 'listening' || m.type === 'app')).toBe(false)
  })

  test('installs an app that has no node_modules, then starts it', { timeout: 120_000 }, async () => {
    const { host } = await startHost({ withoutModules: ['good'] })
    await host.next('good installing', appIs('good', 'installing'))
    await host.next('good ready', appIs('good', 'ready'), 100_000)
    const states = host.appMessages('good').map((m) => m.state)
    const installing = states.indexOf('installing')
    const starting = states.indexOf('starting', installing)
    const ready = states.indexOf('ready')
    expect(installing).toBeGreaterThanOrEqual(0)
    expect(starting).toBeGreaterThan(installing)
    expect(ready).toBeGreaterThan(starting)
    // Only the app without node_modules installs, and its install does not hold the others back.
    await allSettled(host)
    expect(host.appMessages('throwing').some((m) => m.state === 'installing')).toBe(false)
    expect(host.appMessages('broken').some((m) => m.state === 'installing')).toBe(false)
    expect(host.messages.indexOf(host.messages.find(appIs('throwing', 'ready'))!))
      .toBeLessThan(host.messages.indexOf(host.messages.find(appIs('good', 'ready'))!))
  })

  test('with --prebuilt, an app with no node_modules starts without installing or building', LIMIT, async () => {
    const { host, port } = await launch(prepare(['good']), { args: ['--prebuilt'] })
    await host.next('good ready', appIs('good', 'ready'))
    expect(host.appMessages('good').some((m) => m.state === 'installing')).toBe(false)
    expect((await get(port, 'good.localhost')).json().build).toBe(false)
  })

  test('without --prebuilt, an app start is free to build', LIMIT, async () => {
    const { host, port } = await startHost()
    await host.next('good ready', appIs('good', 'ready'))
    expect((await get(port, 'good.localhost')).json().build).toBe(null)
  })
})
