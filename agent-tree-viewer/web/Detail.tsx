import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { AgentNode, ModelUsage, NodeDetail, Plan, PlanState, SessionSnapshot, StepStatus } from '../shared/model.ts'
import { sessionsUnder } from '../shared/tree.ts'
import { Elapsed } from './clock.tsx'
import { ROOT, STATUS_WORD } from './layout.ts'
import { markdownHtml } from './markdown.ts'
import { roleIcon } from './role-icon.ts'
import { Stream, latestInView } from './Stream.tsx'
import { clockTime } from './time.ts'
import { UsageList, dollars, modelName, totalCost } from './Usage.tsx'

const REFRESH_MS = 1500

type Props = {
  snap: SessionSnapshot
  id: string
  // The server's clock minus the page's.
  skew: number
  onPick: (id: string | undefined) => void
}

// The full transcript facts of one card, read again while the pane is open so it stays live.
function useDetail(sessionId: string, id: string): { detail: NodeDetail | undefined; problem: string | undefined } {
  const [state, setState] = useState<{ detail: NodeDetail | undefined; problem: string | undefined }>({ detail: undefined, problem: undefined })
  useEffect(() => {
    let stop = false
    let seen: string | undefined
    setState({ detail: undefined, problem: undefined })
    const load = () =>
      fetch(`/api/sessions/${encodeURIComponent(sessionId)}/nodes/${encodeURIComponent(id)}`)
        .then(async res => {
          if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? `The server answered ${res.status}`)
          return res.text()
        })
        .then(body => {
          if (stop) return
          // An answer that says what the last one said leaves the pane as it is.
          if (body === seen) setState(s => (s.problem === undefined ? s : { detail: s.detail, problem: undefined }))
          else {
            seen = body
            setState({ detail: JSON.parse(body) as NodeDetail, problem: undefined })
          }
        })
        .catch((err: unknown) => !stop && setState(s => ({ detail: s.detail, problem: String(err instanceof Error ? err.message : err) })))
    void load()
    const timer = setInterval(load, REFRESH_MS)
    return () => {
      stop = true
      clearInterval(timer)
    }
  }, [sessionId, id])
  return state
}

function AgentLink({ agent, onPick }: { agent: AgentNode; onPick: (id: string) => void }) {
  return (
    <button class={`agent-link ${agent.status}`} onClick={() => onPick(agent.id)}>
      <span class="status-dot" />
      <span class="agent-link-name">{agent.description}</span>
    </button>
  )
}

function roleBadge(role: string) {
  const src = roleIcon(role)
  return src === undefined ? undefined : <img class="role-badge" src={src} alt="" />
}

// What a run dispatched, in the order it did: each session's work, role, model and how it stands.
function RunSessions({ sessions, skew, onPick }: { sessions: readonly AgentNode[]; skew: number; onPick: (id: string) => void }) {
  if (sessions.length === 0) return <p class="quiet-inline">The run has dispatched no sessions yet.</p>
  return (
    <ol class="run-sessions" aria-label="Dispatched sessions">
      {sessions.map(s =>
        s.kind !== 'dispatched' ? null : (
          <li key={s.id}>
            <button class={`run-session ${s.status}`} onClick={() => onPick(s.id)} title={s.thread}>
              <span class="status-dot" />
              <span class="run-session-work">{s.description}</span>
              <span class="run-session-time">{s.status === 'running' ? <Elapsed from={s.startedAt} skew={skew} /> : STATUS_WORD[s.status]}</span>
              <span class="run-session-role">{roleBadge(s.role) ?? '› '}{s.role || 'agent'}</span>
              <span class="run-session-model">{[s.model, s.effort].filter(Boolean).join(' ')}</span>
            </button>
          </li>
        ),
      )}
    </ol>
  )
}

function Cost({ rows }: { rows: readonly ModelUsage[] }) {
  if (rows.length === 0) return <>none yet</>
  const { total, partial } = totalCost(rows)
  return (
    <>
      {dollars(total)}
      {partial && '+'}
      <span class="fact-aside">{rows.map(r => modelName(r.model)).join(', ')}</span>
    </>
  )
}

const PLAN_WORD: Record<PlanState, string> = {
  drafting: 'being drafted',
  awaiting: 'waiting on your approval',
  approved: 'approved',
  rejected: 'sent back',
  exited: 'left unapproved',
}

const HEIGHTS_KEY = 'agent-tree-viewer:plan-heights'
const MIN_HEIGHT = 48

function storedHeight(id: string): number | undefined {
  try {
    const h = (JSON.parse(localStorage.getItem(HEIGHTS_KEY) ?? '{}') as Record<string, unknown>)[id]
    return typeof h === 'number' && h >= MIN_HEIGHT ? h : undefined
  } catch {
    return undefined
  }
}

function storeHeight(id: string, height: number): void {
  try {
    const all = JSON.parse(localStorage.getItem(HEIGHTS_KEY) ?? '{}') as Record<string, unknown>
    localStorage.setItem(HEIGHTS_KEY, JSON.stringify({ ...all, [id]: height }))
  } catch {
    // Storage blocked: the height lasts until the page reloads.
  }
}

// A scrolling box with a grip under it that drags its height, remembered in this browser per `id`.
// Until it is dragged, the stylesheet's max-height sizes it, so a short list stays short.
function Resizable({ id, class: cls, children }: { id: string; class: string; children: ComponentChildren }) {
  const [height, setHeight] = useState(() => storedHeight(id))
  const boxRef = useRef<HTMLDivElement>(null)
  const grab = (e: PointerEvent) => {
    const box = boxRef.current
    if (box === null) return
    e.preventDefault()
    const grip = e.currentTarget as HTMLElement
    grip.setPointerCapture(e.pointerId)
    const startY = e.clientY
    const startHeight = box.getBoundingClientRect().height
    const move = (m: PointerEvent) => setHeight(Math.max(MIN_HEIGHT, Math.min(window.innerHeight * 0.8, startHeight + m.clientY - startY)))
    const drop = () => {
      grip.removeEventListener('pointermove', move)
      grip.removeEventListener('pointerup', drop)
      grip.removeEventListener('pointercancel', drop)
      storeHeight(id, box.getBoundingClientRect().height)
    }
    grip.addEventListener('pointermove', move)
    grip.addEventListener('pointerup', drop)
    grip.addEventListener('pointercancel', drop)
  }
  return (
    <>
      <div class={cls} ref={boxRef} style={height === undefined ? undefined : { height: `${height}px`, maxHeight: 'none' }}>
        {children}
      </div>
      <div class="plan-grip" onPointerDown={grab} title="Drag to resize" aria-hidden="true" />
    </>
  )
}

type StepRow ={ key: string; text: string; status: StepStatus; running?: string }

// A list of steps with how far it got, the step in progress named in the head.
function StepsBlock({ label, rows, at, opened }: { label: string; rows: readonly StepRow[]; at?: number; opened: boolean }) {
  const [open, setOpen] = useState(opened)
  const done = rows.filter(s => s.status === 'completed').length
  const now = rows.find(s => s.status === 'in_progress')
  return (
    <section class={`plan ${done === rows.length ? 'approved' : 'drafting'}`}>
      <button class="plan-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span class="plan-label">{label}</span>
        <span class="plan-title">{now === undefined ? (done === rows.length ? 'all done' : 'nothing in progress') : (now.running ?? now.text)}</span>
        <span class="plan-state">
          {done} of {rows.length} done{at === undefined ? '' : ` · ${clockTime(at)}`}
        </span>
        <span class="link plan-toggle">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <Resizable id={label} class="plan-steps">
          <ol>
            {rows.map(s => (
              <li key={s.key} class={`plan-step ${s.status}`}>
                <span class="plan-mark" aria-label={s.status.replace('_', ' ')} />
                <span class="plan-step-text">{s.text}</span>
              </li>
            ))}
          </ol>
        </Resizable>
      )}
    </section>
  )
}

// A plan written in plan mode, named by its first heading, the document on demand.
function PlanBlock({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState(false)
  const html = useMemo(() => (open ? markdownHtml(plan.text) : ''), [open, plan.text])
  const title = /^#{1,6}\s+(.+)$/m.exec(plan.text)?.[1]?.trim()
  return (
    <section class={`plan ${plan.state}`}>
      <button class="plan-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span class="plan-label">Plan mode</span>
        <span class="plan-title">{title ?? (plan.text.trim() === '' ? 'nothing written yet' : 'untitled')}</span>
        <span class="plan-state">
          {PLAN_WORD[plan.state]} · {clockTime(plan.at)}
        </span>
        <span class="link plan-toggle">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <Resizable id="Plan mode" class="plan-body">
          {plan.text.trim() !== '' && <div class="plan-text" dangerouslySetInnerHTML={{ __html: html }} />}
          <p class="usage-note plan-source">
            {plan.fromFile ? `From ${plan.file}` : `From the transcript: ${plan.file === undefined ? 'there is no plan file' : `${plan.file} is gone`}`}
          </p>
        </Resizable>
      )}
    </section>
  )
}

type SummaryProps = {
  snap: SessionSnapshot
  agent: AgentNode | undefined
  detail: NodeDetail | undefined
  spawned: readonly AgentNode[]
  skew: number
  onPick: (id: string | undefined) => void
}

// The facts and cost, pinned above the activity: one compact grid, the breakdown on demand.
function Summary({ snap, agent, detail, spawned, skew, onPick }: SummaryProps) {
  const [open, setOpen] = useState(false)
  const parent = agent?.parentId === undefined ? undefined : snap.agents[agent.parentId]
  return (
    <div class="summary">
      <dl class="fact-grid">
        {agent !== undefined && (
          <>
            <div class="fact">
              <dt>{agent.kind === 'run' && agent.starts > 1 ? 'Latest start' : 'Started'}</dt>
              <dd>{clockTime(agent.startedAt)}</dd>
            </div>
            <div class="fact">
              <dt>{agent.endedAt === undefined ? 'Running for' : 'Ended'}</dt>
              <dd>{agent.endedAt === undefined ? <Elapsed from={agent.startedAt} skew={skew} /> : clockTime(agent.endedAt)}</dd>
            </div>
            <div class="fact">
              <dt>{agent.kind === 'dispatched' ? 'Dispatched by' : agent.kind === 'run' ? 'Started by' : agent.kind === 'group' ? 'Part of' : 'Spawned by'}</dt>
              <dd>
                {parent === undefined ? (
                  <button class="link" onClick={() => onPick(ROOT)}>
                    the main loop
                  </button>
                ) : (
                  <AgentLink agent={parent} onPick={onPick} />
                )}
              </dd>
            </div>
          </>
        )}
        {agent?.kind === 'run' && (
          <>
            {agent.starts > 1 && (
              <div class="fact">
                <dt>Starts</dt>
                <dd>{agent.starts}</dd>
              </div>
            )}
            <div class="fact">
              <dt>Last heartbeat</dt>
              <dd><Elapsed from={agent.heartbeatAt} skew={skew} /> ago</dd>
            </div>
            {agent.pid !== undefined && (
              <div class="fact">
                <dt>Process</dt>
                <dd>pid {agent.pid}</dd>
              </div>
            )}
          </>
        )}
        {agent?.kind === 'dispatched' && (
          <>
            <div class="fact">
              <dt>Role</dt>
              <dd>{roleBadge(agent.role)}{agent.role || 'agent'}</dd>
            </div>
            <div class="fact">
              <dt>Model</dt>
              <dd>{[agent.model, agent.effort].filter(Boolean).join(' ') || 'unknown'}</dd>
            </div>
          </>
        )}
        {agent?.kind !== 'run' && agent?.kind !== 'group' && (
          <div class="fact">
            <dt>Tool calls</dt>
            <dd>{agent?.toolCount ?? snap.main.toolCount}</dd>
          </div>
        )}
        {spawned.length > 0 && (
          <div class="fact">
            <dt>Spawned</dt>
            <dd>{spawned.length === 1 ? 'one agent' : `${spawned.length} agents`}</dd>
          </div>
        )}
        {detail !== undefined && (
          <div class="fact wide">
            <dt>{agent === undefined ? 'Cost, main loop' : 'Cost'}</dt>
            <dd>
              <Cost rows={detail.usage} />
            </dd>
          </div>
        )}
        {detail?.sessionUsage !== undefined && (
          <div class="fact wide">
            <dt>Cost, whole session</dt>
            <dd>
              <Cost rows={detail.sessionUsage} />
            </dd>
          </div>
        )}
      </dl>
      <button class="link more" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide the breakdown' : spawned.length > 0 ? 'Cost details, spawned agents' : 'Cost details'}
      </button>
      {open && (
        <div class="summary-more">
          {spawned.length > 0 && (
            <section>
              <h3>Spawned {spawned.length === 1 ? 'one agent' : `${spawned.length} agents`}</h3>
              <ul class="agent-links">
                {spawned.map(c => (
                  <li key={c.id}>
                    <AgentLink agent={c} onPick={onPick} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {detail !== undefined && (
            <section>
              <h3>{agent === undefined ? 'Models and cost, main loop' : 'Models and cost'}</h3>
              <UsageList rows={detail.usage} />
              {detail.sessionUsage !== undefined && (
                <>
                  <h4 class="usage-sub">Whole session, every agent included</h4>
                  <UsageList rows={detail.sessionUsage} />
                </>
              )}
              <p class="usage-note">Estimated at Anthropic’s list prices for the API.</p>
            </section>
          )}
          {agent !== undefined && <p class="usage-note">Agent id {agent.id}</p>}
        </div>
      )}
    </div>
  )
}

export function Detail({ snap, id, skew, onPick }: Props) {
  const { detail, problem } = useDetail(snap.id, id)
  const bodyRef = useRef<HTMLDivElement>(null)
  // Whether the latest step was in view as of the last frame drawn or the last scroll: the stream
  // follows new steps only then, so reading further up is never pulled away.
  const followRef = useRef(true)
  // The detail last drawn: a click that opens a call grows the stream too, but only news follows.
  const drawnRef = useRef<NodeDetail | undefined>(undefined)
  const [atLatest, setAtLatest] = useState(true)
  useEffect(() => {
    followRef.current = true
  }, [id])
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (body === null) return
    if (followRef.current && detail !== drawnRef.current) body.scrollTop = body.scrollHeight
    drawnRef.current = detail
    followRef.current = latestInView(body)
    setAtLatest(followRef.current)
  })

  const agent = id === ROOT ? undefined : snap.agents[id]
  if (id !== ROOT && agent === undefined) return null
  // A run or a group has no transcript: it shows the sessions below it instead.
  const plate = agent?.kind === 'run' || agent?.kind === 'group'
  const spawned = plate
    ? sessionsUnder(snap.agents, id)
    : Object.values(snap.agents)
        .filter(a => (id === ROOT ? a.parentId === undefined : a.parentId === id))
        .sort((a, b) => a.startedAt - b.startedAt)
  const onScroll = () => {
    const body = bodyRef.current
    if (body === null) return
    followRef.current = latestInView(body)
    setAtLatest(followRef.current)
  }
  const jump = () => {
    const body = bodyRef.current
    if (body !== null) body.scrollTop = body.scrollHeight
  }

  return (
    <aside class="detail" aria-label="Details">
      <header class="detail-head">
        <div class="detail-top">
          {agent === undefined ? (
            snap.main.live ? (
              <p class="status-line running">
                <span class="status-dot" />
                <span>{snap.main.waitingFor === undefined ? 'running' : 'waiting on you'}</span>
                <span class="status-time">the session’s main loop</span>
              </p>
            ) : (
              <p class="status-line main">The session’s main loop</p>
            )
          ) : (
            <p class={`status-line ${agent.status}`}>
              <span class="status-dot" />
              <span>{STATUS_WORD[agent.status]}</span>
              <span class="status-time"><Elapsed from={agent.startedAt} to={agent.endedAt} skew={skew} /></span>
            </p>
          )}
          <button class="close" onClick={() => onPick(undefined)} aria-label="Close details" title="Close (Esc)">
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2 2 L10 10 M10 2 L2 10" />
            </svg>
          </button>
        </div>
        <h2>{agent?.description ?? snap.title}</h2>
        <p class="detail-sub">{agent?.type ?? snap.project.path}</p>
        <Summary snap={snap} agent={agent} detail={detail} spawned={plate ? [] : spawned} skew={skew} onPick={onPick} />
        {detail?.tasks !== undefined && (
          <StepsBlock label="Plan" opened rows={detail.tasks.map(t => ({ key: t.id, text: t.subject, status: t.status, ...(t.activeForm !== undefined ? { running: t.activeForm } : {}) }))} />
        )}
        {detail?.checklist !== undefined && detail.checklist.steps.length > 0 && (
          <StepsBlock label="Steps" opened={detail.tasks === undefined} rows={detail.checklist.steps.map((s, i) => ({ key: String(i), ...s }))} at={detail.checklist.at} />
        )}
        {detail?.plan !== undefined && <PlanBlock plan={detail.plan} />}
      </header>

      <div class="detail-body" ref={bodyRef} onScroll={onScroll} aria-label="Activity">
        {problem !== undefined && <p class="problem">Could not load the details: {problem}</p>}
        {detail === undefined && problem === undefined && <p class="quiet-inline">Reading the transcript…</p>}
        {plate && <RunSessions sessions={spawned} skew={skew} onPick={onPick} />}
        {detail !== undefined && !plate && <Stream sessionId={snap.id} nodeId={id} steps={detail.steps} agent={agent} main={snap.main} spawned={spawned} skew={skew} onPick={onPick} />}
      </div>
      {!atLatest && detail !== undefined && (
        <button class="jump" onClick={jump} aria-label="Jump to the latest" title="Jump to the latest">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 3v10M3.5 8.5 8 13l4.5-4.5" />
          </svg>
        </button>
      )}
    </aside>
  )
}
