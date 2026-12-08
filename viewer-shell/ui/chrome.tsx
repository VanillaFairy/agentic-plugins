// The strip across the top of the window: one tab per viewer, the gear, and the banner that says
// what is wrong with the server or the front tab.
import { render } from 'preact'
import type { ChromeState } from '../common/ui-api.ts'
import { dotOf } from '../shell/tabs.ts'
import type { Dot, ShellView, Tab } from '../shell/tabs.ts'

const DOT_LABEL: Record<Dot, string> = { busy: 'starting', ready: 'ready', failed: 'failed', 'host-down': 'server down' }

type Banner = { text: string; log?: string; button?: { label: string; onClick: () => void } }

function bannerFor(view: ShellView, front: Tab | undefined, logTail: string): Banner | undefined {
  const { host } = view
  if (host.status === 'down') {
    const start = { label: 'Start again', onClick: () => window.shell.startHostAgain() }
    if (host.exitCode === null) return { text: 'The server could not start. The viewer shell needs Node 26 or later on PATH.', button: start }
    return { text: `The server stopped (exit code ${host.exitCode}).`, log: logTail, button: start }
  }
  if (host.status === 'port-taken') {
    return { text: `Port ${host.port} is in use. Change it in Settings → General.`, button: { label: 'Open settings', onClick: () => window.shell.openSettings() } }
  }
  if (front?.standalone !== undefined) {
    const id = front.id
    return {
      text: `${front.title} is also running on its own at ${front.standalone}. Both copies use the same files, so alerts can show twice.`,
      button: { label: 'Dismiss', onClick: () => window.shell.dismissStandalone(id) },
    }
  }
  if (view.tabs.length === 0) return { text: 'No viewer is shown. Turn one on in Settings.', button: { label: 'Open settings', onClick: () => window.shell.openSettings() } }
  return undefined
}

function GearIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  )
}

// A config error arrives with no tabs and a host that is down without ever having had an exit code.
function isConfigError(view: ShellView): boolean {
  return view.tabs.length === 0 && view.host.status === 'down' && view.host.exitCode === undefined
}

function App({ state }: { state: ChromeState }) {
  const { view, logTail } = state
  if (isConfigError(view)) {
    return (
      <main class="config-error">
        <p class="error-text">{logTail}</p>
        <p>Fix the file and start the viewer shell again.</p>
      </main>
    )
  }
  const front = view.tabs.find((t) => t.id === view.front)
  const banner = bannerFor(view, front, logTail)
  return (
    <>
      <header class="strip">
        <div class="tabs" role="tablist" aria-label="Viewers">
          {view.tabs.map((tab) => {
            const dot = dotOf(view, tab)
            const isFront = tab.id === view.front
            return (
              <button key={tab.id} type="button" role="tab" aria-selected={isFront} class={isFront ? 'tab front' : 'tab'} onClick={() => window.shell.selectTab(tab.id)}>
                <span class={`dot dot-${dot}`} aria-hidden="true" />
                <span class="tab-title">{tab.title}</span>
                <span class="sr-only"> ({DOT_LABEL[dot]})</span>
              </button>
            )
          })}
        </div>
        <button type="button" class="gear" aria-label="Settings" title="Settings (Ctrl+,)" onClick={() => window.shell.openSettings()}>
          <GearIcon />
        </button>
      </header>
      {banner && (
        <section class="banner" role="status">
          <p class="banner-text">{banner.text}</p>
          {banner.log ? <pre class="banner-log">{banner.log}</pre> : <span class="spacer" />}
          {banner.button && <button type="button" class="banner-button" onClick={banner.button.onClick}>{banner.button.label}</button>}
        </section>
      )}
    </>
  )
}

// Subscribed while the script runs, so the push that follows the page's load is not missed.
const root = document.getElementById('root')!
window.shell.onView((state) => render(<App state={state} />, root))
