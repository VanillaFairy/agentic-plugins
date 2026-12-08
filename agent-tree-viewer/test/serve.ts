import http from 'node:http'
import { once } from 'node:events'
import type { Handler } from '../server/app.ts'

export async function serve(handle: Handler): Promise<{ port: number; base: string; close: () => Promise<void> }> {
  const server = http.createServer(handle)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  return { port, base: `http://127.0.0.1:${port}`, close: () => new Promise<void>(done => server.close(() => done())) }
}
