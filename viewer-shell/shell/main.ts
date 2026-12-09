// The Electron main process: the window and its views, the host's lifecycle, the keys, and the
// handlers behind the Settings dialog.
import { app, BaseWindow, dialog, ipcMain, Menu, nativeTheme, shell, WebContentsView } from 'electron'
import type { Input, Rectangle, WebContents } from 'electron'
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { RESTART_EXIT_CODE } from '../common/messages.ts'
import type { SettingProblem } from '../common/contract.ts'
import type { HostToShell, ShellToHost } from '../common/messages.ts'
import type { SaveResult, SettingsChanges, SettingsSnapshot, ViewerSettings } from '../common/ui-api.ts'
import { mergeConfig } from './config.ts'
import type { General, Merged } from './config.ts'
import { HostProcess } from './host-process.ts'
import { restorableUrl, viewerOrigin } from './restore.ts'
import { readText, rotateLog, tailLines, writeJsonAtomic } from './store.ts'
import { initialView, reduce } from './tabs.ts'
import type { ShellEvent, ShellView, Tab } from './tabs.ts'

const APP_ID = 'vanillafairy.viewer-shell'
const APP_NAME = 'Agent Viewers'
const MIN_NODE_MAJOR = 26
const STRIP_HEIGHT = 38
const BANNER_HEIGHT = 72
const DEFAULT_SIZE = { width: 1400, height: 900 }
const SETTINGS_REPLY_MS = 3000
const SAVE_REPLY_MS = 10000

type SavedState = { bounds?: Rectangle; front?: string; urls?: Record<string, string> }

let shellDir: string
let nodeCommand: string   // the release's own node.exe, or whatever node is on PATH in development
let dataDir: string
let logFile: string
let viewersText: string
let launchNodeVersion: string | undefined
let state: SavedState
let config: Merged
let configError: string | undefined
let view: ShellView
let win: BaseWindow
let chrome: WebContentsView
let settingsView: WebContentsView | undefined
let host: HostProcess
let closing = false

const viewerViews = new Map<string, WebContentsView>()
const shownKey = new Map<string, string>()   // what each viewer view holds: 'viewer' or the key of its status page
const lastUrl = new Map<string, string>()
const waiters = new Set<(m: HostToShell) => boolean>()
let hostQueue: Promise<unknown> = Promise.resolve()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.setAppUserModelId(APP_ID)
  app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })
  app.whenReady().then(main).catch((err: unknown) => {
    dialog.showErrorBox(`${APP_NAME} could not start`, String(err))
    app.quit()
  })
}

function main() {
  shellDir = app.getAppPath()
  nodeCommand = app.isPackaged ? join(shellDir, 'node', 'node.exe') : 'node'
  dataDir = app.getPath('userData')
  logFile = rotateLog(join(dataDir, 'logs'))
  Menu.setApplicationMenu(null)
  launchNodeVersion = readNodeVersion()
  viewersText = readText(join(shellDir, 'viewers.json')) ?? ''
  const merged = mergeConfig(viewersText, readText(join(dataDir, 'settings.json')), shellDir)
  state = readState(join(dataDir, 'state.json'))
  host = new HostProcess({
    command: nodeCommand,
    args: [join(shellDir, 'host', 'main.ts'), ...(app.isPackaged ? ['--prebuilt'] : [])],
    cwd: shellDir,
    logFile,
    onMessage: onHostMessage,
    onExit: (code, stopped) => {
      if (stopped) return
      apply({ type: 'host-exit', code })
      if (code === RESTART_EXIT_CODE) startHost()
    },
  })
  createWindow()

  if (!merged.ok) {
    log(merged.error)
    configError = merged.error
    view = { host: { status: 'down', port: 0 }, tabs: [], front: '' }
    render()
    return
  }
  config = merged.config
  for (const note of config.notes) log(note)
  applyGeneral(config.general)
  view = initialView(shownViewers(), config.general.port, state.front)
  createViewerViews()
  registerIpc()
  render()
  startHost()
}

// ---- files and logging

function log(line: string) {
  try {
    appendFileSync(logFile, `[shell] ${line}\n`)
  } catch {
    // the log is a courtesy: failing to write it must not stop the shell
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function isBounds(v: unknown): v is Rectangle {
  if (!isRecord(v)) return false
  const keys = ['x', 'y', 'width', 'height'] as const
  return keys.every((k) => typeof v[k] === 'number' && Number.isFinite(v[k])) && (v.width as number) > 0 && (v.height as number) > 0
}

function readState(file: string): SavedState {
  let raw: unknown
  try {
    raw = JSON.parse(readText(file) ?? '')
  } catch {
    return {}
  }
  if (!isRecord(raw)) return {}
  const saved: SavedState = {}
  if (isBounds(raw.bounds)) saved.bounds = raw.bounds
  if (typeof raw.front === 'string') saved.front = raw.front
  if (isRecord(raw.urls)) saved.urls = Object.fromEntries(Object.entries(raw.urls).filter((e): e is [string, string] => typeof e[1] === 'string'))
  return saved
}

function saveState() {
  if (win.isDestroyed()) return
  state = { ...state, bounds: win.getNormalBounds(), front: view.front, urls: { ...state.urls, ...Object.fromEntries(lastUrl) } }
  writeJsonAtomic(join(dataDir, 'state.json'), state)
}

// ---- config

const shownViewers = () => config.viewers.filter((v) => v.shown)

function applyGeneral(general: General) {
  nativeTheme.themeSource = general.theme
  app.setLoginItemSettings({ openAtLogin: general.openAtLogin, path: process.execPath, args: app.isPackaged ? [] : [shellDir] })
}

function readNodeVersion(): string | undefined {
  try {
    return execFileSync(nodeCommand, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).trim()
  } catch {
    return undefined
  }
}

function nodeIsNewEnough(): boolean {
  const major = Number(/^v(\d+)\./.exec(readNodeVersion() ?? '')?.[1])
  return major >= MIN_NODE_MAJOR
}

// ---- window and views

function createWindow() {
  win = new BaseWindow({
    ...(state.bounds ?? DEFAULT_SIZE),
    title: APP_NAME,
    icon: join(shellDir, 'assets', 'icon.ico'),
  })
  chrome = createPageView('chrome.html')
  win.contentView.addChildView(chrome)
  chrome.webContents.on('did-finish-load', pushChrome)
  win.on('resize', layout)
  win.on('focus', () => host.send({ type: 'check-standalone' }))
  win.on('close', (event) => {
    if (closing) return
    closing = true
    event.preventDefault()
    if (configError === undefined) saveState()
    void host.stop().finally(() => {
      win.destroy()
      app.quit()
    })
  })
}

// A page of the shell's own (the chrome or the dialog): the only views that get the preload.
function createPageView(file: string): WebContentsView {
  const pageView = new WebContentsView({
    webPreferences: { preload: join(shellDir, 'dist', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  wireKeys(pageView.webContents)
  pageView.webContents.loadFile(join(shellDir, 'dist', file)).catch((err: unknown) => log(`could not load ${file}: ${String(err)}`))
  return pageView
}

function createViewerViews() {
  for (const { id } of shownViewers()) {
    const v = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
    const wc = v.webContents
    const origin = viewerOrigin(id, config.general.port)   // the origin this view was created for
    wc.on('page-title-updated', (_event, title) => {
      if (title) apply({ type: 'title', id, title })
    })
    wc.on('did-navigate', (_event, url) => remember(id, url, origin))
    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) remember(id, url, origin)
    })
    wc.on('will-navigate', (details) => {
      if (isOwnOrigin(details.url, origin) || details.url.startsWith('data:')) return
      details.preventDefault()
      openExternal(details.url)
    })
    wc.setWindowOpenHandler(({ url }) => {
      openExternal(url)
      return { action: 'deny' }
    })
    wireKeys(wc)
    win.contentView.addChildView(v)
    viewerViews.set(id, v)
  }
}

function closeView(v: WebContentsView) {
  win.contentView.removeChildView(v)
  v.webContents.close()
}

function openExternal(url: string) {
  try {
    const { protocol } = new URL(url)
    if (protocol === 'http:' || protocol === 'https:') void shell.openExternal(url)
  } catch {
    // not a URL: nothing to open
  }
}

function isOwnOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin
  } catch {
    return false
  }
}

function remember(id: string, url: string, origin: string) {
  if (!isOwnOrigin(url, origin)) return
  lastUrl.set(id, url)
  saveState()
}

const frontTab = (): Tab | undefined => view.tabs.find((t) => t.id === view.front)
const frontView = () => viewerViews.get(view.front)

function bannerShowing(): boolean {
  const { status } = view.host
  return status === 'down' || status === 'port-taken' || view.tabs.length === 0 || frontTab()?.standalone !== undefined
}

function layout() {
  const [width, height] = win.getContentSize()
  const top = configError !== undefined ? height : STRIP_HEIGHT + (bannerShowing() ? BANNER_HEIGHT : 0)
  chrome.setBounds({ x: 0, y: 0, width, height: top })
  for (const [id, v] of viewerViews) {
    v.setBounds({ x: 0, y: top, width, height: Math.max(height - top, 0) })
    v.setVisible(id === view.front)
  }
  settingsView?.setBounds({ x: 0, y: 0, width, height })
}

function pushChrome() {
  if (chrome.webContents.isDestroyed()) return
  chrome.webContents.send('view', { view, logTail: configError ?? tailLines(logFile, 12) })
}

function render() {
  win.setTitle(frontTab()?.title ?? APP_NAME)
  layout()
  pushChrome()
}

// ---- the view of the shell: every host message and exit goes through here

function apply(event: ShellEvent) {
  const before = view
  view = reduce(view, event)
  render()
  syncViewers(before)
  if (view.front !== before.front && !settingsView) frontView()?.webContents.focus()
}

const isReady = (v: ShellView, id: string) => v.host.status === 'up' && v.tabs.find((t) => t.id === id)?.state === 'ready'

function syncViewers(before: ShellView) {
  for (const tab of view.tabs) {
    const v = viewerViews.get(tab.id)
    if (!v) continue
    if (isReady(view, tab.id)) {
      if (!isReady(before, tab.id) || shownKey.get(tab.id) !== 'viewer') {
        shownKey.set(tab.id, 'viewer')
        const saved = config.general.reopenPages ? state.urls?.[tab.id] : undefined
        load(v, lastUrl.get(tab.id) ?? restorableUrl(saved, tab.id, config.general.port))
      }
      continue
    }
    const page = statusFor(tab)
    if (page && shownKey.get(tab.id) !== page.key) {
      shownKey.set(tab.id, page.key)
      load(v, statusPage(tab.name, page.headline, page.detail))
    }
  }
}

function load(v: WebContentsView, url: string) {
  v.webContents.loadURL(url).catch(() => {
    // a load replaced by the next one, or refused: the page that follows says what is wrong
  })
}

// What a tab that isn't ready shows; undefined keeps the page it already has.
function statusFor(tab: Tab): { key: string; headline: string; detail?: string } | undefined {
  const { host: status } = view
  if (status.status === 'down') {
    const headline = status.exitCode === null ? 'The server could not start. Agent Viewers needs Node 26 or later on PATH.' : `The server stopped (exit code ${status.exitCode}).`
    return { key: `down:${status.exitCode}`, headline }
  }
  if (status.status === 'port-taken') return { key: `port-taken:${status.port}`, headline: `Port ${status.port} is in use. Change it in Settings → General.` }
  if (tab.state === 'failed') return { key: `failed:${tab.error ?? ''}`, headline: `${tab.name} could not start.`, detail: tab.error }
  if (shownKey.get(tab.id) === 'viewer') return undefined
  const what = tab.state === 'installing' ? 'installing its packages' : 'starting'
  return { key: tab.state, headline: `${tab.name} is ${what}…` }
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function statusPage(title: string, headline: string, detail?: string): string {
  const log = tailLines(logFile, 30)
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
:root{color-scheme:light dark}
body{margin:0;padding:24px 32px;font:14px/1.5 'Segoe UI',system-ui,sans-serif;background:#fbfcfc;color:#1d232a}
h1{margin:0 0 8px;font-size:18px;font-weight:600}p{margin:0 0 12px}.detail{color:#c0402e}
pre{margin:0;padding:10px 12px;overflow:auto;font:12px/1.4 'Cascadia Mono',Consolas,monospace;background:#f0f2f4;border-radius:6px}
@media(prefers-color-scheme:dark){body{background:#20262d;color:#e2e7ec}.detail{color:#ff7d6b}pre{background:#171b20}}
</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(headline)}</p>${detail ? `<p class="detail">${escapeHtml(detail)}</p>` : ''}${log ? `<pre>${escapeHtml(log)}</pre>` : ''}</body></html>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

// ---- the host

function startHost() {
  if (!nodeIsNewEnough()) {
    apply({ type: 'host-exit', code: null })
    return
  }
  apply({ type: 'host-spawned', at: Date.now() })
  host.start({ type: 'start', port: config.general.port, apps: shownViewers().map(({ id, dir }) => ({ id, dir })) })
}

// Host stops and starts run one after another, so two requests never overlap.
function onHost(work: () => Promise<void>): Promise<void> {
  const run = hostQueue.then(work)
  hostQueue = run.catch((err: unknown) => log(`host work failed: ${String(err)}`))
  return run
}

function restartHost() {
  onHost(async () => {
    await host.stop()
    startHost()
  }).catch(() => {})   // logged by onHost
}

function onHostMessage(m: HostToShell) {
  if (m.type === 'settings' || m.type === 'saved') {
    for (const waiter of waiters) if (waiter(m)) break
    return
  }
  apply(m)
}

// Sends a request to the host and waits for its reply; undefined when none comes in time.
function request<T extends 'settings' | 'saved'>(message: Extract<ShellToHost, { id: string }>, type: T, timeoutMs: number): Promise<Extract<HostToShell, { type: T }> | undefined> {
  if (!host.running) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const waiter = (m: HostToShell): boolean => {
      if (m.type !== type || m.id !== message.id) return false
      clearTimeout(timer)
      waiters.delete(waiter)
      resolve(m as Extract<HostToShell, { type: T }>)
      return true
    }
    const timer = setTimeout(() => {
      waiters.delete(waiter)
      resolve(undefined)
    }, timeoutMs)
    waiters.add(waiter)
    host.send(message)
  })
}

// ---- keys and the settings overlay

function wireKeys(wc: WebContents) {
  wc.on('before-input-event', (event, input) => {
    if (handleKey(input)) event.preventDefault()
  })
}

function handleKey(input: Input): boolean {
  if (input.type !== 'keyDown' || configError !== undefined) return false
  const key = input.key.length === 1 ? input.key.toLowerCase() : input.key
  const ctrl = input.control && !input.alt && !input.meta
  const bare = !input.control && !input.alt && !input.meta && !input.shift
  if (ctrl && !input.shift && /^[1-9]$/.test(key)) {
    const tab = view.tabs[Number(key) - 1]
    if (tab) apply({ type: 'front', id: tab.id })
    return true
  }
  if (ctrl && key === 'Tab') {
    const at = view.tabs.findIndex((t) => t.id === view.front)
    const next = view.tabs[(at + (input.shift ? -1 : 1) + view.tabs.length) % view.tabs.length]
    if (next) apply({ type: 'front', id: next.id })
    return true
  }
  let action: (() => void) | undefined
  if (ctrl && input.shift && key === 'r') action = restartHost
  else if (ctrl && input.shift && key === 'l') action = openLog
  else if (ctrl && !input.shift && key === ',') action = openSettings
  else if (bare && key === 'F5') action = () => frontView()?.webContents.reload()
  else if (bare && key === 'F12') action = () => frontView()?.webContents.toggleDevTools()
  else if (bare && key === 'Escape' && settingsView) action = closeSettings
  if (!action) return false
  action()
  return true
}

function openLog() {
  void shell.openPath(logFile)
}

function openSettings() {
  if (settingsView) {
    settingsView.webContents.focus()
    return
  }
  settingsView = createPageView('dialog.html')
  settingsView.setBackgroundColor('#00000000')
  win.contentView.addChildView(settingsView)
  layout()
  settingsView.webContents.focus()
}

function closeSettings() {
  if (!settingsView) return
  const closed = settingsView
  settingsView = undefined
  closeView(closed)
  frontView()?.webContents.focus()
}

// ---- what the pages ask for

function registerIpc() {
  ipcMain.on('select-tab', (_event, id: unknown) => {
    if (typeof id === 'string') apply({ type: 'front', id })
  })
  ipcMain.on('dismiss-standalone', (_event, id: unknown) => {
    if (typeof id === 'string') apply({ type: 'dismiss-standalone', id })
  })
  ipcMain.on('start-host-again', restartHost)
  ipcMain.on('restart-host', restartHost)
  ipcMain.on('open-settings', openSettings)
  ipcMain.on('close-settings', closeSettings)
  ipcMain.on('open-log', openLog)
  ipcMain.handle('load-settings', loadSettings)
  ipcMain.handle('pick-folder', async (_event, current: unknown) => {
    const picked = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath: typeof current === 'string' ? current : undefined })
    return picked.canceled ? null : (picked.filePaths[0] ?? null)
  })
  ipcMain.handle('save-settings', (_event, changes: SettingsChanges) => saveSettings(changes))
}

async function loadSettings(): Promise<SettingsSnapshot> {
  const viewers = await Promise.all(config.viewers.map(async (v): Promise<ViewerSettings> => {
    const base = { id: v.id, title: v.title, shown: v.shown, dir: v.dir }
    const tab = view.tabs.find((t) => t.id === v.id)
    if (!v.shown || !tab) return { ...base, state: 'hidden', fields: null }
    const shared = { ...base, version: tab.version, error: tab.error }
    if (view.host.status !== 'up') return { ...shared, state: 'host-down', fields: null }
    const reply = tab.state === 'ready' ? await request({ type: 'settings-get', id: v.id }, 'settings', SETTINGS_REPLY_MS) : undefined
    return { ...shared, state: tab.state, fields: reply?.fields ?? null }
  }))
  return {
    general: config.general,
    viewers,
    hostStartedAt: view.host.startedAt ?? null,
    shellVersion: app.getVersion(),
    nodeVersion: launchNodeVersion ?? 'not found',
  }
}

async function saveSettings(changes: SettingsChanges): Promise<SaveResult> {
  const known = (id: string) => config.viewers.some((v) => v.id === id)
  const problems: Record<string, SettingProblem[]> = {}
  await Promise.all(Object.entries(changes.viewers).filter(([id, c]) => known(id) && c.values && Object.keys(c.values).length > 0).map(async ([id, c]) => {
    const reply = await request({ type: 'settings-save', id, values: c.values! }, 'saved', SAVE_REPLY_MS)
    const found = reply ? reply.problems : [{ key: '', message: 'The server did not answer. Try again.' }]
    if (found.length > 0) problems[id] = found
  }))
  if (Object.keys(problems).length > 0) return { ok: false, problems }

  const next = { general: { ...config.settings.general, ...changes.general }, viewers: { ...config.settings.viewers } }
  for (const [id, c] of Object.entries(changes.viewers)) {
    if (!known(id)) continue
    const override = { ...next.viewers[id] }
    if (c.shown !== undefined) override.shown = c.shown
    if (c.dir !== undefined) override.dir = c.dir
    next.viewers[id] = override
  }
  const checked = mergeConfig(viewersText, JSON.stringify(next), shellDir)
  if (!checked.ok) return { ok: false, problems: { general: [{ key: '', message: checked.error }] } }

  writeJsonAtomic(join(dataDir, 'settings.json'), checked.config.settings)
  const old = config
  config = checked.config
  applyGeneral(config.general)
  const changed = config.general.port !== old.general.port || config.viewers.some((v, i) => v.shown !== old.viewers[i]?.shown || v.dir !== old.viewers[i]?.dir)
  if (changed) {
    await onHost(async () => {
      await host.stop()
      recreateViewerViews()
      startHost()
    })
  }
  return { ok: true }
}

// A new port, a shown tab or a folder takes a new set of views; each keeps its page when it can.
function recreateViewerViews() {
  for (const v of viewerViews.values()) closeView(v)
  viewerViews.clear()
  shownKey.clear()
  for (const [id, url] of lastUrl) if (!shownViewers().some((v) => v.id === id) || !isOwnOrigin(url, viewerOrigin(id, config.general.port))) lastUrl.delete(id)
  view = initialView(shownViewers(), config.general.port, view.front)
  createViewerViews()
  if (settingsView) win.contentView.addChildView(settingsView)   // re-adding puts it back on top
  render()
}
