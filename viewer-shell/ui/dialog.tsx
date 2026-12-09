// The Settings dialog: General, then one section per viewer. A viewer's own settings are drawn from the
// field descriptions it sends, so nothing here knows a viewer's keys.
import { render } from 'preact'
import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { SettingField, SettingProblem } from '../common/contract.ts'
import type { SettingsChanges, SettingsSnapshot, ViewerSettings } from '../common/ui-api.ts'
import type { General, Theme } from '../shell/config.ts'

// ---- what the user has typed, against what the snapshot holds

type DraftValue = string | string[] | null   // a number field is held as the text in its input
type ViewerDraft = { shown: boolean; dir: string; values: Record<string, DraftValue> }
type Draft = { general: Omit<General, 'port'> & { port: string }; viewers: Record<string, ViewerDraft> }
type ViewerChange = SettingsChanges['viewers'][string]
type Loaded = { base: SettingsSnapshot; draft: Draft }

const numberOrNull = (text: string): number | null => {
  const n = Number(text)
  return text.trim() !== '' && Number.isFinite(n) ? n : null
}
const draftValue = (f: SettingField): DraftValue => (f.kind === 'number' ? String(f.value) : f.kind === 'folders' ? [...f.value] : f.value)
const sendValue = (f: SettingField, d: DraftValue): unknown => (f.kind === 'number' ? numberOrNull(d as string) : d)
const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b)

function draftOf(s: SettingsSnapshot): Draft {
  return {
    general: { ...s.general, port: String(s.general.port) },
    viewers: Object.fromEntries(s.viewers.map((v) => [v.id, {
      shown: v.shown,
      dir: v.dir,
      values: Object.fromEntries((v.fields ?? []).map((f) => [f.key, draftValue(f)])),
    }])),
  }
}

function generalChanges(base: General, d: Draft['general']): Partial<General> | undefined {
  const out: Partial<General> = {}
  if (d.theme !== base.theme) out.theme = d.theme
  if (d.openAtLogin !== base.openAtLogin) out.openAtLogin = d.openAtLogin
  if (d.reopenPages !== base.reopenPages) out.reopenPages = d.reopenPages
  const port = numberOrNull(d.port)   // not a number: null, and the main process answers with the problem
  if (port !== base.port) out.port = port as number
  return Object.keys(out).length > 0 ? out : undefined
}

function viewerChanges(base: ViewerSettings, d: ViewerDraft): ViewerChange | undefined {
  const out: ViewerChange = {}
  if (d.shown !== base.shown) out.shown = d.shown
  if (d.dir !== base.dir) out.dir = d.dir
  const values: Record<string, unknown> = {}
  for (const f of base.fields ?? []) {
    const sent = sendValue(f, d.values[f.key])
    if (differs(sent, f.value)) values[f.key] = sent
  }
  if (Object.keys(values).length > 0) out.values = values
  return Object.keys(out).length > 0 ? out : undefined
}

function changesOf({ base, draft }: Loaded): SettingsChanges {
  const viewers: SettingsChanges['viewers'] = {}
  for (const v of base.viewers) {
    const change = viewerChanges(v, draft.viewers[v.id])
    if (change) viewers[v.id] = change
  }
  const general = generalChanges(base.general, draft.general)
  return general ? { general, viewers } : { viewers }
}

const sectionCount = (c: SettingsChanges) => (c.general ? 1 : 0) + Object.keys(c.viewers).length

// After a save with problems, the viewers that answered with none have written their field values. The
// shell-owned rows and General are written only when no viewer had a problem, so they stay as they were.
function withSavedValues(base: SettingsSnapshot, sent: SettingsChanges, problems: Record<string, SettingProblem[]>): SettingsSnapshot {
  return {
    ...base,
    viewers: base.viewers.map((v) => {
      const values = sent.viewers[v.id]?.values
      if (!values || problems[v.id] || !v.fields) return v
      return { ...v, fields: v.fields.map((f) => (f.key in values ? ({ ...f, value: values[f.key] } as SettingField) : f)) }
    }),
  }
}

// ---- words

const STATE_WORDS: Record<ViewerSettings['state'], string> = {
  installing: 'Installing', starting: 'Starting', ready: 'Ready', failed: 'Failed', 'host-down': 'Server stopped', hidden: 'Hidden',
}
const stateText = (v: ViewerSettings) => (v.state === 'ready' && v.version ? `Ready, ${v.version}` : STATE_WORDS[v.state])
const toneOf = (v: ViewerSettings) => (v.state === 'failed' ? 'tone-failed' : v.id === 'tree' ? 'tone-tree' : v.id === 'agentics' ? 'tone-agentics' : '')
const THEMES: [Theme, string][] = [['system', 'Windows'], ['light', 'Light'], ['dark', 'Dark']]

function uptimeText(startedAt: number | null, now: number): string {
  if (startedAt === null) return 'Not running'
  const minutes = Math.max(0, Math.floor((now - startedAt) / 60_000))
  return `Running for ${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

function footerNote(count: number): string {
  if (count === 0) return "Saving a viewer's settings reloads its tab."
  return count === 1 ? '1 section with unsaved changes' : `${count} sections with unsaved changes`
}

// ---- small controls

function Row({ labelFor, problemId, label, hint, path, problem, stack, children }: {
  labelFor?: string; problemId?: string; label?: string; hint?: string; path?: string; problem?: string; stack?: boolean; children?: ComponentChildren
}) {
  return (
    <div class={stack ? 'row stack' : 'row'}>
      {label !== undefined && (labelFor ? <label for={labelFor}>{label}</label> : <span class="label">{label}</span>)}
      {hint && <span class="hint">{hint}</span>}
      {path !== undefined && <span class="hint path">{path}</span>}
      <div class="control">{children}</div>
      {problem && <p class="problem" id={problemId}>{problem}</p>}
    </div>
  )
}

function Switch({ id, checked, onChange }: { id: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <span class="switch">
      <input type="checkbox" id={id} checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />
      <span />
    </span>
  )
}

function Group({ name, children }: { name: string; children: ComponentChildren }) {
  return (
    <div class="group">
      <h4>{name}</h4>
      {children}
    </div>
  )
}

function Head({ title, blurb, status }: { title: string; blurb?: string; status?: { tone: string; text: string } }) {
  return (
    <div class="head">
      <h3>{title}</h3>
      {blurb && <p>{blurb}</p>}
      {status && <p><span class={`status ${status.tone}`}><span class="lamp" />{status.text}</span></p>}
    </div>
  )
}

const pick = async (current: string | null, then: (path: string) => void) => {
  const path = await window.shell.pickFolder(current)
  if (path !== null) then(path)
}

// ---- General

function GeneralSection({ draft, base, now, problems, onChange }: {
  draft: Draft['general']; base: SettingsSnapshot; now: number; problems: SettingProblem[]; onChange: (patch: Partial<Draft['general']>) => void
}) {
  return (
    <>
      <Head title="General" blurb="How the window looks and starts, and the server both viewers run in." />
      {problems.map((p, i) => <p class="section-problem" key={i}>{p.message}</p>)}
      <Group name="Appearance">
        <Row label="Theme" hint="Both viewers follow this. The Agentics viewer's own theme switch still wins inside its tab.">
          <div class="seg" role="group" aria-label="Theme">
            {THEMES.map(([theme, text]) => (
              <button type="button" key={theme} aria-pressed={draft.theme === theme} onClick={() => onChange({ theme })}>{text}</button>
            ))}
          </div>
        </Row>
      </Group>
      <Group name="Startup">
        <Row labelFor="general-login" label="Open when I sign in to Windows">
          <Switch id="general-login" checked={draft.openAtLogin} onChange={(openAtLogin) => onChange({ openAtLogin })} />
        </Row>
        <Row labelFor="general-reopen" label="Reopen the pages I had open" hint="Each tab goes back to the session or effort it showed when you closed the window.">
          <Switch id="general-reopen" checked={draft.reopenPages} onChange={(reopenPages) => onChange({ reopenPages })} />
        </Row>
      </Group>
      <Group name="Server">
        <Row labelFor="general-port" label="Port" hint="Both viewers are served on this port. Saving a new one restarts the server.">
          <input type="number" id="general-port" min={1} max={65535} value={draft.port} onInput={(e) => onChange({ port: e.currentTarget.value })} />
        </Row>
        <Row label={uptimeText(base.hostStartedAt, now)} hint="Restarting picks up code changes in both viewers and reloads both tabs.">
          <button type="button" class="btn quiet" onClick={() => window.shell.openLog()}>Open log</button>
          <button type="button" class="btn" onClick={() => window.shell.restartHost()}>Restart server</button>
        </Row>
      </Group>
    </>
  )
}

// ---- a viewer

function FieldRow({ section, field, value, problem, onChange }: {
  section: string; field: SettingField; value: DraftValue; problem?: string; onChange: (value: DraftValue) => void
}) {
  const id = `field-${section}-${field.key}`
  if (field.kind === 'number') {
    return (
      <Row labelFor={id} problemId={`${id}-problem`} label={field.label} hint={field.hint} problem={problem}>
        <input
          type="number" id={id} min={field.min} max={field.max} value={value as string}
          aria-invalid={problem ? 'true' : undefined} aria-describedby={problem ? `${id}-problem` : undefined}
          onInput={(e) => onChange(e.currentTarget.value)}
        />
        {field.unit && <span class="unit">{field.unit}</span>}
      </Row>
    )
  }
  if (field.kind === 'folders') {
    const paths = value as string[]
    return (
      <Row stack label={field.label} hint={field.hint} problem={problem}>
        {(paths.length > 0 || field.canAdd) && (
          <ul class="folders">
            {paths.map((path, i) => (
              <li key={`${i}:${path}`}>
                <span class="path">{path}</span>
                <button type="button" class="btn quiet" aria-label={`Remove ${path}`} onClick={() => onChange(paths.filter((_, j) => j !== i))}>Remove</button>
              </li>
            ))}
            {field.canAdd && (
              <li class="add">
                <button type="button" class="btn quiet" onClick={() => pick(null, (path) => onChange([...paths, path]))}>Add folder…</button>
              </li>
            )}
          </ul>
        )}
      </Row>
    )
  }
  const path = value as string | null
  if (field.emptyLabel === undefined) {
    return (
      <Row label={field.label} hint={field.hint} path={path ?? 'No folder'} problem={problem}>
        <button type="button" class="btn" onClick={() => pick(path, onChange)}>Change…</button>
      </Row>
    )
  }
  const name = id
  return (
    <div class="row stack" role="radiogroup" aria-label={field.label}>
      <label class="radio">
        <input type="radio" name={name} checked={path === null} onClick={() => onChange(null)} />
        <span>{field.emptyLabel}{field.emptyHint && <span class="sub">{field.emptyHint}</span>}</span>
      </label>
      <label class="radio">
        <input
          type="radio" name={name} checked={path !== null}
          onClick={(e) => {
            if (path !== null) return
            e.preventDefault()   // stays on the empty choice until a folder is picked
            pick(null, onChange)
          }}
        />
        <span>{field.label}{field.hint && <span class="sub">{field.hint}</span>}</span>
      </label>
      {path !== null && (
        <div class="picked">
          <span class="path">{path}</span>
          <button type="button" class="btn quiet" onClick={() => pick(path, onChange)}>Change…</button>
        </div>
      )}
      {problem && <p class="problem">{problem}</p>}
    </div>
  )
}

// Groups in the order they first appear in the viewer's fields.
function groupsOf(fields: SettingField[]): [string, SettingField[]][] {
  const groups = new Map<string, SettingField[]>()
  for (const f of fields) groups.set(f.group, [...(groups.get(f.group) ?? []), f])
  return [...groups]
}

function NotReady({ viewer }: { viewer: ViewerSettings }) {
  const restart = <button type="button" class="btn" onClick={() => window.shell.restartHost()}>Restart server</button>
  switch (viewer.state) {
    case 'hidden': return <p class="note-line">Turn on Show this tab to change these settings.</p>
    case 'failed': return <p class="note-line">{viewer.title} failed to start{viewer.error ? `: ${viewer.error}` : '.'}{restart}</p>
    case 'host-down': return <p class="note-line">The server isn't running.{restart}</p>
    default: return <p class="note-line">{viewer.title} is starting. Its settings appear when it's ready.</p>
  }
}

function ViewerSection({ viewer, draft, problems, onChange, onValue }: {
  viewer: ViewerSettings; draft: ViewerDraft; problems: SettingProblem[]
  onChange: (patch: Partial<ViewerDraft>) => void; onValue: (key: string, value: DraftValue) => void
}) {
  const fields = viewer.state === 'ready' ? viewer.fields : null
  const known = new Set((fields ?? []).map((f) => f.key))
  const forSection = problems.filter((p) => p.key === '' || !known.has(p.key))
  const forField = (key: string) => problems.filter((p) => p.key === key).map((p) => p.message).join(' ') || undefined
  const id = `view-${viewer.id}`
  return (
    <>
      <Head title={viewer.title} status={{ tone: toneOf(viewer), text: stateText(viewer) }} />
      {forSection.map((p, i) => <p class="section-problem" key={i}>{p.message}</p>)}
      <Group name="Tab">
        <Row labelFor={`${id}-show`} label="Show this tab">
          <Switch id={`${id}-show`} checked={draft.shown} onChange={(shown) => onChange({ shown })} />
        </Row>
        <Row label="Folder" path={draft.dir}>
          <button type="button" class="btn" onClick={() => pick(draft.dir, (dir) => onChange({ dir }))}>Change…</button>
        </Row>
      </Group>
      {fields
        ? groupsOf(fields).map(([name, inGroup]) => (
          <Group name={name} key={name}>
            {inGroup.map((f) => (
              <FieldRow key={f.key} section={viewer.id} field={f} value={draft.values[f.key]} problem={forField(f.key)} onChange={(v) => onValue(f.key, v)} />
            ))}
          </Group>
        ))
        : <NotReady viewer={viewer} />}
    </>
  )
}

// ---- the frame and the page

function trapTab(e: KeyboardEvent) {
  if (e.key !== 'Tab') return
  const stops = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button, input, select, textarea')].filter((el) => el.tabIndex >= 0 && !el.hasAttribute('disabled'))
  const first = stops[0]
  const last = stops[stops.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

function Frame({ entries, selected, onSelect, about, note, canSave, onSave, children }: {
  entries: { id: string; name: string; state: ComponentChildren; tone?: string; dirty: boolean }[]
  selected: string; onSelect: (id: string) => void; about?: ComponentChildren
  note: string; canSave: boolean; onSave: () => void; children: ComponentChildren
}) {
  const move = (e: KeyboardEvent) => {
    const at = entries.findIndex((entry) => entry.id === selected)
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? entries.length - 1 : undefined
    if (to === undefined || to < 0 || to >= entries.length) return
    e.preventDefault()
    onSelect(entries[to].id)
    document.getElementById(`tab-${entries[to].id}`)?.focus()
  }
  return (
    <div class="scrim">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title" onKeyDown={trapTab}>
        <div class="rail">
          <h2 id="settings-title">Settings</h2>
          <div class="sections" role="tablist" aria-orientation="vertical" aria-label="Settings sections" onKeyDown={move}>
            {entries.map((entry) => (
              <button
                type="button" role="tab" key={entry.id} id={`tab-${entry.id}`} aria-controls="panel"
                class={`section-link ${entry.tone ?? ''}`} aria-selected={entry.id === selected} tabIndex={entry.id === selected ? 0 : -1}
                onClick={() => onSelect(entry.id)}
              >
                <span class="name">{entry.name}</span>
                <span class="state">{entry.state}</span>
                {entry.dirty && <span class="dirty" title="Unsaved changes" />}
              </button>
            ))}
          </div>
          {about && <p class="about">{about}</p>}
        </div>
        <div class="content" id="panel" role="tabpanel" aria-labelledby={`tab-${selected}`}>{children}</div>
        <footer class="foot">
          <span class="note">{note}</span>
          <button type="button" class="btn" onClick={() => window.shell.closeSettings()}>Cancel</button>
          <button type="button" class="btn primary" disabled={!canSave} onClick={onSave}>Save</button>
        </footer>
      </div>
    </div>
  )
}

const GENERAL_ENTRY = { id: 'general', name: 'General', state: 'Window, theme, server' }

function App() {
  const [loaded, setLoaded] = useState<Loaded>()
  const [loadError, setLoadError] = useState<string>()
  const [section, setSection] = useState('general')
  const [problems, setProblems] = useState<Record<string, SettingProblem[]>>({})
  const [saving, setSaving] = useState(false)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    document.getElementById('tab-general')?.focus()
    window.shell.loadSettings().then(
      (base) => setLoaded({ base, draft: draftOf(base) }),
      (err: unknown) => setLoadError(`Could not load the settings: ${err instanceof Error ? err.message : String(err)}`),
    )
    const tick = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(tick)
  }, [])

  if (!loaded) {
    return (
      <Frame entries={[{ ...GENERAL_ENTRY, dirty: false }]} selected="general" onSelect={() => {}} note={footerNote(0)} canSave={false} onSave={() => {}}>
        <p class="loading">{loadError ?? 'Loading settings…'}</p>
      </Frame>
    )
  }

  const { base, draft } = loaded
  const changes = changesOf(loaded)
  const count = sectionCount(changes)
  const editDraft = (fn: (d: Draft) => Draft) => setLoaded((l) => l && { ...l, draft: fn(l.draft) })
  const dropProblems = (id: string, keep: (p: SettingProblem) => boolean) => setProblems((p) => (p[id] ? { ...p, [id]: p[id].filter(keep) } : p))
  const viewer = base.viewers.find((v) => v.id === section)

  const save = async () => {
    setSaving(true)
    try {
      const result = await window.shell.saveSettings(changes)
      if (result.ok) {
        window.shell.closeSettings()
        return
      }
      setProblems(result.problems)
      setLoaded((l) => l && { ...l, base: withSavedValues(l.base, changes, result.problems) })
    } catch (err) {
      setProblems({ general: [{ key: '', message: `Could not save: ${err instanceof Error ? err.message : String(err)}` }] })
    } finally {
      setSaving(false)
    }
  }

  const entries = [
    { ...GENERAL_ENTRY, dirty: changes.general !== undefined },
    ...base.viewers.map((v) => ({
      id: v.id, name: v.title, tone: toneOf(v), dirty: v.id in changes.viewers,
      state: <><span class="lamp" />{stateText(v)}</>,
    })),
  ]

  return (
    <Frame
      entries={entries} selected={section} onSelect={setSection}
      about={<>Agent Viewers {base.shellVersion}<br />Node {base.nodeVersion}</>}
      note={footerNote(count)} canSave={count > 0 && !saving} onSave={save}
    >
      {viewer ? (
        <ViewerSection
          key={viewer.id} viewer={viewer} draft={draft.viewers[viewer.id]} problems={problems[viewer.id] ?? []}
          onChange={(patch) => editDraft((d) => ({ ...d, viewers: { ...d.viewers, [viewer.id]: { ...d.viewers[viewer.id], ...patch } } }))}
          onValue={(key, value) => {
            dropProblems(viewer.id, (p) => p.key !== key)
            editDraft((d) => ({ ...d, viewers: { ...d.viewers, [viewer.id]: { ...d.viewers[viewer.id], values: { ...d.viewers[viewer.id].values, [key]: value } } } }))
          }}
        />
      ) : (
        <GeneralSection
          base={base} draft={draft.general} now={now} problems={problems.general ?? []}
          onChange={(patch) => {
            dropProblems('general', () => false)
            editDraft((d) => ({ ...d, general: { ...d.general, ...patch } }))
          }}
        />
      )}
    </Frame>
  )
}

render(<App />, document.getElementById('root')!)
