// A complete app whose handler throws for /throw and rejects for /reject.
import type http from 'node:http'

export const CONTRACT = 1

export async function startApp() {
  return {
    contract: 1,
    app: 'fake-throwing',
    version: '1.0.0',
    standaloneUrl: 'http://127.0.0.1:9',
    handle(req: http.IncomingMessage, res: http.ServerResponse) {
      if (req.url === '/throw') throw new Error('thrown')
      if (req.url === '/reject') return Promise.reject(new Error('rejected'))
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ app: 'throwing', path: req.url }))
    },
    settings: {
      fields() {
        return []
      },
      async save() {
        return []
      },
    },
    async close() {},
  }
}
