// The agentics program runs a session started, read from the run store in its repository.
//
// agentics starts every agent as a headless `claude -p --session-id <id>` process, so each agent's
// transcript is a session file of its own, beside the session that started the run rather than
// under its `subagents/`. The run store links them: a run's `run.json` names the session that last
// started it (`session`), and its logs name every dispatch's session, role, thread and model.
//
//   <repo>/.agentics/.state/runs/<run>/                      a program run
//   <repo>/.agentics/<effort>/.state/executions/<stamp>/     an execution's run
//
// each holding `run.json` and the log `state.jsonl`. A program run logs its dispatches and their
// returns there; an execution logs only the returns, and its dispatches go to the effort's
// `<repo>/.agentics/<effort>/.state/events.jsonl`, each naming its execution's stamp.

import { closeSync, fstatSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AgentNode, AgentStatus } from '../shared/model.ts'
import { JsonlTail } from './tail.ts'
import { emptyFacts, ingest, recent } from './transcript.ts'
import type { FileFacts } from './transcript.ts'

// agentics takes a run whose heartbeat is older than this as no longer beating.
const RUN_STALE_MS = 120_000
const RUN_NODE = 'run:'
const GROUP_NODE = 'group:'

export type RunMeta = { run: string; program: string; session: string; startedAt: number; heartbeatAt: number; pid?: number }

export type Dispatch = {
  role: string
  thread: string
  node: string
  model: string
  effort: string
  // The folder the agent ran in; its transcript sits in that folder's project directory.
  cwd: string
  seq: number
}

type Return = { status: string; seq: number }

// What a run's logs say, folded entry by entry. Dispatches and returns are kept apart and matched by
// `seq`, agentics' counter across all of an effort's logs: an execution's two logs are read one
// after the other, so a return can be read before its dispatch.
export type RunLog = {
  // The latest dispatch of each session; a thread resumed in a later round reuses its session.
  sessions: Map<string, Dispatch>
  returns: Map<string, Return>
  // The status the run ended with, when the latest start of it ended.
  ended?: string
  // How many times the program started; a relaunch logs into the same home.
  starts: number
  // The `seq` of the latest start. A dispatch before it that never returned died with an earlier start.
  startSeq: number
  // Stands in for `seq` on a line without one: the order lines were read in.
  lines: number
}

export const emptyRunLog = (): RunLog => ({ sessions: new Map(), returns: new Map(), starts: 0, startSeq: 0, lines: 0 })

// How the latest dispatch of `session` returned; undefined while it has not.
export function returnOf(log: RunLog, session: string): string | undefined {
  const d = log.sessions.get(session)
  const r = log.returns.get(session)
  return d !== undefined && r !== undefined && r.seq > d.seq ? r.status : undefined
}

const record = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : undefined
const text = (v: unknown) => (typeof v === 'string' ? v : '')

export function readRunMeta(raw: unknown): RunMeta | undefined {
  const r = record(raw)
  if (r === undefined || typeof r.run !== 'string' || typeof r.session !== 'string' || r.session === '') return undefined
  return {
    run: r.run,
    program: text(r.program),
    session: r.session,
    startedAt: Date.parse(text(r.started_at)),
    heartbeatAt: Date.parse(text(r.heartbeat_at)),
    ...(typeof r.pid === 'number' ? { pid: r.pid } : {}),
  }
}

const seqOf = (log: RunLog, e: Record<string, unknown>) => (typeof e.seq === 'number' ? e.seq : ++log.lines)

function ingestDispatch(log: RunLog, e: Record<string, unknown>): void {
  if (typeof e.session !== 'string') return
  log.sessions.set(e.session, { role: text(e.role), thread: text(e.thread), node: text(e.node), model: text(e.model), effort: text(e.effort), cwd: text(e.cwd), seq: seqOf(log, e) })
}

// One line of a run home's `state.jsonl`.
export function ingestRun(log: RunLog, raw: unknown): void {
  const e = record(raw)
  if (e === undefined) return
  if (e.kind === 'run') {
    delete log.ended
    log.starts++
    log.startSeq = seqOf(log, e)
  } else if (e.kind === 'ended') log.ended = text(record(e.result)?.status) || 'done'
  else if (e.kind === 'dispatched') ingestDispatch(log, e)
  else if (e.kind === 'returned' && typeof e.session === 'string') log.returns.set(e.session, { status: text(e.status), seq: seqOf(log, e) })
}

// One line of an effort's `events.jsonl`, for the execution `stamp`: its dispatches, nothing else.
export function ingestEvent(log: RunLog, raw: unknown, stamp: string): void {
  const e = record(raw)
  if (e?.kind === 'dispatched' && e.execution === stamp) ingestDispatch(log, e)
}

export type RunSource = {
  meta: RunMeta
  log: RunLog
  // Each dispatched session's transcript, by session id; one not yet written is absent.
  transcripts: Map<string, { facts: FileFacts; mtime: number }>
}

export const runNodeId = (run: string) => RUN_NODE + run

function dispatchStatus(returned: string | undefined, liveNow: boolean): AgentStatus {
  if (returned === undefined) return liveNow ? 'running' : 'killed'
  if (returned === 'returned') return 'completed'
  // A host stop: agentics waits it out and dispatches the thread again.
  if (returned === 'stopped') return 'killed'
  return 'failed'
}

type Activity = 'survey' | 'probe' | 'plan' | 'rule' | 'build' | 'other'

const ACTIVITY_NAME: Record<Activity, string> = { survey: 'Survey', probe: 'Probes', plan: 'Planning', rule: 'Rulings', build: 'Build', other: 'Other' }
const NO_FOLDER = 'Everything else'

const topFolder = (path: string) => {
  const top = path.split('/')[0] ?? ''
  return top === '.' ? '' : top
}

// Which folder of the effort a dispatch serves and what it does there. The one reader of agentics'
// thread names: a search names no node, so its thread is all that says. A name it does not know
// falls to the dispatch's node and 'other'.
export function placeOf(d: { thread: string; node: string }): { folder: string; activity: Activity } {
  const [head = '', second = '', third = ''] = d.thread.split(':')
  switch (head) {
    case 'survey':
      return { folder: topFolder(second), activity: 'survey' }
    case 'probe':
      return { folder: topFolder(second), activity: 'probe' }
    case 'planner':
      return { folder: topFolder(second), activity: 'plan' }
    case 'ruler':
      return { folder: second === 'drift' || second === 'contention' ? (third.split('.')[0] ?? '') : topFolder(d.node), activity: 'rule' }
    case 'producer':
    case 'reviewer':
    case 'integration':
    case 'auditor':
      return { folder: topFolder(second), activity: 'build' }
    default:
      return { folder: topFolder(d.node), activity: 'other' }
  }
}

const isEvidence = (a: Activity) => a === 'survey' || a === 'probe'

function groupNode(id: string, parentId: string, description: string, type: string, evidence: boolean, under: readonly AgentNode[], passes: number): AgentNode {
  const running = under.filter(n => n.status === 'running').length
  const latest = under.reduce((a, b) => (b.startedAt > a.startedAt ? b : a))
  return {
    kind: 'group',
    evidence,
    sessions: under.length,
    running,
    passes,
    id,
    parentId,
    type,
    description,
    // An earlier attempt that failed says nothing about a group a later one finished.
    status: running > 0 ? 'running' : latest.status,
    startedAt: Math.min(...under.map(n => n.startedAt)),
    ...(running > 0 ? {} : { endedAt: Math.max(...under.map(n => n.endedAt ?? n.startedAt)) }),
    toolCount: under.reduce((sum, n) => sum + n.toolCount, 0),
    activity: [],
  }
}

// Sorts a run's sessions into folders and activities, sets each session's parent, and returns the
// groups. A level holding a single thing is left out, so a small run stays flat; evidence keeps its
// group whatever its siblings, because that is what folds it away.
function groupSessions(run: string, sessions: readonly (AgentNode & { kind: 'dispatched' })[]): AgentNode[] {
  const folders = new Map<string, Map<Activity, (AgentNode & { kind: 'dispatched' })[]>>()
  for (const s of sessions) {
    const { folder, activity } = placeOf(s)
    const acts = folders.get(folder) ?? new Map<Activity, (AgentNode & { kind: 'dispatched' })[]>()
    folders.set(folder, acts)
    acts.set(activity, [...(acts.get(activity) ?? []), s])
  }
  const groups: AgentNode[] = []
  const runId = runNodeId(run)
  for (const [folder, acts] of folders) {
    const under = [...acts.values()].flat()
    const folderShown = folders.size > 1 && under.length > 1
    const folderId = `${GROUP_NODE}${run}:${folder}`
    const parent = folderShown ? folderId : runId
    if (folderShown) groups.push(groupNode(folderId, runId, folder || NO_FOLDER, 'folder', false, under, 0))
    for (const [activity, list] of acts) {
      const evidence = isEvidence(activity)
      if (list.length < 2 || (acts.size === 1 && !evidence)) {
        for (const s of list) s.parentId = parent
        continue
      }
      const id = `${folderId}:${activity}`
      for (const s of list) s.parentId = id
      const passes = evidence ? new Set(list.map(s => s.thread.split('/')[0])).size : 0
      groups.push(groupNode(id, parent, ACTIVITY_NAME[activity], 'activity', evidence, list, passes))
    }
  }
  return groups
}

// The run as a card under the session's main loop, its groups under it, and each of its sessions as
// a card under those.
export function runNodes(src: RunSource, now: number): AgentNode[] {
  const { meta, log } = src
  const live = log.ended === undefined && now - meta.heartbeatAt <= RUN_STALE_MS
  const id = runNodeId(meta.run)
  const kids: (AgentNode & { kind: 'dispatched' })[] = []
  for (const [session, d] of log.sessions) {
    const t = src.transcripts.get(session)
    const status = dispatchStatus(returnOf(log, session), live && d.seq > log.startSeq)
    kids.push({
      kind: 'dispatched',
      role: d.role,
      thread: d.thread,
      node: d.node,
      model: d.model,
      effort: d.effort,
      id: session,
      parentId: id,
      type: d.role || 'agent',
      // The node `.` is the effort's root folder, which names no work; the thread does.
      description: (d.node !== '.' && d.node) || d.thread || d.role || session,
      status,
      startedAt: t?.facts.firstAt ?? meta.startedAt,
      ...(status === 'running' ? {} : { endedAt: t?.facts.lastAt ?? t?.mtime ?? meta.startedAt }),
      toolCount: t?.facts.calls.length ?? 0,
      activity: recent(t?.facts.calls ?? []),
    })
  }
  const status: AgentStatus = live ? 'running' : log.ended === undefined ? 'killed' : log.ended === 'done' ? 'completed' : 'failed'
  const run: AgentNode = {
    kind: 'run',
    program: meta.program,
    run: meta.run,
    heartbeatAt: meta.heartbeatAt,
    ...(meta.pid !== undefined ? { pid: meta.pid } : {}),
    starts: Math.max(1, log.starts),
    sessions: kids.length,
    running: kids.filter(k => k.status === 'running').length,
    id,
    type: 'agentics run',
    description: `${meta.program} ${meta.run}`,
    status,
    startedAt: meta.startedAt,
    ...(live ? {} : { endedAt: Math.max(meta.heartbeatAt, ...kids.map(k => k.endedAt ?? 0)) }),
    toolCount: 0,
    activity: [],
  }
  return [run, ...groupSessions(meta.run, kids), ...kids]
}

// Claude Code keeps a folder's sessions in a project directory named after the folder's path.
export const projectDirName = (cwd: string) => cwd.replace(/[^A-Za-z0-9]/g, '-')

// The projects directory a session's transcript sits two levels under.
export const projectsDirOf = (mainTranscript: string) => dirname(dirname(mainTranscript))

// The main checkout of `repo`, where agentics keeps its store: a linked worktree's `.git` file
// points into the main checkout's `.git/worktrees/`.
export function mainCheckout(repo: string): string {
  try {
    const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(join(repo, '.git'), 'utf8'))?.[1]
    const at = gitdir?.replace(/\\/g, '/').lastIndexOf('/.git/worktrees/') ?? -1
    return gitdir !== undefined && at >= 0 ? gitdir.slice(0, at) : repo
  } catch {
    return repo
  }
}

const listDir = (dir: string): string[] => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

type Followed = { tail: JsonlTail; facts: FileFacts }

// Where a run home's logs are. `events` is set for an execution: its effort's events.jsonl, and the
// stamp its dispatches there carry.
type HomeDir = { dir: string; events?: { path: string; stamp: string } }

// A run's logs, each read on from where the last read stopped. An execution reads its effort's
// events.jsonl whole once, then only what is appended, keeping its own dispatches from it.
class RunLogTail {
  private state!: JsonlTail
  private events: JsonlTail | undefined
  private log!: RunLog

  private readonly home: HomeDir

  constructor(home: HomeDir) {
    this.home = home
    this.restart()
  }

  private restart(): void {
    this.state = new JsonlTail(join(this.home.dir, 'state.jsonl'))
    this.events = this.home.events === undefined ? undefined : new JsonlTail(this.home.events.path)
    this.log = emptyRunLog()
  }

  read(): RunLog {
    const state = this.state.read()
    const events = this.events?.read()
    // A log rewritten from the start voids the fold, the other log's share of it included.
    if (state.restarted || events?.restarted) {
      this.restart()
      return this.read()
    }
    for (const entry of state.entries) ingestRun(this.log, entry)
    const stamp = this.home.events?.stamp ?? ''
    for (const entry of events?.entries ?? []) ingestEvent(this.log, entry, stamp)
    return this.log
  }
}

// A run.json is read again only when it changed. A run beats into its home's append-only
// `heart.jsonl`, one `{pid, heartbeat_at}` line every 10 seconds; a beat counts only when its pid is
// the one run.json names, so a file an earlier start left is no beat. A run.json written before the
// heart file existed carries its own heartbeat_at.
type Home = { stamp: number; base?: RunMeta; meta?: RunMeta; log?: RunLogTail }

const BEAT_TAIL = 4096

// The last whole line of a heart file, or undefined: it reads only the file's tail, and a torn last
// line yields the one before it.
export function lastBeat(path: string): Record<string, unknown> | undefined {
  let fd: number | undefined
  try {
    fd = openSync(path, 'r')
    const size = fstatSync(fd).size
    const buf = Buffer.alloc(Math.min(size, BEAT_TAIL))
    readSync(fd, buf, 0, buf.length, size - buf.length)
    const lines = buf.toString('utf8').split('\n')
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const beat = record(JSON.parse(lines[i]))
        if (beat !== undefined) return beat
      } catch {
        // A torn line: the one before it.
      }
    }
    return undefined
  } catch {
    return undefined
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

// `meta` with the beat of its own process laid over it.
export function withBeat(meta: RunMeta, beat: Record<string, unknown> | undefined): RunMeta {
  if (beat === undefined || meta.pid === undefined || beat.pid !== meta.pid) return meta
  const at = Date.parse(text(beat.heartbeat_at))
  return Number.isNaN(at) || at <= meta.heartbeatAt ? meta : { ...meta, heartbeatAt: at }
}

// `store`: the agentics store the run was read from.
export type StoredRun = { store: string; meta: RunMeta; log: RunLog }

// The agentics store of the repository `repo` is a checkout of.
export const storeOf = (repo: string) => join(mainCheckout(repo), '.agentics')

// The runs in one agentics store that name the session that started them.
export class RunStore {
  private homes = new Map<string, Home>()

  private readonly store: string

  constructor(store: string) {
    this.store = store
  }

  private homeDirs(): HomeDir[] {
    const runs = join(this.store, '.state', 'runs')
    const efforts = listDir(this.store).filter(name => !name.startsWith('.'))
    return [
      ...listDir(runs)
        .filter(name => !name.startsWith('.'))
        .map(name => ({ dir: join(runs, name) })),
      ...efforts.flatMap(effort => {
        const state = join(this.store, effort, '.state')
        const dir = join(state, 'executions')
        return listDir(dir).map(stamp => ({ dir: join(dir, stamp), events: { path: join(state, 'events.jsonl'), stamp } }))
      }),
    ]
  }

  private refresh(dir: string): Home {
    const stamp = statSync(join(dir, 'run.json'), { throwIfNoEntry: false })?.mtimeMs ?? 0
    const home: Home = this.homes.get(dir) ?? { stamp: -1 }
    if (home.stamp !== stamp) {
      home.stamp = stamp
      try {
        home.base = readRunMeta(JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')))
      } catch {
        // Mid-write, or no run.json yet; the next read tries it again.
        home.stamp = -1
      }
    }
    home.meta = home.base === undefined ? undefined : withBeat(home.base, lastBeat(join(dir, 'heart.jsonl')))
    this.homes.set(dir, home)
    return home
  }

  // Each run `wanted` keeps, its logs read up to now; the others' logs stay unread.
  read(wanted: (meta: RunMeta) => boolean = () => true): StoredRun[] {
    const out: StoredRun[] = []
    for (const where of this.homeDirs()) {
      const home = this.refresh(where.dir)
      const meta = home.meta
      if (meta === undefined || !wanted(meta)) continue
      home.log ??= new RunLogTail(where)
      out.push({ store: this.store, meta, log: home.log.read() })
    }
    return out
  }
}

// Follows the runs one session started, and every session they dispatched. A session can start
// runs in several stores, one per folder agentics ran in; `stores` names them as of now.
export class RunWatch {
  private stores = new Map<string, RunStore>()
  private sessions = new Map<string, Followed>()

  private readonly storesNow: () => readonly string[]
  private readonly projectsDir: string
  private readonly session: string

  constructor(stores: () => readonly string[], projectsDir: string, session: string) {
    this.storesNow = stores
    this.projectsDir = projectsDir
    this.session = session
  }

  private storeAt(path: string): RunStore {
    let store = this.stores.get(path)
    if (store === undefined) {
      store = new RunStore(path)
      this.stores.set(path, store)
    }
    return store
  }

  // Every run this session started, read up to now.
  read(): RunSource[] {
    const started = this.storesNow().flatMap(path => this.storeAt(path).read(meta => meta.session === this.session))
    return started.map(({ meta, log }) => {
      const transcripts = new Map<string, { facts: FileFacts; mtime: number }>()
      for (const [session, d] of log.sessions) {
        let f = this.sessions.get(session)
        if (f === undefined) {
          f = { tail: new JsonlTail(join(this.projectsDir, projectDirName(d.cwd), `${session}.jsonl`)), facts: emptyFacts() }
          this.sessions.set(session, f)
        }
        const read = f.tail.read()
        if (read.restarted) f.facts = emptyFacts()
        for (const entry of read.entries) ingest(f.facts, entry)
        if (f.tail.mtime > 0) transcripts.set(session, { facts: f.facts, mtime: f.tail.mtime })
      }
      return { meta, log, transcripts }
    })
  }
}

// The runs in the stores of many folders, for the session picker: each store read once however
// many of the folders are checkouts of its repository.
export class RunStores {
  private stores = new Map<string, RunStore>()
  private storeByFolder = new Map<string, string>()

  read(folders: Iterable<string>): StoredRun[] {
    const seen = new Set<string>()
    const out: StoredRun[] = []
    for (const folder of folders) {
      let store = this.storeByFolder.get(folder)
      if (store === undefined) {
        store = storeOf(folder)
        this.storeByFolder.set(folder, store)
      }
      if (seen.has(store)) continue
      seen.add(store)
      let runs = this.stores.get(store)
      if (runs === undefined) {
        runs = new RunStore(store)
        this.stores.set(store, runs)
      }
      out.push(...runs.read())
    }
    return out
  }
}
