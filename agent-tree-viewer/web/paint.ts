// Paints the tree on a canvas: wires, cards, fold marks. Knows nothing of zoom or input; the
// caller sets the transform and says where every card is this frame.

import type { AgentNode, AgentStatus, DispatchedNode, GroupNode, RunNode, SessionSnapshot } from '../shared/model.ts'
import { DECK_STEP, FOLD_R, NODE_H, NODE_W, ROOT, STATUS_WORD, current, elapsed, foldCentre, slot } from './layout.ts'
import type { Deck, Placed } from './layout.ts'
import { roleImage } from './role-icon.ts'

export type Palette = {
  card: string
  cardEdge: string
  ink: string
  muted: string
  line: string
  select: string
  status: Record<AgentStatus, string>
  // The family of an agentics run: the run's own plate, and the edge of every session it dispatched.
  headless: string
  headlessWash: string
  lift: string
}

const TOKENS = ['card', 'card-edge', 'ink', 'muted', 'line', 'select', 'live', 'ok', 'bad', 'off', 'headless', 'headless-wash', 'lift'] as const

export function readPalette(el: Element): Palette {
  const style = getComputedStyle(el)
  const t = Object.fromEntries(TOKENS.map(k => [k, style.getPropertyValue(`--${k}`).trim()])) as Record<(typeof TOKENS)[number], string>
  return {
    card: t.card,
    cardEdge: t['card-edge'],
    ink: t.ink,
    muted: t.muted,
    line: t.line,
    select: t.select,
    status: { running: t.live, completed: t.ok, failed: t.bad, killed: t.off },
    headless: t.headless,
    headlessWash: t['headless-wash'],
    lift: t.lift,
  }
}

const SANS = '"Sofia Sans Semi Condensed", "Segoe UI", system-ui, sans-serif'
const MONO = '"JetBrains Mono", "Cascadia Mono", Consolas, monospace'
const FONT = {
  title: `600 15px ${SANS}`,
  role: `600 13px ${SANS}`,
  meta: `400 13px ${SANS}`,
  time: `500 13px ${SANS}`,
  doing: `400 12px ${MONO}`,
  rootTitle: `700 18px ${SANS}`,
  fold: `600 12px ${SANS}`,
  deck: `600 13px ${SANS}`,
}
const RADIUS = 9
// A run is a program, not a model: its plate is squarer than any agent's card.
const RUN_RADIUS = 3
// A dispatched session lives in a process of its own; its edge is broken to say so.
const DISPATCHED_EDGE = [6, 4]
const RUN_WIRE = [2, 4]
const INSET = 16
const BADGE = 16
// The status tick a deck card keeps in its strip.
const DECK_TICK = 4
const DECK_TICK_W = 22
// How long the beat on a run's heartbeat trace takes to cross it.
const BEAT_MS = 1600
// The dash a running agent's wire carries: a short bright stroke, then a long gap.
const PULSE = [10, 90]
const PULSE_SPEED = 0.07

const fitted = new Map<string, string>()

// Widths measured before the web fonts arrived are wrong once they have.
export function forgetMeasurements(): void {
  fitted.clear()
}

// `text` shortened with an ellipsis until it fits `max` pixels in the current font.
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const key = `${ctx.font}|${max}|${flat}`
  const hit = fitted.get(key)
  if (hit !== undefined) return hit
  let out = flat
  if (ctx.measureText(flat).width > max) {
    let lo = 0
    let hi = flat.length
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (ctx.measureText(flat.slice(0, mid) + '…').width <= max) lo = mid
      else hi = mid - 1
    }
    out = flat.slice(0, lo).trimEnd() + '…'
  }
  if (fitted.size > 4000) fitted.clear()
  fitted.set(key, out)
  return out
}

// Two facts on one line, a fixed gap apart; the first gives way when they don't fit.
function pair(ctx: CanvasRenderingContext2D, first: string, second: string, x: number, y: number, max: number): void {
  const gap = 12
  const secondW = ctx.measureText(second).width
  const head = fit(ctx, first, Math.max(20, max - secondW - gap))
  ctx.fillText(head, x, y)
  ctx.fillText(second, x + ctx.measureText(head).width + gap, y)
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

// Right out of the parent's fold mark, down or up, and right into the child, soft at the corners.
function wirePath(from: { x: number; y: number }, to: { x: number; y: number }): Path2D {
  const x0 = from.x + NODE_W + FOLD_R
  const y0 = from.y + NODE_H / 2
  const x1 = to.x
  const y1 = to.y + NODE_H / 2
  const mid = x0 + (x1 - x0) / 2
  const path = new Path2D()
  path.moveTo(x0, y0)
  if (Math.abs(y1 - y0) < 1 || x1 <= x0) {
    path.lineTo(x1, y1)
    return path
  }
  const r = Math.min(12, Math.abs(y1 - y0) / 2, (x1 - x0) / 4)
  const dir = y1 > y0 ? 1 : -1
  path.lineTo(mid - r, y0)
  path.quadraticCurveTo(mid, y0, mid, y0 + dir * r)
  path.lineTo(mid, y1 - dir * r)
  path.quadraticCurveTo(mid, y1, mid + r, y1)
  path.lineTo(x1, y1)
  return path
}

export type Frame = {
  ctx: CanvasRenderingContext2D
  palette: Palette
  snap: SessionSnapshot
  placed: Placed[]
  decks: Deck[]
  // The part of the graph on screen, in graph units; nothing outside it is drawn.
  view: { x0: number; y0: number; x1: number; y1: number }
  // Where each card is drawn this frame, and how opaque, while it eases to its place.
  at: Map<string, { x: number; y: number; alpha: number }>
  // The page's clock, already corrected to the server's.
  now: number
  // Milliseconds since the page loaded, for the pulses.
  t: number
  selected: string | undefined
  hovered: string | undefined
  motion: boolean
}

function agentCard(f: Frame, p: Placed, n: AgentNode, x: number, y: number): void {
  const { ctx, palette } = f
  const colour = palette.status[n.status]
  const dispatched = n.kind === 'dispatched'
  roundRect(ctx, x, y, NODE_W, NODE_H, RADIUS)
  ctx.fillStyle = palette.card
  ctx.fill()
  ctx.lineWidth = f.selected === p.id ? 2 : dispatched ? 1.4 : 1
  const edge = dispatched && n.status === 'running' ? palette.headless : palette.cardEdge
  ctx.strokeStyle = f.selected === p.id ? palette.select : f.hovered === p.id ? palette.muted : edge
  if (dispatched && f.selected !== p.id) ctx.setLineDash(DISPATCHED_EDGE)
  ctx.stroke()
  ctx.setLineDash([])

  // The status stripe down the card's left edge.
  ctx.save()
  roundRect(ctx, x, y, NODE_W, NODE_H, RADIUS)
  ctx.clip()
  ctx.fillStyle = colour
  ctx.fillRect(x, y, 4, NODE_H)
  ctx.restore()

  const left = x + INSET
  const room = NODE_W - INSET * 2
  ctx.textBaseline = 'alphabetic'

  ctx.font = FONT.time
  const time = elapsed((n.endedAt ?? f.now) - n.startedAt)
  const timeW = ctx.measureText(time).width
  ctx.fillStyle = n.status === 'running' ? colour : palette.muted
  ctx.textAlign = 'right'
  ctx.fillText(time, x + NODE_W - INSET + 2, y + 24)
  ctx.textAlign = 'left'

  ctx.font = FONT.title
  ctx.fillStyle = palette.ink
  ctx.fillText(fit(ctx, n.description, room - timeW - 10), left, y + 24)

  const tools = `${n.toolCount} ${n.toolCount === 1 ? 'tool' : 'tools'}`
  if (n.kind === 'dispatched') roleLine(f, n, tools, left, y + 45, room - FOLD_R - 4)
  else {
    ctx.font = FONT.meta
    ctx.fillStyle = palette.muted
    pair(ctx, n.type, tools, left, y + 45, room - FOLD_R - 4)
  }

  if (n.status === 'running') {
    const doing = current(n.activity)
    ctx.font = FONT.doing
    ctx.fillStyle = colour
    ctx.fillText(fit(ctx, doing ? `${doing.tool} ${doing.arg}` : 'thinking…', room), left, y + 66)
  } else {
    ctx.font = FONT.meta
    ctx.fillStyle = colour
    ctx.fillText(STATUS_WORD[n.status], left, y + 66)
  }
}

// A dispatched session's role in the run's colour after its badge, or a prompt mark for a role
// without one, then its model and tools; the model gives way first, then the role.
function roleLine(f: Frame, n: DispatchedNode, tools: string, x: number, y: number, max: number): void {
  const { ctx, palette } = f
  ctx.font = FONT.meta
  const toolsW = ctx.measureText(tools).width
  const badge = roleImage(n.role)
  const from = badge ? x + BADGE + 5 : x
  if (badge) ctx.drawImage(badge, x, y - BADGE + 3, BADGE, BADGE)
  ctx.font = FONT.role
  ctx.fillStyle = palette.headless
  const role = fit(ctx, badge ? n.role : `› ${n.role || 'agent'}`, Math.max(20, max - toolsW - 12 - (from - x)))
  ctx.fillText(role, from, y)
  const at = from + ctx.measureText(role).width + 8
  ctx.font = FONT.meta
  ctx.fillStyle = palette.muted
  pair(ctx, n.model, tools, at, y, Math.max(0, x + max - at))
}

// A run's heartbeat as a trace: one beat travelling along a line while the run beats, and the line
// lying flat once it stops.
function heartbeat(f: Frame, x: number, y: number, w: number, colour: string, beating: boolean): void {
  const { ctx } = f
  ctx.beginPath()
  ctx.moveTo(x, y)
  if (beating) {
    const phase = f.motion ? (f.t % BEAT_MS) / BEAT_MS : 0.5
    const at = x + 2 + phase * (w - 14)
    ctx.lineTo(at, y)
    ctx.lineTo(at + 2.5, y - 7)
    ctx.lineTo(at + 6, y + 5)
    ctx.lineTo(at + 8.5, y - 2)
    ctx.lineTo(at + 10, y)
  }
  ctx.lineTo(x + w, y)
  ctx.strokeStyle = colour
  ctx.lineWidth = 1.5
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.stroke()
}

// An agentics run is a Node program, not a model: a squarer plate washed in the run's colour,
// with its heartbeat where an agent shows what it is doing, and no tool count.
function runCard(f: Frame, p: Placed, n: AgentNode & RunNode, x: number, y: number): void {
  const { ctx, palette } = f
  const colour = palette.status[n.status]
  roundRect(ctx, x, y, NODE_W, NODE_H, RUN_RADIUS)
  ctx.fillStyle = palette.headlessWash
  ctx.fill()
  ctx.lineWidth = f.selected === p.id ? 2 : 1.4
  ctx.strokeStyle = f.selected === p.id ? palette.select : f.hovered === p.id ? palette.ink : palette.headless
  ctx.stroke()

  const left = x + INSET
  const room = NODE_W - INSET * 2
  ctx.textBaseline = 'alphabetic'
  ctx.font = FONT.time
  const time = elapsed((n.endedAt ?? f.now) - n.startedAt)
  const timeW = ctx.measureText(time).width
  ctx.fillStyle = n.status === 'running' ? colour : palette.muted
  ctx.textAlign = 'right'
  ctx.fillText(time, x + NODE_W - INSET + 2, y + 24)
  ctx.textAlign = 'left'

  ctx.font = FONT.title
  ctx.fillStyle = palette.headless
  const program = fit(ctx, n.program || 'run', room - timeW - 10)
  ctx.fillText(program, left, y + 24)
  const after = left + ctx.measureText(program).width + 8
  ctx.font = FONT.meta
  ctx.fillStyle = palette.muted
  const process = n.pid === undefined ? 'process' : `pid ${n.pid}`
  // The pid and the clock are the latest start's, whatever the sessions below add up to.
  ctx.fillText(fit(ctx, n.starts > 1 ? `latest ${process}` : process, Math.max(0, left + room - timeW - 10 - after)), after, y + 24)

  const sessions = `${n.sessions} ${n.sessions === 1 ? 'session' : 'sessions'}`
  const tally = n.running > 0 ? `${sessions}, ${n.running} running` : sessions
  pair(ctx, n.starts > 1 ? `${n.starts} starts` : n.run, tally, left, y + 45, room - FOLD_R - 4)

  const beating = n.status === 'running'
  heartbeat(f, left, y + 62, 44, colour, beating)
  ctx.font = FONT.meta
  ctx.fillStyle = colour
  const since = elapsed(Math.max(0, f.now - n.heartbeatAt))
  const word = beating ? `beat ${since} ago` : n.status === 'killed' ? `no beat for ${since}` : STATUS_WORD[n.status]
  ctx.fillText(fit(ctx, word, room - 54), left + 54, y + 66)
}

// A folder or an activity of a run: a plain plate with its counts. It does nothing itself, so it
// keeps a clock only while something under it runs.
function groupCard(f: Frame, p: Placed, n: AgentNode & GroupNode, x: number, y: number): void {
  const { ctx, palette } = f
  const colour = palette.status[n.status]
  roundRect(ctx, x, y, NODE_W, NODE_H, RUN_RADIUS)
  ctx.fillStyle = palette.card
  ctx.fill()
  ctx.lineWidth = f.selected === p.id ? 2 : 1
  ctx.strokeStyle = f.selected === p.id ? palette.select : f.hovered === p.id ? palette.ink : palette.line
  ctx.stroke()

  const left = x + INSET
  const room = NODE_W - INSET * 2
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.font = FONT.title
  ctx.fillStyle = n.evidence ? palette.muted : palette.ink
  ctx.fillText(fit(ctx, n.description, room), left, y + 24)

  ctx.font = FONT.meta
  ctx.fillStyle = palette.muted
  const sessions = `${n.sessions} ${n.sessions === 1 ? 'session' : 'sessions'}`
  const passes = n.passes > 1 ? `, ${n.passes} passes` : ''
  ctx.fillText(fit(ctx, sessions + passes, room - FOLD_R - 4), left, y + 45)

  ctx.fillStyle = colour
  ctx.fillText(fit(ctx, n.running > 0 ? `${n.running} running` : STATUS_WORD[n.status], room - FOLD_R - 4), left, y + 66)
}

// The session's own card, set apart by a heavier edge and a larger title. It carries the running
// stripe while the session's process works or waits on the person.
function rootCard(f: Frame, p: Placed, x: number, y: number): void {
  const { ctx, palette, snap } = f
  roundRect(ctx, x, y, NODE_W, NODE_H, RADIUS)
  ctx.fillStyle = palette.card
  ctx.fill()
  ctx.lineWidth = f.selected === ROOT ? 2.5 : 2
  ctx.strokeStyle = f.selected === ROOT ? palette.select : palette.muted
  ctx.stroke()
  const { live, waitingFor } = snap.main
  if (live) {
    ctx.save()
    roundRect(ctx, x, y, NODE_W, NODE_H, RADIUS)
    ctx.clip()
    ctx.fillStyle = palette.status.running
    ctx.fillRect(x, y, 4, NODE_H)
    ctx.restore()
  }
  const left = x + INSET
  const room = NODE_W - INSET * 2
  const agents = Object.values(snap.agents).filter(a => a.kind !== 'run' && a.kind !== 'group')
  const running = agents.filter(a => a.status === 'running').length
  ctx.textAlign = 'left'
  ctx.font = FONT.rootTitle
  ctx.fillStyle = palette.ink
  ctx.fillText(fit(ctx, snap.project.name, room), left, y + 26)
  ctx.font = FONT.meta
  ctx.fillStyle = palette.muted
  if (agents.length === 0) pair(ctx, 'main loop', `${snap.main.toolCount} tools`, left, y + 46, room - FOLD_R - 4)
  else pair(ctx, `${agents.length} agents`, `${running} running`, left, y + 46, room - FOLD_R - 4)
  const doing = current(snap.main.activity)
  const line = waitingFor !== undefined ? `waiting: ${waitingFor}` : doing ? `${doing.tool} ${doing.arg}` : live ? 'working…' : undefined
  if (line !== undefined) {
    ctx.font = FONT.doing
    ctx.fillStyle = palette.status.running
    ctx.fillText(fit(ctx, line, room), left, y + 66)
  }
}

function foldMark(f: Frame, p: Placed, x: number, y: number): void {
  if (p.fold === undefined) return
  const { ctx, palette } = f
  const c = foldCentre({ ...p, x, y })
  const hid = p.fold === 'open' ? undefined : p.fold
  const ink = hid?.failed ? palette.status.failed : hid?.running ? palette.status.running : palette.muted
  ctx.beginPath()
  ctx.arc(c.x, c.y, FOLD_R, 0, Math.PI * 2)
  ctx.fillStyle = palette.card
  ctx.fill()
  ctx.lineWidth = f.hovered === `fold:${p.id}` ? 2 : 1.3
  ctx.strokeStyle = ink
  ctx.stroke()
  const arm = FOLD_R - 3.5
  ctx.beginPath()
  ctx.moveTo(c.x - arm, c.y)
  ctx.lineTo(c.x + arm, c.y)
  if (p.fold !== 'open') {
    ctx.moveTo(c.x, c.y - arm)
    ctx.lineTo(c.x, c.y + arm)
  }
  ctx.lineCap = 'round'
  ctx.lineWidth = 1.6
  ctx.stroke()
  if (p.fold !== 'open') {
    ctx.font = FONT.fold
    ctx.fillStyle = ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(p.fold.hidden), c.x + FOLD_R + 6, c.y + 1)
    ctx.textBaseline = 'alphabetic'
  }
}

// A deck card under the one above it: its plate, edge and status stripe, the strip of it that shows.
function deckStrip(f: Frame, n: AgentNode, x: number, y: number): void {
  const { ctx, palette } = f
  roundRect(ctx, x, y, NODE_W, NODE_H, RADIUS)
  ctx.fillStyle = palette.card
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = palette.cardEdge
  ctx.stroke()
  ctx.fillStyle = palette.status[n.status]
  roundRect(ctx, x + INSET, y + (DECK_STEP - DECK_TICK) / 2, DECK_TICK_W, DECK_TICK, DECK_TICK / 2)
  ctx.fill()
}

// What a deck holds, beside its top card: how many finished, then any failed or stopped in their
// own colours.
function deckTally(f: Frame, deck: Deck, x: number, y: number): void {
  const { ctx, palette, snap } = f
  const count = { completed: 0, failed: 0, killed: 0, running: 0 }
  for (const id of deck.ids) {
    const n = snap.agents[id]
    if (n !== undefined) count[n.status]++
  }
  const parts: [string, string][] = [[`${count.completed} done`, palette.muted]]
  if (count.failed > 0) parts.push([`${count.failed} failed`, palette.status.failed])
  if (count.killed > 0) parts.push([`${count.killed} stopped`, palette.status.killed])
  ctx.font = FONT.deck
  ctx.textAlign = 'left'
  let at = x
  parts.forEach(([text, colour], i) => {
    const shown = i < parts.length - 1 ? `${text},` : text
    ctx.fillStyle = colour
    ctx.fillText(shown, at, y)
    at += ctx.measureText(`${shown} `).width
  })
}

export function paint(f: Frame): void {
  const { ctx, palette, view } = f
  const pos = (p: Placed) => f.at.get(p.id) ?? { x: p.x, y: p.y, alpha: 1 }
  const byId = new Map(f.placed.map(p => [p.id, p]))
  const seen = (x0: number, y0: number, x1: number, y1: number) => x1 >= view.x0 && x0 <= view.x1 && y1 >= view.y0 && y0 <= view.y1
  const wireSeen = (from: { x: number; y: number }, to: { x: number; y: number }) =>
    seen(Math.min(from.x, to.x), Math.min(from.y, to.y), Math.max(from.x, to.x) + NODE_W + FOLD_R, Math.max(from.y, to.y) + NODE_H)

  // One wire to each deck, into its middle.
  for (const deck of f.decks) {
    const parent = byId.get(deck.parent)
    const first = byId.get(deck.ids[0] ?? '')
    if (parent === undefined || first === undefined) continue
    const top = pos(first)
    const to = { x: top.x, y: top.y + (deck.height - NODE_H) / 2 }
    const from = pos(parent)
    if (!wireSeen(from, to)) continue
    const outOfProcess = first.node?.kind === 'dispatched'
    ctx.globalAlpha = top.alpha
    ctx.setLineDash(outOfProcess ? RUN_WIRE : [])
    ctx.lineWidth = 1.4
    ctx.strokeStyle = outOfProcess ? palette.headless : palette.line
    ctx.stroke(wirePath(from, to))
    ctx.setLineDash([])
  }
  for (const p of f.placed) {
    if (p.parent === undefined || p.deck !== undefined) continue
    const parent = byId.get(p.parent)
    if (parent === undefined) continue
    const to = pos(p)
    const from = pos(parent)
    if (!wireSeen(from, to)) continue
    const path = wirePath(from, to)
    // A run's wires leave its process for the sessions it started.
    const outOfProcess = p.node?.kind === 'dispatched'
    ctx.globalAlpha = to.alpha
    ctx.setLineDash(outOfProcess ? RUN_WIRE : [])
    ctx.lineWidth = 1.4
    ctx.strokeStyle = outOfProcess ? palette.headless : palette.line
    ctx.stroke(path)
    ctx.setLineDash([])
    if (p.node?.status === 'running') {
      ctx.strokeStyle = palette.status.running
      ctx.lineWidth = 2.4
      ctx.lineCap = 'round'
      if (f.motion) {
        ctx.setLineDash(PULSE)
        ctx.lineDashOffset = -((f.t * PULSE_SPEED) % (PULSE[0]! + PULSE[1]!))
      } else {
        ctx.globalAlpha = to.alpha * 0.55
      }
      ctx.stroke(path)
      ctx.setLineDash([])
      // The offset outlives the dash: left set, it sets every dashed edge after it crawling.
      ctx.lineDashOffset = 0
    }
  }
  let lifted: Placed | undefined
  for (const p of f.placed) {
    const { x, y, alpha } = pos(p)
    if (!seen(x, y, x + NODE_W, y + NODE_H)) continue
    ctx.globalAlpha = alpha
    if (p.deck !== undefined && f.hovered === p.id) lifted = p
    if (p.node !== undefined && slot(p) < NODE_H) deckStrip(f, p.node, x, y)
    else if (p.node?.kind === 'run') runCard(f, p, p.node, x, y)
    else if (p.node?.kind === 'group') groupCard(f, p, p.node, x, y)
    else if (p.node) agentCard(f, p, p.node, x, y)
    else rootCard(f, p, x, y)
  }
  for (const deck of f.decks) {
    const first = byId.get(deck.ids[0] ?? '')
    if (first === undefined) continue
    const { x, y, alpha } = pos(first)
    if (!seen(x, y, x + NODE_W * 2, y + 20)) continue
    ctx.globalAlpha = alpha
    deckTally(f, deck, x + NODE_W + 14, y + 14)
  }
  for (const p of f.placed) {
    if (p.fold === undefined) continue
    const { x, y, alpha } = pos(p)
    if (!seen(x, y, x + NODE_W + FOLD_R * 6, y + NODE_H)) continue
    ctx.globalAlpha = alpha
    foldMark(f, p, x, y)
  }
  // The deck card under the pointer, whole, raised over the ones below it.
  if (lifted?.node !== undefined) {
    const { x, y } = pos(lifted)
    ctx.globalAlpha = 1
    ctx.save()
    ctx.shadowColor = palette.lift
    ctx.shadowBlur = 18
    ctx.shadowOffsetY = 4
    roundRect(ctx, x, y, NODE_W, NODE_H, RADIUS)
    ctx.fillStyle = palette.card
    ctx.fill()
    ctx.restore()
    agentCard(f, lifted, lifted.node, x, y)
  }
  ctx.globalAlpha = 1
}
