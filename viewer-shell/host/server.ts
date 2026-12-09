// The one HTTP server: routes each request by its Host header to the app it names.
import { readFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { route } from './router.ts'
import type { Apps } from './apps.ts'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

const HTML = 'text/html; charset=utf-8'

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ENTITIES[c])

function reply(res: http.ServerResponse, status: number, type: string, body: string) {
  res.writeHead(status, { 'content-type': type })
  res.end(body)
}

function page(title: string, body: string): string {
  return `<!doctype html><meta charset="utf-8"><title>${escapeHtml(title)}</title><body>${body}`
}

function handlerFailed(id: string, err: unknown, res: http.ServerResponse) {
  console.error(`[${id}] handler failed:`, err)
  if (!res.headersSent) reply(res, 500, 'text/plain; charset=utf-8', `${id} hit an error handling this request.`)
  else if (!res.writableEnded) res.end()
}

// Binds 127.0.0.1:<port> (0 picks one) and resolves with the port it really got.
export function listen(port: number, apps: Apps): Promise<number> {
  let boundPort = port

  const notReadyPage = (id: string) => {
    const status = apps.states().find((s) => s.id === id)
    const state = status?.state ?? 'not running'
    const why = status?.state === 'failed' && status.error !== undefined ? `<pre>${escapeHtml(status.error)}</pre>` : ''
    return page(id, `<meta http-equiv="refresh" content="2"><h1>${escapeHtml(id)} is ${escapeHtml(state)}</h1>${why}<p>This page reloads when ${escapeHtml(id)} is ready.</p>`)
  }

  const notFoundPage = () => {
    const links = apps.states().map(({ id }) => {
      const url = escapeHtml(`http://${id}.localhost:${boundPort}/`)
      return `<li>${escapeHtml(id)}: <a href="${url}">${url}</a></li>`
    })
    return page('Not found', `<h1>Nothing is served at this address</h1><p>The apps here:</p><ul>${links.join('')}</ul>`)
  }

  const server = http.createServer((req, res) => {
    const url = req.url ?? '/'
    const query = url.indexOf('?')
    const readyMap = new Map(apps.states().map((s) => [s.id, s.state === 'ready']))
    const routed = route(
      { host: req.headers.host, origin: req.headers.origin, path: query < 0 ? url : url.slice(0, query) },
      boundPort,
      readyMap,
    )
    switch (routed.kind) {
      case 'app': {
        const app = apps.app(routed.id)
        if (!app) return reply(res, 503, HTML, notReadyPage(routed.id))
        try {
          const result: unknown = app.handle(req, res)
          if (typeof (result as { then?: unknown } | undefined)?.then === 'function') {
            Promise.resolve(result).catch((err: unknown) => handlerFailed(routed.id, err, res))
          }
        } catch (err) {
          handlerFailed(routed.id, err, res)
        }
        return
      }
      case 'not-ready':
        return reply(res, 503, HTML, notReadyPage(routed.id))
      case 'forbidden':
        res.writeHead(403)
        res.end()
        return
      case 'health':
        return reply(res, 200, 'application/json', JSON.stringify({
          app: 'viewer-shell-host',
          version,
          apps: Object.fromEntries(apps.states().map((s) => [s.id, s.state])),
        }))
      case 'not-found':
        return reply(res, 404, HTML, notFoundPage())
    }
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject)
      server.on('error', (err) => console.error('http server error:', err))
      boundPort = (server.address() as AddressInfo).port
      resolve(boundPort)
    })
  })
}
