import http from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { guarded } from '../server/app.ts'
import { CONTRACT, startApp, type App } from '../server/app-start.ts'
import { DEFAULT_CONFIG, configPath } from '../server/config.ts'
import { serve } from './serve.ts'

const version = (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version
const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => { while (cleanups.length > 0) await cleanups.pop()!() })

async function started(config?: object): Promise<{ app: App; home: string }> {
  const home = mkdtempSync(join(tmpdir(), 'tree-start-'))
  cleanups.push(() => rmSync(home, { recursive: true, force: true }))
  if (config !== undefined) {
    mkdirSync(dirname(configPath(home)), { recursive: true })
    writeFileSync(configPath(home), JSON.stringify(config))
  }
  const app = await startApp({ home, build: false })
  cleanups.push(() => app.close())
  return { app, home }
}

describe('startApp', () => {
  it('answers its health through a server it does not own, under any host name', async () => {
    const { app } = await started()
    const server = http.createServer(app.handle)   // no guard: the owner of the port decides
    server.listen(0, '127.0.0.1')
    await new Promise(done => server.once('listening', done))
    cleanups.push(() => new Promise<void>(done => server.close(() => done())))
    const port = (server.address() as { port: number }).port
    const body = await new Promise<string>((done, fail) => {
      http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { host: `tree.localhost:${port}` } }, res => {
        let text = ''
        res.on('data', c => (text += c))
        res.on('end', () => done(text))
      }).on('error', fail)
    })
    expect(JSON.parse(body)).toMatchObject({ app: 'agent-tree-viewer', version })
  })

  it('describes itself by the contract', async () => {
    const { app } = await started()
    expect(app.contract).toBe(CONTRACT)
    expect(app.app).toBe('agent-tree-viewer')
    expect(app.version).toBe(version)
    expect(app.standaloneUrl).toBe(`http://127.0.0.1:${DEFAULT_CONFIG.port}`)
  })

  it('gives the standalone address from the configured port', async () => {
    const { app } = await started({ port: 6123 })
    expect(app.standaloneUrl).toBe('http://127.0.0.1:6123')
  })

  it('a good value saves and is read back by fields', async () => {
    const { app, home } = await started({ port: 6123 })
    expect(await app.settings.save({ staleMinutes: 33 })).toEqual([])
    expect(app.settings.fields().find(f => f.key === 'staleMinutes')).toMatchObject({ value: 33 })
    expect(JSON.parse(readFileSync(configPath(home), 'utf8'))).toMatchObject({ port: 6123, staleMinutes: 33 })
  })

  it('a bad value comes back as a problem on its key and leaves the file untouched', async () => {
    const { app, home } = await started({ port: 6123 })
    const before = readFileSync(configPath(home), 'utf8')
    const problems = await app.settings.save({ port: 0 })
    expect(problems.map(p => p.key)).toEqual(['port'])
    expect(readFileSync(configPath(home), 'utf8')).toBe(before)
  })

  it('close ends an open session stream', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tree-close-'))
    cleanups.push(() => rmSync(home, { recursive: true, force: true }))
    const id = '11111111-2222-3333-4444-555555555555'
    const project = join(home, '.claude', 'projects', 'repo')
    mkdirSync(project, { recursive: true })
    writeFileSync(join(project, `${id}.jsonl`), `${JSON.stringify({ type: 'user', cwd: join(home, 'repo'), message: { content: 'say hello' } })}\n`)
    const app = await startApp({ home, build: false })
    const s = await serve(guarded(app.handle))
    cleanups.push(() => s.close())
    const ended = await new Promise<boolean>((resolve, reject) => {
      http.get(`${s.base}/api/sessions/${id}/stream`, res => {
        expect(res.statusCode).toBe(200)
        res.once('data', () => { void app.close() })   // the stream is live: now close the app
        res.on('end', () => resolve(true))
        setTimeout(() => resolve(false), 5000)
      }).on('error', reject)
    })
    expect(ended).toBe(true)
  })

  it('serves the page through the guarded handler', async () => {
    const { app } = await started()
    const s = await serve(guarded(app.handle))
    cleanups.push(() => s.close())
    expect((await fetch(`${s.base}/api/sessions`)).status).toBe(200)
  })
})
