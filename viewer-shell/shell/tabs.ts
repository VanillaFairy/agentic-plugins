import { RESTART_EXIT_CODE } from '../common/messages.ts'
import type { AppStateName, HostToShell } from '../common/messages.ts'

export type HostStatus = 'starting' | 'up' | 'port-taken' | 'down'
// standalone: the address a second copy answers at, while the warning shows;
// dismissedStandalone: the address the user dismissed, so the same finding doesn't come back
// name: the configured viewer name, for headlines; title: the page's own live title, for the tab strip
export type Tab = { id: string; name: string; title: string; state: AppStateName; version?: string; error?: string; standalone?: string; dismissedStandalone?: string }
export type ShellView = { host: { status: HostStatus; port: number; exitCode?: number | null; startedAt?: number }; tabs: Tab[]; front: string }
export type ShellEvent =
  | HostToShell
  | { type: 'host-spawned'; at: number }
  | { type: 'host-exit'; code: number | null }
  | { type: 'title'; id: string; title: string }
  | { type: 'front'; id: string }
  | { type: 'dismiss-standalone'; id: string }
export type Dot = 'busy' | 'ready' | 'failed' | 'host-down'

export function initialView(viewers: ReadonlyArray<{ id: string; title: string }>, port: number, front: string | undefined): ShellView {
  const tabs: Tab[] = viewers.map((v) => ({ id: v.id, name: v.title, title: v.title, state: 'starting' }))
  const frontId = tabs.some((t) => t.id === front) ? front! : (tabs[0]?.id ?? '')
  return { host: { status: 'starting', port }, tabs, front: frontId }
}

function restarted(tab: Tab): Tab {
  const { error: _error, standalone: _standalone, ...rest } = tab
  return { ...rest, state: 'starting' }
}

// Replaces one tab; an unknown id returns the same view.
function withTab(view: ShellView, id: string, change: (tab: Tab) => Tab): ShellView {
  if (!view.tabs.some((t) => t.id === id)) return view
  return { ...view, tabs: view.tabs.map((t) => (t.id === id ? change(t) : t)) }
}

export function reduce(view: ShellView, event: ShellEvent): ShellView {
  switch (event.type) {
    case 'host-spawned': {
      const { exitCode: _exitCode, ...host } = view.host
      return { ...view, host: { ...host, status: 'starting', startedAt: event.at }, tabs: view.tabs.map(restarted) }
    }
    case 'listening':
      return { ...view, host: { ...view.host, status: 'up', port: event.port } }
    case 'port-taken':
      return { ...view, host: { ...view.host, status: 'port-taken', port: event.port } }
    case 'app':
      return withTab(view, event.id, (t) => {
        const { error: _error, ...rest } = t
        const next: Tab = { ...rest, state: event.state }
        if (event.version !== undefined) next.version = event.version
        if (event.state === 'failed' && event.error !== undefined) next.error = event.error
        return next
      })
    case 'standalone-running':
      return withTab(view, event.id, (t) => (t.dismissedStandalone === event.url ? t : { ...t, standalone: event.url }))
    case 'dismiss-standalone':
      // Without a warning showing there is nothing to dismiss; keep the earlier dismissal.
      return withTab(view, event.id, (t) => {
        if (t.standalone === undefined) return t
        const { standalone, ...rest } = t
        return { ...rest, dismissedStandalone: standalone }
      })
    case 'host-exit':
      if (event.code === RESTART_EXIT_CODE) {
        return { ...view, host: { ...view.host, status: 'starting' }, tabs: view.tabs.map((t) => ({ ...t, state: 'starting' })) }
      }
      // The host exits right after saying the port is taken; the banner keeps naming the port.
      if (view.host.status === 'port-taken') return { ...view, host: { ...view.host, exitCode: event.code } }
      return { ...view, host: { ...view.host, status: 'down', exitCode: event.code } }
    case 'title':
      return withTab(view, event.id, (t) => ({ ...t, title: event.title }))
    case 'front':
      return view.tabs.some((t) => t.id === event.id) ? { ...view, front: event.id } : view
    default:
      return view
  }
}

export function dotOf(view: ShellView, tab: Tab): Dot {
  if (view.host.status === 'down' || view.host.status === 'port-taken') return 'host-down'
  if (view.host.status === 'starting') return 'busy'
  if (tab.state === 'ready') return 'ready'
  if (tab.state === 'failed') return 'failed'
  return 'busy'
}
