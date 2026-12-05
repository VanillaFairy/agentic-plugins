// The parts of the snapshot agentics added for what is in front of you and what the effort spent
// outside its executions: item tiles, a node's items and adoptions on its card, the mode line, and
// the whole-effort spend.
import { describe, expect, test } from 'vitest'
import { node, snap } from './snapshot-fixture.ts'
import type { Item, Snapshot, Spend } from '../shared/snapshot.ts'
import { buildModel, cardFacts, effortSpendView, modeLine, spendView } from '../web/model.ts'

const item = (id: number, of: string, nodeId: string, extra: Partial<Item> = {}): Item =>
  ({ id, of, node: nodeId, reason: of, text: `${of} text\nsecond line`, choices: ['a', 'b'], tried: 0, ...extra })

describe('item tiles', () => {
  test('a hold or a permission lights a tile; a veto or a look is quiet; a stop keeps its own tile alone', () => {
    const parked = node('a', { status: 'parked', event: { kind: 'parked', seq: 5, return: 'needs_decision', question: 'Which?', holder: 'user' } })
    const s = snap([node('.', { kind: 'composite' }), parked, node('b')], {
      items: [item(5, 'question', 'a'), item(7, 'hold', 'b'), item(8, 'permission', ''), item(9, 'veto', '.'), item(10, 'look', 'b')],
    })
    const tiles = buildModel(s).tiles
    expect(tiles.filter((t) => t.node === 'a')).toHaveLength(1)
    const bySeq = new Map(tiles.map((t) => [t.seq, t]))
    expect([7, 8, 9, 10].map((seq) => bySeq.get(seq)?.kind)).toEqual(['hold', 'hold', 'veto', 'veto'])
    expect(bySeq.get(8)?.node).toBe('.')
    expect(bySeq.get(7)?.why).toBe('hold text')
    expect(tiles.at(-1)?.kind).toBe('veto')
  })

  test('a snapshot without items gives only the stops their tiles', () => {
    expect(buildModel(snap([node('.', { kind: 'composite' })])).tiles).toEqual([])
  })
})

describe('card facts', () => {
  test("a node's own items come first with their choices; another node's stay off its card", () => {
    const n = node('a')
    const facts = cardFacts(n, [item(3, 'failure', 'a', { tried: 1 }), item(4, 'veto', 'b')])
    expect(facts).toHaveLength(1)
    expect(facts[0].label).toBe('Failure #3')
    expect(facts[0].text).toContain('tried 1x')
    expect(facts[0].text).toContain('a · b')
  })

  test('an item agentics stored no words for reads its reason in words', () => {
    const [fact] = cardFacts(node('a'), [item(5, 'question', 'a', { reason: 'needs_respec', text: 'needs_respec' })])
    expect(fact.text.startsWith('needs the spec fixed.')).toBe(true)
  })

  test('work adopted on a node and a task the run rewrote are on its card', () => {
    const adopted = node('a', {
      status: 'merged',
      event: { kind: 'merged', seq: 9, by: 'you', commits: ['abc1234', 'def5678'], into: 'main' },
      files: { spec: { path: '', line: null, recomposed: 12 }, returns: [] },
    })
    const labels = cardFacts(adopted).map((f) => f.label)
    expect(labels).toEqual(['Rewritten', 'Adopted'])
    expect(cardFacts(adopted)[1].text).toBe('2 commits adopted by you into main: abc1234, def5678')
  })
})

describe('mode line', () => {
  const withList = (extra: Partial<Snapshot>) => snap([node('.')], { mode: { mode: 'overseen', recorded: false }, ...extra })

  test('names the mode and the ceiling on record', () => {
    expect(modeLine(withList({ ceiling: null }))).toBe('overseen · no ceiling')
    expect(modeLine(withList({ mode: { mode: 'autonomous', recorded: true }, ceiling: { scope: 'effort', unit: 'usd', amount: 5, folder: '' } })))
      .toBe('autonomous · ceiling $5.00')
    expect(modeLine(withList({ ceiling: { scope: 'folder', unit: 'tokens', amount: 2_000_000, folder: 'api' } })))
      .toBe('overseen · ceiling 2.0M tokens on api')
  })

  test('an agentics that sends no mode gives no line', () => {
    expect(modeLine(snap([node('.')]))).toBeNull()
  })
})

describe('whole-effort spend', () => {
  const spend = (extra: Partial<Spend>): Spend => ({ dispatches: 0, tokens: 0, usd: 0, unmeasured: 0, ...extra })
  const base = { ...spend({ dispatches: 2, tokens: 1000, usd: 1 }), by_model: { 'claude-sonnet-5-5': spend({ dispatches: 2, tokens: 1000, usd: 1 }) }, per_leaf: {}, per_folder: {} }

  test('sums the executions, the runs a session started and the driving session, each on its own row', () => {
    const rule = spend({ dispatches: 1, tokens: 500, usd: 0.25 })
    const v = effortSpendView({ ...base, programs: { ...rule, by_program: { rule } }, session: { sessions: 1, turns: 4, tokens: 3000, usd: 2, unpriced: [] } })
    expect(v.cost).toBe(spendView(spend({ dispatches: 3, tokens: 4500, usd: 3.25 })).cost)
    expect(v.rows.map((r) => r.model)).toEqual(['sonnet-5-5', 'rule runs', 'driving session'])
    expect(v.rows[2]).toMatchObject({ dispatches: '4 turns', cost: '$2.00' })
  })

  test('a session in a model with no price makes the total a floor', () => {
    const v = effortSpendView({ ...base, session: { sessions: 1, turns: 1, tokens: 10, usd: null, unpriced: ['x'] } })
    expect(v.cost).toBe('$1.00+')
    expect(v.rows.at(-1)?.cost).toBe('not priced')
  })

  test('an agentics without the fields reads as the executions alone', () => {
    expect(effortSpendView(base)).toEqual(spendView(base))
  })
})
