import { afterEach, describe, expect, test } from 'vitest'
import http from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONTRACT, startApp, type App } from '../server/app-start.ts'
import { DEFAULT_STATE, readState, statePath, writeState, type ViewerState } from '../server/state.ts'

const version = (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version
const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => { while (cleanups.length > 0) await cleanups.pop()!() })
const tempDir = (): string => { const d = mkdtempSync(join(tmpdir(), 'agx-start-')); cleanups.push(() => rmSync(d, { recursive: true, force: true })); return d }

async function started(seed?: ViewerState): Promise<{ app: App; home: string }> {
  const home = tempDir()
  if (seed !== undefined) writeState(statePath(home), seed)
  const app = await startApp({ home, build: false })
  cleanups.push(() => app.close())
  return { app, home }
}

describe('startApp', () => {
  test('answers its health through a server it does not own, under any host name', async () => {
    const { app } = await started()
    const server = http.createServer(app.handle)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
    const port = (server.address() as { port: number }).port
    const body = await new Promise<string>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { host: `agentics.localhost:${port}` } }, (res) => {
        let text = ''
        res.on('data', (c) => (text += c))
        res.on('end', () => resolve(text))
      }).on('error', reject)
    })
    expect(JSON.parse(body)).toMatchObject({ app: 'agentics-viewer', version })
  })

  test('describes itself by the contract', async () => {
    const { app } = await started()
    expect(app.contract).toBe(CONTRACT)
    expect(app.app).toBe('agentics-viewer')
    expect(app.version).toBe(version)
    expect(app.standaloneUrl).toBe(`http://127.0.0.1:${DEFAULT_STATE.port}`)
  })

  test('gives the standalone address from the state file', async () => {
    const { app } = await started({ ...DEFAULT_STATE, port: 6321 })
    expect(app.standaloneUrl).toBe('http://127.0.0.1:6321')
  })

  test('a good value saves, is read back, and keeps what the app owns', async () => {
    const root = tempDir()
    const seed: ViewerState = { ...DEFAULT_STATE, port: 6321, roots: [root], recent: ['C:\\a'], last: { project: 'C:\\a', effort: 'e' }, alerted: { 'c:/a': { e: 2 } } }
    const { app, home } = await started(seed)
    expect(await app.settings.save({ depth: 2 })).toEqual([])
    expect(app.settings.fields().find((f) => f.key === 'depth')).toMatchObject({ value: 2 })
    const onDisk = readState(statePath(home)).state
    expect(onDisk).toMatchObject({ depth: 2, port: 6321, roots: [root], recent: ['C:\\a'], last: seed.last, alerted: seed.alerted })
  })

  test('a save into a home with no state file writes the defaults plus the change', async () => {
    const { app, home } = await started()
    expect(await app.settings.save({ port: 6400 })).toEqual([])
    expect(readState(statePath(home)).state).toMatchObject({ ...DEFAULT_STATE, port: 6400 })
  })

  test('a bad value comes back as a problem and leaves the file untouched', async () => {
    const { app, home } = await started({ ...DEFAULT_STATE, port: 6321 })
    const before = readFileSync(statePath(home), 'utf8')
    const problems = await app.settings.save({ depth: 0 })
    expect(problems.map((p) => p.key)).toEqual(['depth'])
    expect(readFileSync(statePath(home), 'utf8')).toBe(before)
  })

  test('a picked folder must hold the agentics plugin', async () => {
    const { app } = await started()
    const plugin = tempDir()
    expect((await app.settings.save({ agentics_path: plugin })).map((p) => p.key)).toEqual(['agentics_path'])
    mkdirSync(join(plugin, 'lib'))
    writeFileSync(join(plugin, 'lib', 'status.mjs'), '')
    expect(await app.settings.save({ agentics_path: plugin })).toEqual([])
  })

  test('close ends an open stream', async () => {
    const { app } = await started()
    const server = http.createServer(app.handle)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
    const port = (server.address() as { port: number }).port
    const missing = join(tempDir(), 'no-such-project')
    const ended = await new Promise<boolean>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: `/api/stream?project=${encodeURIComponent(missing)}` }, (res) => {
        res.once('data', () => { void app.close() })   // the stream is open: now close the app
        res.on('end', () => resolve(true))
        setTimeout(() => resolve(false), 5000)
      }).on('error', reject)
    })
    expect(ended).toBe(true)
  })

  test('after close, nothing writes the state file', async () => {
    const { app, home } = await started({ ...DEFAULT_STATE, port: 6321 })
    const before = readFileSync(statePath(home), 'utf8')
    await app.close()
    await app.settings.save({ depth: 3 })
    expect(readFileSync(statePath(home), 'utf8')).toBe(before)
  })

  test('the empty plugin choice names the installed plugin', async () => {
    const home = tempDir()
    mkdirSync(join(home, '.claude', 'plugins'), { recursive: true })
    writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'agentics@vanillafairy': [{ installPath: 'C:\\cache\\agentics\\9.9.9' }] } }))
    const app = await startApp({ home, build: false })
    cleanups.push(() => app.close())
    expect(app.settings.fields().find((f) => f.key === 'agentics_path')).toMatchObject({ emptyHint: 'C:\\cache\\agentics\\9.9.9' })
  })
})
