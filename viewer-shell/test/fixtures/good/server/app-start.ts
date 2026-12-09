// A small complete app for the host tests. It counts its starts and handled requests, and
// close() leaves an empty file `closed` beside package.json so a test can see it ran.
import type http from 'node:http'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const CONTRACT = 1

const closedFile = join(import.meta.dirname, '..', 'closed')
let starts = 0
let hits = 0

export async function startApp(options: { build?: boolean } = {}) {
  starts++
  const closedAtStart = existsSync(closedFile) // true only when a close() ran before this start
  return {
    contract: 1,
    app: 'fake-good',
    version: '1.0.0',
    standaloneUrl: process.env.FAKE_STANDALONE_URL ?? 'http://127.0.0.1:9',
    handle(req: http.IncomingMessage, res: http.ServerResponse) {
      hits++
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ app: 'good', path: req.url, starts, hits, closedAtStart, build: options.build ?? null }))
    },
    settings: {
      fields() {
        return [{ key: 'n', group: 'Fake', label: 'N', kind: 'number', value: 1 }]
      },
      async save(values: Record<string, unknown>) {
        return typeof values.n === 'number' ? [] : [{ key: 'n', message: 'Enter a number' }]
      },
    },
    async close() {
      writeFileSync(closedFile, '')
    },
  }
}
