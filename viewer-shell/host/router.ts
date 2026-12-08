// Pure: which app a request goes to, from its Host, Origin and path.
export type RouteRequest = { host: string | undefined; origin: string | undefined; path: string }
export type Route =
  | { kind: 'app'; id: string }
  | { kind: 'not-ready'; id: string }
  | { kind: 'forbidden' }
  | { kind: 'health' }
  | { kind: 'not-found' }

// apps: id -> ready?
export function route(req: RouteRequest, port: number, apps: ReadonlyMap<string, boolean>): Route {
  const host = (req.host ?? '').toLowerCase()
  for (const [id, ready] of apps) {
    if (host !== `${id}.localhost:${port}`) continue
    if (req.origin !== undefined && req.origin !== `http://${id}.localhost:${port}`) return { kind: 'forbidden' }
    return ready ? { kind: 'app', id } : { kind: 'not-ready', id }
  }
  if ((host === `localhost:${port}` || host === `127.0.0.1:${port}`) && req.path === '/health') return { kind: 'health' }
  return { kind: 'not-found' }
}
