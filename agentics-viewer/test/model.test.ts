import { describe, expect, test } from 'vitest'
import { node, snap } from './snapshot-fixture.ts'
import type { SnapshotFolder, SnapshotNode, Spend } from '../shared/snapshot.ts'
import { FORMAT } from '../shared/snapshot.ts'
import type { Tile } from '../web/model.ts'
import {
  needsYou,
  buildModel,
  lampAndWording,
  returnInWords,
  claudePrompt,
  claudeCodeLink,
  CLAUDE_LINK_PROMPT_MAX,
  cardFacts,
  problemText,
  ago,
  vscodeLink,
  compactCount,
  spendView,
  tileKey,
  tabTitle,
  staleText,
  malformedText,
  noEffortsText,
  browseErrorText,
  TEXT,
  kindWord,
  returnLabel,
  addAck,
  visibleRows,
  moveSelection,
  writes,
  subtreeDone,
  nodeSpend,
  liveLine,
} from '../web/model.ts'

// Depth-first pre-order over a node list, read from each node's own `.parent`
// (as the fixture derives it), never a hand-typed order.
function expectedOrder(nodes: SnapshotNode[]): string[] {
  const childrenOf = new Map<string, string[]>()
  for (const n of nodes) {
    if (n.parent === null) continue
    const list = childrenOf.get(n.parent) ?? []
    list.push(n.id)
    childrenOf.set(n.parent, list)
  }
  for (const list of childrenOf.values()) list.sort()
  const out: string[] = []
  function visit(id: string): void {
    out.push(id)
    for (const c of childrenOf.get(id) ?? []) visit(c)
  }
  visit('.')
  return out
}

describe('lampAndWording', () => {
  test('active leaf shows stage and commits', () => {
    const n = node('a', { status: 'active', kind: 'leaf', stage: 'fix round 2', commits: { count: 3, last_subject: '', last_at: '' } })
    const r = lampAndWording(n, null, [])
    expect(r.lamp).toBe('work')
    expect(r.wording).toBe('fix round 2, 3 commits')
  })

  test('an active leaf with a running call counts its turns', () => {
    const live = { dispatch: 'a.implementer.leaf.r1', turns: 12, tool: { name: 'Edit', target: 'lib/a.mjs' }, at: '2026-10-08T10:00:00.000Z' }
    const n = node('a', { status: 'active', kind: 'leaf', stage: 'x', commits: { count: 1, last_subject: '', last_at: '' }, live })
    expect(lampAndWording(n, null, []).wording).toBe('x, 1 commit, 12 turns')
    const one = node('a', { status: 'active', kind: 'leaf', stage: 'x', commits: null, live: { ...live, turns: 1 } })
    expect(lampAndWording(one, null, []).wording).toBe('x, 1 turn')
    const idle = node('a', { status: 'active', kind: 'leaf', stage: 'x', commits: null })
    expect(lampAndWording(idle, null, []).wording).toBe('x')
  })

  test('one commit is singular', () => {
    const n = node('a', { status: 'active', kind: 'leaf', stage: 'reviewing', commits: { count: 1, last_subject: '', last_at: '' } })
    expect(lampAndWording(n, null, []).wording).toBe('reviewing, 1 commit')
  })

  test('active leaf without a stage reads working', () => {
    const n = node('a', { status: 'active', kind: 'leaf', stage: null, commits: null })
    expect(lampAndWording(n, null, []).wording).toBe('working')
  })

  test('a node above the leaves that a call works on is working, whatever its status says', () => {
    const live = { dispatch: 'probe-d', turns: 7, tool: { name: 'Grep', target: 'x' }, at: '2026-10-08T10:00:00.000Z' }
    const design = lampAndWording(node('d', { status: 'open', kind: 'design', live }), null, [])
    expect(design.lamp).toBe('work')
    expect(design.wording).toBe('designing, 7 turns')
    const folder = lampAndWording(node('.', { status: 'parked', kind: 'composite', event: null, live }), null, ['merged', 'planned'])
    expect(folder.lamp).toBe('work')
    expect(folder.wording).toBe('working, 1 of 2 merged, 7 turns')
  })

  test('active folder counts merged children', () => {
    const n = node('a', { status: 'active', kind: 'composite' })
    const r = lampAndWording(n, null, ['merged', 'active', 'planned'])
    expect(r.lamp).toBe('work')
    expect(r.status).toBe('working')
    expect(r.facts).toEqual(['1 of 3 merged'])
  })

  test('integrated and landed count as merged', () => {
    const n = node('a', { status: 'active', kind: 'composite' })
    expect(lampAndWording(n, null, ['integrated', 'landed', 'active']).facts).toEqual(['2 of 3 merged'])
  })

  test('approved reads its stage or awaiting merge', () => {
    const held = node('a', { status: 'approved', stage: 'held' })
    const none = node('a', { status: 'approved', stage: null })
    expect(lampAndWording(held, null, []).lamp).toBe('work')
    expect(lampAndWording(held, null, []).wording).toBe('held')
    expect(lampAndWording(none, null, []).wording).toBe('awaiting merge')
  })

  test('parked with its own event waits on you', () => {
    const n = node('a', { status: 'parked', event: { kind: 'parked', seq: 1 } })
    const r = lampAndWording(n, null, [])
    expect(r.lamp).toBe('hold')
    expect(r.wording).toBe('waiting on you')
  })

  test('parked only through its children summarizes them instead', () => {
    const n = node('a', { status: 'parked' })
    const r = lampAndWording(n, null, ['open', 'parked'], { waiting: 1, escalated: 0, withSession: 0, needDesign: 2 })
    expect(r.lamp).toBe('idle')
    expect(r.status).toBe('')
    expect(r.wording).toBe('1 waiting on you, 2 need design')
    expect(r.facts).toEqual(['1 waiting on you', '2 need design'])
  })

  test('escalated is stop', () => {
    const n = node('a', { status: 'escalated', event: { kind: 'escalated', seq: 1 } })
    const r = lampAndWording(n, null, [])
    expect(r.lamp).toBe('stop')
    expect(r.wording).toBe('escalated')
  })

  test('finished states are quiet', () => {
    for (const status of ['merged', 'integrated', 'landed']) {
      const n = node('a', { status })
      const r = lampAndWording(n, null, [])
      expect(r.lamp).toBe('done')
      expect(r.wording).toBe(status)
    }
  })

  test('planned leaf is queued', () => {
    const n = node('a', { status: 'planned', kind: 'leaf' })
    const r = lampAndWording(n, null, [])
    expect(r.lamp).toBe('idle')
    expect(r.wording).toBe('queued')
  })

  test('planned folder counts children', () => {
    const n = node('a', { status: 'planned', kind: 'composite' })
    const r = lampAndWording(n, null, ['planned', 'planned'])
    expect(r.lamp).toBe('idle')
    expect(r.status).toBe('queued')
    expect(r.facts).toEqual(['0 of 2 merged'])
  })

  test('planned folder with no children is queued', () => {
    // Not a named acceptance line, but the rule text is explicit ("else queued"):
    // a lazy port of the leaf branch could show "0 of 0 merged" instead.
    const n = node('a', { status: 'planned', kind: 'composite' })
    expect(lampAndWording(n, null, []).wording).toBe('queued')
  })

  test('open design shows blocking and approval', () => {
    const folder: SnapshotFolder = { id: 'a', title: 'A', approval: 'none', blocking: 1, spec: { path: '' } }
    const n = node('a', { status: 'open', kind: 'design' })
    const r = lampAndWording(n, folder, [])
    expect(r.lamp).toBe('open')
    expect(r.status).toBe('needs design')
    expect(r.facts).toEqual(['1 blocking question', 'not approved'])
  })

  test('a design node without its own folder has not started', () => {
    const n = node('a', { status: 'open', kind: 'design' })
    expect(lampAndWording(n, null, []).facts).toEqual(['design not started'])
  })

  test('edited spec is named', () => {
    const folder: SnapshotFolder = { id: 'a', title: 'A', approval: 'edited', blocking: 0, spec: { path: '' } }
    const n = node('a', { status: 'open', kind: 'design' })
    expect(lampAndWording(n, folder, []).wording).toBe('needs design, edited since approval')
  })

  test('approved design needs only design', () => {
    const folder: SnapshotFolder = { id: 'a', title: 'A', approval: 'approved', blocking: 0, spec: { path: '' } }
    const n = node('a', { status: 'open', kind: 'design' })
    expect(lampAndWording(n, folder, []).wording).toBe('needs design')
  })

  test('unknown status shows its raw name', () => {
    const n = node('a', { status: 'paused' })
    const r = lampAndWording(n, null, [])
    expect(r.lamp).toBe('unknown')
    expect(r.wording).toBe('paused')
  })

  test('active leaf with zero commits shows no commit count', () => {
    // The rule keys the suffix off commits.count > 0, not just a non-null
    // commits object; a `commits &&` check without the count would slip
    // ", 0 commits" in.
    const n = node('a', { status: 'active', kind: 'leaf', stage: 'x', commits: { count: 0, last_subject: '', last_at: '' } })
    expect(lampAndWording(n, null, []).wording).toBe('x')
  })
})

describe('buildModel', () => {
  test('order is depth-first by id', () => {
    // `a-b` is a root-level sibling whose id sorts before `a.a` and `a.z` in a
    // plain lexicographic sort of all ids ('-' 0x2D < '.' 0x2E), but after them
    // in depth-first order (it's a sibling of `a`, not a descendant). A plain
    // `nodes.map(id).sort()` implementation fails this test.
    const nodes = [node('.'), node('b'), node('a'), node('a.z'), node('a.a'), node('b.a'), node('a-b')]
    const s = snap(nodes)
    const m = buildModel(s)
    expect(m.order).toEqual(expectedOrder(nodes))
    expect(m.order).toEqual(['.', 'a', 'a.a', 'a.z', 'a-b', 'b', 'b.a'])
  })

  test('siblings order by blocking, not by name: a dependency comes before its dependant', () => {
    // x and z have no unmet dependency among these siblings, so they place first, by id; y
    // depends on z and can only place once z has. Plain alphabetical would give x, y, z.
    const s = snap([node('.'), node('x'), node('y', { deps: ['z'] }), node('z')])
    const m = buildModel(s)
    expect(m.nodes.get('.')!.children).toEqual(['x', 'z', 'y'])
  })

  test('a dependency cycle places everything left in id order rather than hanging', () => {
    const s = snap([node('.'), node('a', { deps: ['b'] }), node('b', { deps: ['a'] })])
    const m = buildModel(s)
    expect(m.nodes.get('.')!.children).toEqual(['a', 'b'])
  })

  test('blockedBy names an unmet dependency', () => {
    const s = snap([node('.'), node('a', { status: 'planned' }), node('b', { deps: ['a'] })])
    const m = buildModel(s)
    expect(m.nodes.get('b')!.blockedBy).toEqual(['a'])
  })

  test('blockedBy is empty once the dependency is done', () => {
    const s = snap([node('.'), node('a', { status: 'merged' }), node('b', { deps: ['a'] })])
    const m = buildModel(s)
    expect(m.nodes.get('b')!.blockedBy).toEqual([])
  })

  test('an approved cycle predecessor no longer blocks the next member', () => {
    const s = snap([
      node('.'),
      node('r', { kind: 'leaf', role: 'red', rigor: 'tdd-triad', status: 'approved' }),
      node('g', { kind: 'leaf', role: 'green', rigor: 'tdd-triad', status: 'approved', deps: ['r'] }),
      node('a', { kind: 'leaf', role: 'audit', rigor: 'tdd-triad', status: 'active', deps: ['g'] }),
    ])
    const m = buildModel(s)
    expect(m.nodes.get('g')!.blockedBy).toEqual([])
    expect(m.nodes.get('a')!.blockedBy).toEqual([])
  })

  test('an approved leaf outside the dependant\'s cycle still blocks it', () => {
    const s = snap([
      node('.'),
      node('r', { kind: 'leaf', role: 'red', rigor: 'tdd-pair', status: 'approved' }),
      node('g', { kind: 'leaf', role: 'green', rigor: 'tdd-triad', deps: ['r'] }),
      node('x', { kind: 'leaf', role: 'none', rigor: 'tdd-pair', deps: ['r'] }),
    ])
    const m = buildModel(s)
    expect(m.nodes.get('g')!.blockedBy).toEqual(['r'])
    expect(m.nodes.get('x')!.blockedBy).toEqual(['r'])
  })

  test('holdsUp lists the nodes still blocked by this one', () => {
    const s = snap([node('.'), node('a', { status: 'planned' }), node('b', { deps: ['a'] }), node('c', { deps: ['a'] })])
    const m = buildModel(s)
    expect(m.nodes.get('a')!.holdsUp).toEqual(['b', 'c'])
  })

  test('alertBelow marks every ancestor of a node that waits on you, and not the node', () => {
    const s = snap([
      node('.', { status: 'parked' }),
      node('a', { status: 'parked' }),
      node('a.x', { status: 'parked', event: { kind: 'parked', seq: 1 } }),
      node('b', { status: 'open' }),
    ])
    const m = buildModel(s)
    expect(m.nodes.get('.')!.alertBelow).toBe('hold')
    expect(m.nodes.get('a')!.alertBelow).toBe('hold')
    expect(m.nodes.get('a.x')!.alertBelow).toBe(null)
    expect(m.nodes.get('a.x')!.lamp).toBe('hold')
    expect(m.nodes.get('b')!.alertBelow).toBe(null)
  })

  test('a node that needs design needs you, and so marks its ancestors', () => {
    const s = snap([node('.', { status: 'parked' }), node('a', { status: 'planned' }), node('a.x', { status: 'open' })])
    const m = buildModel(s)
    expect(m.nodes.get('.')!.alertBelow).toBe('hold')
    expect(m.nodes.get('a')!.alertBelow).toBe('hold')
    expect(m.nodes.get('.')!.facts).toEqual(['1 need design'])
  })

  test('holdsUp is empty once this node is done', () => {
    const s = snap([node('.'), node('a', { status: 'merged' }), node('b', { deps: ['a'] })])
    const m = buildModel(s)
    expect(m.nodes.get('a')!.holdsUp).toEqual([])
  })

  test('blockedBy drops a dependency the snapshot does not carry', () => {
    const s = snap([node('.'), node('a', { deps: ['ghost'] })])
    const m = buildModel(s)
    expect(m.nodes.get('a')!.blockedBy).toEqual([])
  })

  test('a node is named by its label, else by the last segment of its path', () => {
    const s = snap([
      node('.'), node('world'), node('world/world-red', { parent: 'world', label: 'world-red-tests' }),
      node('world/boot', { parent: 'world' }),
    ], { effort: 'my-effort' })
    const m = buildModel(s)
    expect(m.nodes.get('.')!.name).toBe('my-effort')
    expect(m.nodes.get('world/world-red')!.name).toBe('world-red-tests')
    expect(m.nodes.get('world/boot')!.name).toBe('boot')
  })

  test('a tile names the node by its label', () => {
    const s = snap([node('.'), node('world'), node('world/world-red', { parent: 'world', label: 'world-red-tests', status: 'escalated', event: { kind: 'x', seq: 1 } })])
    expect(buildModel(s).tiles[0].title).toBe('world-red-tests escalated')
  })

  test('depth counts from the root', () => {
    const s = snap([node('.'), node('a'), node('a.b')])
    const m = buildModel(s)
    expect(m.nodes.get('.')!.depth).toBe(0)
    expect(m.nodes.get('a')!.depth).toBe(1)
    expect(m.nodes.get('a.b')!.depth).toBe(2)
  })

  test('an orphan is drawn under the root', () => {
    const s = snap([node('.'), node('a', { parent: 'ghost' })])
    const m = buildModel(s)
    const view = m.nodes.get('a')!
    expect(view.orphan).toBe(true)
    expect(view.parent).toBe('.')
    expect(view.lamp).toBe('orphan')
    expect(view.wording).toBe('parent missing: ghost')
  })

  test('nodes find their folders', () => {
    const folder: SnapshotFolder = { id: 'a', title: 'A', approval: 'none', blocking: 0, spec: { path: '' } }
    const s = snap([node('.'), node('a', { kind: 'design' }), node('b')], { folders: [folder] })
    const m = buildModel(s)
    expect(m.nodes.get('a')!.folder).toBe(folder)
    expect(m.nodes.get('b')!.folder).toBeNull()
  })

  test('escalations lead the tiles', () => {
    const s = snap([
      node('.'),
      node('h1', { status: 'parked', event: { kind: 'x', seq: 5 } }),
      node('h2', { status: 'parked', event: { kind: 'x', seq: 9 } }),
      node('s1', { status: 'escalated', event: { kind: 'x', seq: 3 } }),
      node('s2', { status: 'escalated', event: { kind: 'x', seq: 7 } }),
    ])
    const m = buildModel(s)
    expect(m.tiles.map((t) => t.node)).toEqual(['s2', 's1', 'h2', 'h1'])
    expect(m.tiles.map((t) => t.kind)).toEqual(['stop', 'stop', 'hold', 'hold'])
  })

  test('tile titles name the node and its state', () => {
    // Titled but not separately covered by any acceptance line; the format
    // ("<name> is waiting on you" / "<name> escalated") is stated in the
    // Rules and would otherwise go untested.
    const s = snap([
      node('.'),
      node('held-thing', { status: 'parked', event: { kind: 'x', seq: 1 } }),
      node('stopped-thing', { status: 'escalated', event: { kind: 'x', seq: 2 } }),
    ])
    const m = buildModel(s)
    const hold = m.tiles.find((t) => t.node === 'held-thing')!
    const stop = m.tiles.find((t) => t.node === 'stopped-thing')!
    expect(hold.title).toBe('held-thing is waiting on you')
    expect(stop.title).toBe('stopped-thing escalated')
  })

  test('hold tiles explain the question', () => {
    const s = snap([
      node('.'),
      node('h1', { status: 'parked', event: { kind: 'x', seq: 1, question: 'why?' } }),
      node('h2', { status: 'parked', event: { kind: 'x', seq: 2, return: 'needs_decision' } }),
    ])
    const m = buildModel(s)
    expect(m.tiles.find((t) => t.node === 'h1')!.why).toBe('why?')
    expect(m.tiles.find((t) => t.node === 'h2')!.why).toBe('needs a decision')
  })

  test('stop tiles explain the reason', () => {
    const s = snap([
      node('.'),
      node('s1', { status: 'escalated', event: { kind: 'x', seq: 1, reason: 'blocked' } }),
      node('s2', { status: 'escalated', event: { kind: 'x', seq: 2, detail: 'stack trace' } }),
    ])
    const m = buildModel(s)
    expect(m.tiles.find((t) => t.node === 's1')!.why).toBe('blocked')
    expect(m.tiles.find((t) => t.node === 's2')!.why).toBe('stack trace')
  })

  test('no event, no tile', () => {
    const s = snap([node('.'), node('a', { status: 'parked', event: null })])
    const m = buildModel(s)
    expect(m.tiles).toEqual([])
  })

  test('counts cover leaves, design nodes and any node a call works on', () => {
    const s = snap([
      node('.', { kind: 'composite', status: 'active' }),
      node('c1', { kind: 'composite', status: 'active' }),
      node('w1', { status: 'active' }),
      node('w2', { status: 'approved' }),
      node('m1', { status: 'merged' }),
      node('m2', { status: 'integrated' }),
      node('m3', { status: 'landed' }),
      node('q1', { status: 'planned' }),
      node('d1', { kind: 'design', status: 'open' }),
      node('d2', { kind: 'design', status: 'open', live: { dispatch: 'p', turns: 1, tool: { name: 'Read', target: '' }, at: '' } }),
      node('c2', { kind: 'composite', status: 'parked', live: { dispatch: 'q', turns: 1, tool: { name: 'Read', target: '' }, at: '' } }),
    ])
    const m = buildModel(s)
    expect(m.counts).toEqual({ working: 4, merged: 3, queued: 1, needDesign: 1 })
  })

  test('a folder\'s integration review is its own node, drawn after the work it reviews', () => {
    const review = (status: string, stage: string | null = null) =>
      node('f/@review', { parent: 'f', kind: 'review', status, stage, role: '', rigor: '' })
    const tree = (r: SnapshotNode) => snap([
      node('.', { kind: 'composite', status: 'active' }),
      node('f', { kind: 'composite', status: 'reviewing' }),
      node('f.b', { parent: 'f', status: 'merged' }),
      r,
      node('f.a', { parent: 'f', status: 'merged' }),
    ])
    const m = buildModel(tree(review('pending', 'in review')))
    expect(m.nodes.get('f')!.children).toEqual(['f.a', 'f.b', 'f/@review'])
    expect([m.nodes.get('f')!.status, m.nodes.get('f')!.facts]).toEqual(['awaiting review', ['2 of 2 merged']])
    expect([m.nodes.get('f/@review')!.lamp, m.nodes.get('f/@review')!.status]).toEqual(['work', 'in review'])
    expect(buildModel(tree(review('pending'))).nodes.get('f/@review')!.status).toBe('queued')
    expect(buildModel(tree(review('done'))).nodes.get('f/@review')!.lamp).toBe('done')
    expect(buildModel(tree(review('not_earned'))).nodes.get('f/@review')!.status).toBe('not earned')
    expect(claudePrompt(tree(review('pending')), review('pending'))).toBeNull()
  })
})

describe('returnInWords', () => {
  test('needs_decision in words', () => {
    expect(returnInWords('needs_decision')).toBe('needs a decision')
  })
  test('needs_design in words', () => {
    expect(returnInWords('needs_design')).toBe('needs design')
  })
  test('needs_respec in words', () => {
    expect(returnInWords('needs_respec')).toBe('needs the spec fixed')
  })
  test('spec_defect in words', () => {
    expect(returnInWords('spec_defect')).toBe('needs the spec fixed')
  })
  test('premise_mismatch in words', () => {
    expect(returnInWords('premise_mismatch')).toBe('needs the spec fixed')
  })
  test('contract_changed in words', () => {
    expect(returnInWords('contract_changed')).toBe('needs the spec fixed')
  })
  test('contract_drift in words', () => {
    expect(returnInWords('contract_drift')).toBe('needs the spec fixed')
  })
  test('cant_tell in words', () => {
    expect(returnInWords('cant_tell')).toBe("can't tell from the evidence")
  })
  test('integration_critical in words', () => {
    expect(returnInWords('integration_critical')).toBe('needs a decision on the merged work')
  })
  test('an unknown return reads as words', () => {
    expect(returnInWords('some_thing')).toBe('some thing')
  })
})

describe('claudePrompt', () => {
  const s = snap([], { store: '/repo/.agentics', effort: 'auth' })
  const spec = { spec: { path: '/repo/.agentics/auth/DESIGN.md', line: 12 }, returns: [] }

  test('nothing for a finished node', () => {
    for (const status of ['merged', 'integrated', 'landed']) {
      expect(claudePrompt(s, node('a', { status }))).toBeNull()
    }
    expect(claudePrompt(s, node('.', { status: 'landed' }))).toBeNull()
  })
  test('an unfinished node resumes the effort, naming itself and where it stopped', () => {
    for (const status of ['planned', 'active', 'approved']) {
      const p = claudePrompt(s, node('api.cache', { status, stage: 'fix round 2', files: spec }))!
      expect(p).toContain('agentics:develop')
      expect(p).toContain('`auth` in `/repo`')
      expect(p).toContain('`api.cache`')
      expect(p).toContain(status)
      expect(p).toContain('fix round 2')
      expect(p).toContain(spec.spec.path)
    }
  })
  test('a node parked only through its descendants names the ones that wait', () => {
    const event = { kind: 'parked', seq: 3, return: 'needs_decision', question: 'Keep the cache?' }
    const nodes = [
      node('.', { kind: 'composite', status: 'parked' }),
      node('api', { kind: 'composite', status: 'parked' }),
      node('api.cache', { status: 'parked', event }),
      node('api.ttl', { status: 'active' }),
      node('web', { kind: 'design', status: 'open' }),
    ]
    const tree = snap(nodes, { store: '/repo/.agentics', effort: 'auth' })
    const api = claudePrompt(tree, nodes[1])!
    expect(api).toContain('agentics:develop')
    expect(api).toContain('`api.cache`')
    expect(api).not.toContain('`api.ttl`')
    expect(api).not.toContain('`web`')
    const root = claudePrompt(tree, nodes[0])!
    expect(root).toContain('`api.cache`')
    expect(root).toContain('`web`')
  })
  test('an integrated root asks to land the effort', () => {
    const p = claudePrompt(s, node('.', { kind: 'composite', status: 'integrated' }))!
    expect(p).toContain('agentics:develop')
    expect(p).toContain('land')
    expect(p).toContain('`auth` in `/repo`')
  })
  test('an open folder asks for design, naming the repo and not the store', () => {
    const p = claudePrompt(s, node('api', { kind: 'design', status: 'open' }))!
    expect(p).toContain('agentics:design')
    expect(p).toContain('`api`')
    expect(p).toContain('`auth` in `/repo`')
  })
  test('a parked node carries its return and question', () => {
    const event = { kind: 'parked', seq: 3, return: 'needs_decision', question: 'Keep the cache?' }
    const p = claudePrompt(s, node('api.cache', { status: 'parked', event, files: spec }))!
    expect(p).toContain('agentics:develop')
    expect(p).toContain(returnInWords('needs_decision'))
    expect(p).toContain('Keep the cache?')
    expect(p).toContain(`${spec.spec.path}:${spec.spec.line}`)
  })
  test('an unfinished node carries its card: every fact, then how to relaunch it', () => {
    const card = {
      next: { action: 'verify', why: 'a finished series left unmeasured' },
      behind: 3,
      report: { dispatch: 'api.cache.implementer.leaf.r2', lead: 'Two worldgen tests time out.' },
      notes: [{ seq: 9, by: 'session', text: 'rebased onto the folder branch' }, { seq: 7, by: 'session', text: 'the base lacks the fix' }],
      relaunch: { execution: '20260929-075434', root: 'api', retry: ['api.cache'] },
      checkout_changed: { dispatch: 'api.cache.implementer.leaf.r2', paths: ['README.md', 'docs/notes.md'] },
    }
    const n = node('api.cache', { status: 'escalated', event: { kind: 'escalated', seq: 4, reason: 'tests red' }, card })
    const p = claudePrompt(s, n)!
    const facts = cardFacts(n)
    expect(facts.map((f) => f.label)).toEqual(['Next', 'Behind', 'Last report', 'Checkout changed', 'Note', 'Note'])
    for (const f of facts) expect(p).toContain(`${f.label}: ${f.text}`)
    const said = [card.next.action, card.next.why, String(card.behind), card.report.lead, card.checkout_changed.dispatch,
      ...card.checkout_changed.paths, ...card.notes.map((x) => x.text)]
    for (const x of said) expect(facts.some((f) => f.text.includes(x))).toBe(true)
    expect(p).toContain(card.relaunch.execution)
    expect(p).toContain(`\`${card.relaunch.root}\``)
    expect(p).toContain(`retry ${JSON.stringify(card.relaunch.retry)}`)
  })
  test('an empty card adds nothing, and a branch that is level is not called behind', () => {
    const bare = node('api.cache', { status: 'planned' })
    expect(cardFacts(bare)).toEqual([])
    expect(claudePrompt(s, bare)).not.toContain('Relaunch')
    const level = node('api.cache', { card: { ...bare.card, behind: 0 } })
    expect(cardFacts(level)).toEqual([])
  })
  test('an escalated node carries its reason and detail', () => {
    const event = { kind: 'escalated', seq: 4, reason: 'tests red', detail: 'three failures' }
    const p = claudePrompt(s, node('api.cache', { status: 'escalated', event }))!
    expect(p).toContain('escalated')
    expect(p).toContain('tests red')
    expect(p).toContain('three failures')
    expect(p).not.toContain('Spec:')
  })
})

describe('problemText', () => {
  test('agentics_missing sentence', () => {
    expect(problemText({ code: 'agentics_missing', path: '/opt/agentics' })).toBe(
      "The viewer can't find agentics. It looked at /opt/agentics. Install agentics, or set agentics_path in ~/.agentics-viewer/state.json.",
    )
  })
  test('agentics_too_old sentence', () => {
    expect(problemText({ code: 'agentics_too_old', version: '3.2.0', path: '/opt/agentics' })).toBe(
      'agentics 3.2.0 at /opt/agentics has no snapshot command. It arrives in agentics 4.0.0.',
    )
  })
  test('format_mismatch sentence', () => {
    expect(problemText({ code: 'format_mismatch', path: '/opt/agentics', format: FORMAT + 1 })).toBe(
      `This viewer reads snapshot format ${FORMAT}. agentics at /opt/agentics writes format ${FORMAT + 1}. Update agentics-viewer.`,
    )
    expect(problemText({ code: 'format_mismatch', path: '/opt/agentics', format: FORMAT - 1 })).toMatch(/Update agentics.$/)
  })
  test('snapshot_failed sentence', () => {
    expect(problemText({ code: 'snapshot_failed', detail: 'ECONNREFUSED' })).toBe('The first refresh failed: ECONNREFUSED.')
  })
  test('project_gone sentence', () => {
    expect(problemText({ code: 'project_gone', path: '/work/proj' })).toBe('This project folder is gone: /work/proj.')
  })
})

describe('text helpers', () => {
  test('stale text', () => {
    const since = new Date(2026, 8, 27, 14, 2, 0)
    expect(staleText({ code: 'snapshot_failed', detail: 'boom' }, since)).toBe(
      'Showing the board from 14:02. The last refresh failed: boom.',
    )
  })

  test('stale text without detail', () => {
    const since = new Date(2026, 8, 27, 14, 2, 0)
    expect(staleText({ code: 'snapshot_failed', detail: '' }, since)).toBe('Showing the board from 14:02. The last refresh failed.')
  })

  test('malformed text', () => {
    expect(malformedText(3)).toBe("3 lines in the logs couldn't be read, so the board may be missing nodes.")
    expect(malformedText(1)).toBe("1 line in the logs couldn't be read, so the board may be missing nodes.")
  })

  test('no efforts text', () => {
    expect(noEffortsText('eva-plays-2')).toBe('No active efforts in eva-plays-2. Start one with /agentics:design.')
  })

  test('browse error text', () => {
    expect(browseErrorText('x')).toBe("Couldn't open the folder dialog: x.")
  })

  test('fixed page sentences', () => {
    expect(TEXT.noProject).toBe('Open a project to watch its efforts.')
    expect(TEXT.lostServer).toBe('Lost the viewer server. Reconnecting.')
    expect(TEXT.browseWaiting).toBe('The folder dialog is open. It may be behind this window.')
  })

  test('kind words', () => {
    expect(kindWord('leaf')).toBe('task')
    expect(kindWord('composite')).toBe('folder')
    expect(kindWord('design')).toBe('design')
    expect(kindWord('mystery')).toBe('mystery')
  })

  test('a stored return is labelled by its dispatch', () => {
    expect(returnLabel('/repo/.agentics/e/executions/20261008-100000/returns/api.cache.implementer.leaf.r2.json')).toBe('Return, api.cache.implementer.leaf.r2')
  })

  test('a file that is not a stored return is labelled by its whole name', () => {
    expect(returnLabel('/repo/notes.txt')).toBe('Return, notes.txt')
  })
})

describe('acks', () => {
  test('acks append newest last', () => {
    expect(addAck(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
  })

  test('an ack is never duplicated', () => {
    expect(addAck(['a', 'b', 'c'], 'a')).toEqual(['b', 'c', 'a'])
  })

  test('acks are capped', () => {
    expect(addAck(['a', 'b', 'c'], 'd', 3)).toEqual(['b', 'c', 'd'])
  })
})

describe('visibleRows', () => {
  test('collapse hides descendants', () => {
    const s = snap([node('.'), node('a'), node('a.x'), node('b')])
    const m = buildModel(s)
    const rows = visibleRows(m, '', new Set(['a']))
    expect(rows).toContain('.')
    expect(rows).toContain('a')
    expect(rows).toContain('b')
    expect(rows).not.toContain('a.x')
  })

  test('the filter keeps matches and their ancestors', () => {
    const s = snap([node('.'), node('ops'), node('ops.action-queue'), node('ops.other'), node('solo')])
    const m = buildModel(s)
    const rows = visibleRows(m, 'QUEUE', new Set())
    expect([...rows].sort()).toEqual(['.', 'ops', 'ops.action-queue'])
  })

  test('the filter matches titles', () => {
    const s = snap([node('.'), node('a', { title: 'Refresh the annunciator' }), node('b', { title: 'Something else' })])
    const m = buildModel(s)
    const rows = visibleRows(m, 'annunciator', new Set())
    expect(rows).toContain('a')
    expect(rows).not.toContain('b')
  })

  test('filtering ignores collapse', () => {
    const s = snap([node('.'), node('a'), node('a.x')])
    const m = buildModel(s)
    const rows = visibleRows(m, 'x', new Set(['a']))
    expect(rows).toContain('a.x')
  })
})

describe('moveSelection', () => {
  test('selection moves through rows', () => {
    expect(moveSelection(['a', 'b', 'c'], 'a', 'down')).toBe('b')
    expect(moveSelection(['a', 'b', 'c'], 'c', 'up')).toBe('b')
  })

  test('selection stops at the ends', () => {
    expect(moveSelection(['a', 'b', 'c'], 'c', 'down')).toBe('c')
    expect(moveSelection(['a', 'b', 'c'], 'a', 'up')).toBe('a')
  })

  test('selection starts at an end', () => {
    expect(moveSelection(['a', 'b', 'c'], null, 'down')).toBe('a')
    expect(moveSelection(['a', 'b', 'c'], null, 'up')).toBe('c')
    expect(moveSelection(['a', 'b', 'c'], 'ghost', 'down')).toBe('a')
  })

  test('no rows, no selection', () => {
    expect(moveSelection([], null, 'down')).toBeNull()
    expect(moveSelection([], 'a', 'up')).toBeNull()
  })
})

describe('subtreeDone', () => {
  test('a finished folder is done', () => {
    const s = snap([node('.', { kind: 'composite' }), node('a', { kind: 'composite' }), node('a.x', { status: 'merged' }), node('a.y', { status: 'landed' })])
    const m = buildModel(s)
    expect(subtreeDone(m, 'a')).toBe(true)
  })

  test('one unfinished leaf keeps a folder live', () => {
    const s = snap([node('.', { kind: 'composite' }), node('a', { kind: 'composite' }), node('a.x', { status: 'merged' }), node('a.y', { status: 'active' })])
    const m = buildModel(s)
    expect(subtreeDone(m, 'a')).toBe(false)
  })

  test('an empty folder is not done', () => {
    const s = snap([node('.', { kind: 'composite' }), node('a', { kind: 'composite' })])
    const m = buildModel(s)
    expect(subtreeDone(m, 'a')).toBe(false)
  })
})

describe('ago', () => {
  test('ago buckets', () => {
    const now = Date.UTC(2026, 0, 1, 12, 0, 0)
    expect(ago(new Date(now - 30_000).toISOString(), now)).toBe('just now')
    expect(ago(new Date(now - 5 * 60_000).toISOString(), now)).toBe('5 min ago')
    expect(ago(new Date(now - 3 * 3_600_000).toISOString(), now)).toBe('3 h ago')
    expect(ago(new Date(now - 2 * 86_400_000).toISOString(), now)).toBe('2 d ago')
  })

  test('a future commit time reads just now', () => {
    // 10 minutes ahead is well past the 60 s "just now" window if it were in
    // the past, so this isolates the future-clock-skew rule from that bucket.
    const now = Date.UTC(2026, 0, 1, 12, 0, 0)
    expect(ago(new Date(now + 10 * 60_000).toISOString(), now)).toBe('just now')
  })
})

describe('vscodeLink', () => {
  test('vscode links encode spaces and keep the drive', () => {
    expect(vscodeLink('C:\\My Work\\a b\\DESIGN.md', 12)).toBe('vscode://file/C:/My%20Work/a%20b/DESIGN.md:12')
  })

  test('no line, no suffix', () => {
    expect(vscodeLink('C:\\My Work\\a b\\DESIGN.md', null)).toBe('vscode://file/C:/My%20Work/a%20b/DESIGN.md')
  })
})

describe('claudeCodeLink', () => {
  const repo = 'C:/My Work/a&b'
  const prompt = 'Use agentics:develop on `x` & go?\nSpec: `C:/My Work/DESIGN.md:12`'

  test('the desktop app gets the prompt and the folder back unchanged', () => {
    const url = new URL(claudeCodeLink(repo, prompt)!)
    expect(url.protocol).toBe('claude:')
    expect(url.host + url.pathname).toBe('code/new')
    expect(url.searchParams.get('q')).toBe(prompt)
    expect(url.searchParams.get('folder')).toBe(repo)
  })

  test('no link for a prompt the app would cut short', () => {
    expect(claudeCodeLink(repo, 'a'.repeat(CLAUDE_LINK_PROMPT_MAX))).not.toBeNull()
    expect(claudeCodeLink(repo, 'a'.repeat(CLAUDE_LINK_PROMPT_MAX + 1))).toBeNull()
  })
})

describe('spend view', () => {
  const spend = (extra: Partial<Spend>): Spend => ({ dispatches: 0, tokens: 0, usd: 0, unmeasured: 0, ...extra })

  test('cost, tokens and dispatches, with a row per model, dearest first', () => {
    const v = spendView({
      ...spend({ dispatches: 23, tokens: 1_840_000, usd: 4.123 }),
      by_model: {
        'claude-haiku-4-5': spend({ dispatches: 15, tokens: 1_070_475, usd: 0.47 }),
        'claude-sonnet-5': spend({ dispatches: 8, tokens: 3_332_829, usd: 3.653 }),
      },
    })
    expect([v.cost, v.tokens, v.dispatches]).toEqual(['$4.12', '1.8M tokens', '23 dispatches'])
    expect(v.rows).toEqual([
      { model: 'sonnet-5', dispatches: '8', tokens: '3.3M', cost: '$3.65' },
      { model: 'haiku-4-5', dispatches: '15', tokens: '1.1M', cost: '$0.47' },
    ])
  })

  test('one dispatch, a cost under a cent, and no rows without a per-model split', () => {
    const v = spendView(spend({ dispatches: 1, tokens: 800, usd: 0.001 }))
    expect([v.cost, v.tokens, v.dispatches]).toEqual(['<$0.01', '800 tokens', '1 dispatch'])
    expect(v.rows).toEqual([])
  })

  test('unmeasured dispatches are named, and a cost that leaves some out is marked as a floor', () => {
    const lost = spend({ dispatches: 5, tokens: 2000, usd: 0.5, unmeasured: 2 })
    const v = spendView({ ...lost, by_model: { 'claude-opus-5-5': lost } })
    expect([v.cost, v.dispatches]).toEqual(['$0.50+', '5 dispatches (2 unmeasured)'])
    expect(v.rows.map((r) => [r.model, r.cost])).toEqual([['opus-5-5', '$0.50+']])
  })

  test('no figures when nothing was measured', () => {
    expect(spendView(spend({ dispatches: 20, unmeasured: 20 }))).toEqual({ cost: null, tokens: null, dispatches: '20 dispatches, nothing measured', rows: [] })
  })

  test("a node's spend is agentics' own: a leaf's from per_leaf, a folder's from per_folder", () => {
    const leaf = spend({ dispatches: 2, tokens: 100, usd: 1 })
    const folder = spend({ dispatches: 9, tokens: 900, usd: 7, unmeasured: 1 })
    const cost = { ...spend({}), by_model: {}, per_leaf: { 'a.x': leaf }, per_folder: { a: folder } }
    expect(nodeSpend(cost, node('a.x'))).toEqual(leaf)
    expect(nodeSpend(cost, node('a', { kind: 'composite' }))).toEqual(folder)
    expect(nodeSpend(cost, node('a.y'))).toBeNull()
    expect(nodeSpend(cost, node('b', { kind: 'composite' }))).toBeNull()
  })

  test('counts just under a million round up to it', () => {
    expect([compactCount(999), compactCount(1499), compactCount(999_960), compactCount(2_449_000)]).toEqual(['999', '1k', '1.0M', '2.4M'])
  })
})

describe('live activity', () => {
  const at = '2026-10-08T10:00:00.000Z'
  const live = { dispatch: 'a.implementer.leaf.r1', turns: 3, tool: { name: 'Bash', target: 'npm test' }, at }

  test('names the tool, its target, the turns and how long ago', () => {
    const now = new Date(at).getTime() + 5 * 60_000
    expect(liveLine(live, now)).toBe(`Running Bash npm test, 3 turns, last ${ago(at, now)}`)
  })

  test('a tool with no target, and one turn', () => {
    const now = new Date(at).getTime()
    expect(liveLine({ ...live, turns: 1, tool: { name: 'Read', target: '' } }, now)).toBe(`Running Read, 1 turn, last ${ago(at, now)}`)
  })

  test('a call that has made no tool call yet', () => {
    const now = new Date(at).getTime()
    expect(liveLine({ ...live, turns: 0, tool: { name: '', target: '' } }, now)).toBe(`Running, no tool call yet, 0 turns, last ${ago(at, now)}`)
  })
})

describe('tabTitle and tileKey', () => {
  test('tab title names the effort and counts tiles', () => {
    expect(tabTitle([], null, '1.2.3')).toBe('Agentics Viewer 1.2.3')
    expect(tabTitle([], 'eff', '1.2.3')).toBe('Agentics Viewer 1.2.3: eff')
    const tiles: Tile[] = [
      { node: 'a', kind: 'stop', seq: 1, title: 't', why: 'w' },
      { node: 'b', kind: 'hold', seq: 2, title: 't', why: 'w' },
    ]
    expect(tabTitle(tiles, 'eff', '1.2.3')).toBe('(2) Agentics Viewer 1.2.3: eff')
    const quiet: Tile[] = [{ node: 'c', kind: 'session', seq: 3, title: 't', why: 'w' }, { node: 'd', kind: 'veto', seq: 4, title: 't', why: 'w' }]
    expect(tabTitle([...tiles, ...quiet], 'eff', '1.2.3')).toBe('(2) Agentics Viewer 1.2.3: eff')
    expect(tabTitle(quiet, 'eff', '1.2.3')).toBe('Agentics Viewer 1.2.3: eff')
  })

  test('tile key', () => {
    const t: Tile = { node: 'n1', kind: 'hold', seq: 4, title: 't', why: 'w' }
    expect(tileKey('proj', 'eff', t)).toBe('proj|eff|n1|4')
  })
})

test('an effort still in design, with no nodes, builds an empty model instead of throwing', () => {
  const m = buildModel(snap([]))
  expect(m.order).toEqual([])
  expect(m.nodes.size).toBe(0)
  expect(m.tiles).toEqual([])
})

test('a node writes its expects, or its locus from agentics before 6.0.0', () => {
  expect(writes(node('a', { expects: ['src/a.ts'] }))).toEqual(['src/a.ts'])
  expect(writes(node('a', { expects: undefined, locus: ['src/b.ts'] }))).toEqual(['src/b.ts'])
  expect(writes(node('a', { expects: undefined }))).toEqual([])
})

describe('who holds a stop', () => {
  const stopped = (holder: 'user' | 'session' | 'nobody', status = 'parked') =>
    node('a', { status, event: { kind: status, seq: 4, question: 'q', reason: 'r', holder } })

  test('a question open on it waits on you', () => {
    for (const status of ['parked', 'escalated']) {
      const r = lampAndWording(stopped('user', status), null, [])
      expect(r.lamp).toBe('hold')
      expect(r.status).toBe('waiting on you')
    }
  })

  test('the session having it is neither yellow nor red, and asks nothing of you', () => {
    for (const status of ['parked', 'escalated']) {
      const n = stopped('session', status)
      const r = lampAndWording(n, null, [])
      expect(r.lamp).toBe('work')
      expect(r.status).toBe('the session has it')
      expect(needsYou(n)).toBeNull()
      expect(claudePrompt(snap([node('.'), n]), n)).toBeNull()
    }
  })

  test('nobody having it is red, and offers a way to pick it up', () => {
    for (const status of ['parked', 'escalated']) {
      const n = stopped('nobody', status)
      const r = lampAndWording(n, null, [])
      expect(r.lamp).toBe('stop')
      expect(r.status).toBe('nobody is handling this')
      expect(claudePrompt(snap([node('.'), n]), n)).toContain('pick up')
    }
  })

  test('tiles say the same, worst first, and only yellow and red need you', () => {
    const s = snap([
      node('.'),
      node('calm', { status: 'parked', event: { kind: 'parked', seq: 9, holder: 'session' } }),
      node('asked', { status: 'parked', event: { kind: 'parked', seq: 5, holder: 'user', asked: 6 } }),
      node('gone', { status: 'escalated', event: { kind: 'escalated', seq: 3, holder: 'nobody' } }),
    ])
    expect(buildModel(s).tiles.map((t) => [t.kind, t.title])).toEqual([
      ['stop', 'Nobody is handling gone'],
      ['hold', 'asked is waiting on you'],
      ['session', 'The session has calm'],
    ])
  })

  test('a parent counts each kind of holder apart, and offers nothing when only the session is at work', () => {
    const calm = node('p.calm', { parent: 'p', status: 'parked', event: { kind: 'parked', seq: 9, holder: 'session' } })
    const s = snap([node('.'), node('p', { status: 'parked' }), calm])
    const m = buildModel(s)
    expect(m.nodes.get('p')!.facts).toEqual(['1 with the session'])
    expect(m.nodes.get('p')!.alertBelow).toBeNull()
    expect(claudePrompt(s, s.nodes[1]!)).toBeNull()
  })

  test('a stop from agentics before 7.2.0 reads as it always did', () => {
    const parked = node('a', { status: 'parked', event: { kind: 'parked', seq: 1 } })
    const escalated = node('b', { status: 'escalated', event: { kind: 'escalated', seq: 2 } })
    expect(lampAndWording(parked, null, []).status).toBe('waiting on you')
    expect(lampAndWording(escalated, null, []).status).toBe('escalated')
  })
})
