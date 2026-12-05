import { describe, expect, test } from 'vitest'
import { node, snap } from './snapshot-fixture.ts'
import { buildModel } from '../web/model.ts'
import { layoutClassic, layoutTree, routeDeps, BLOCK, STACK_MAX } from '../web/layout.ts'

describe('layoutTree', () => {
  test('every node is placed', () => {
    const s = snap([node('.'), node('a'), node('a.x'), node('a.y'), node('b')])
    const m = buildModel(s)
    const { placed } = layoutTree(m)
    for (const id of m.order) expect(placed.has(id)).toBe(true)
  })

  // Ten groups of one to eight leaves each, like an effort's foundations.
  const wide = snap([
    node('.'),
    ...Array.from({ length: 10 }, (_, g) => [
      node(`g${g}`, { kind: 'composite' }),
      ...Array.from({ length: 1 + (g % 8) }, (_, l) => node(`g${g}.l${l}`)),
    ]).flat(),
  ])

  test('no two blocks overlap', () => {
    const blocks = [...layoutTree(buildModel(wide)).placed.values()]
    for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        const [a, b] = [blocks[i], blocks[j]]
        const apart = a.x + BLOCK.w <= b.x || b.x + BLOCK.w <= a.x || a.y + BLOCK.h <= b.y || b.y + BLOCK.h <= a.y
        expect(apart, `${a.id} and ${b.id}`).toBe(true)
      }
    }
  })

  test('every child sits below its parent and to its right', () => {
    const m = buildModel(wide)
    const { placed } = layoutTree(m)
    for (const id of m.order) {
      const parent = placed.get(id)!
      for (const kid of m.nodes.get(id)!.children) {
        expect(placed.get(kid)!.y).toBeGreaterThanOrEqual(parent.y + BLOCK.h)
        expect(placed.get(kid)!.x).toBeGreaterThan(parent.x)
      }
    }
  })

  test('leaves under one parent stack in a column, then start another', () => {
    const leaves = (n: number) => snap([node('.'), ...Array.from({ length: n }, (_, i) => node(`l${i}`))])
    const columns = (n: number) => new Set([...layoutTree(buildModel(leaves(n))).placed.values()].filter((p) => p.id !== '.').map((p) => p.x)).size
    expect(columns(STACK_MAX)).toBe(1)
    expect(columns(STACK_MAX + 1)).toBe(2)
  })

  test('children with subtrees alternate: a column under the root, a row below that, a column below that', () => {
    // Three levels of groups, two to a parent, each bottom group holding one leaf.
    const ids = ['a', 'b'].flatMap((a) => [a, ...['p', 'q'].flatMap((p) => [`${a}.${p}`, ...['s', 't'].flatMap((s) => [`${a}.${p}.${s}`, `${a}.${p}.${s}.l`])])])
    const m = buildModel(snap([node('.'), ...ids.map((id) => node(id))]))
    const { placed } = layoutTree(m)
    const runs = (parent: string, axis: 'x' | 'y') => {
      const kids = m.nodes.get(parent)!.children.map((id) => placed.get(id)!)
      const across = axis === 'x' ? 'y' : 'x'
      expect(new Set(kids.map((p) => p[across])).size, `${parent}'s groups share one ${across}`).toBe(1)
      for (let i = 1; i < kids.length; i++) expect(kids[i][axis], `${parent}'s groups in order`).toBeGreaterThan(kids[i - 1][axis])
    }
    runs('.', 'y')
    for (const a of ['a', 'b']) {
      runs(a, 'x')
      for (const p of ['p', 'q']) runs(`${a}.${p}`, 'y')
    }
  })

  test('a child comes after a sibling it depends on: below it in a column, right of it in a row', () => {
    // Under the root (a column): leaf d depends on group g. Under g (a row): leaf g.d on group g.h.
    const s = snap([
      node('.'),
      node('d', { deps: ['g'] }),
      node('g'),
      node('g.d', { deps: ['g.h'] }),
      node('g.h'),
      node('g.h.l'),
    ])
    const { placed } = layoutTree(buildModel(s))
    expect(placed.get('d')!.y).toBeGreaterThan(placed.get('g')!.y)
    expect(placed.get('g.d')!.x).toBeGreaterThan(placed.get('g.h')!.x)
  })

  // Under the root (a column): a, whose row holds a shallow group then a deep one, then b.
  const tuck = snap([
    node('.'),
    ...['a', 'a.p', 'a.p.l', 'a.q', ...Array.from({ length: 5 }, (_, i) => `a.q.l${i}`), 'b', 'b.x'].map((id) => node(id)),
  ])

  test('a slot tucks into the room a shallower subtree before it leaves', () => {
    const { placed } = layoutTree(buildModel(tuck))
    expect(placed.get('b')!.y).toBeLessThan(placed.get('a.q.l4')!.y)
  })

  test('blocks of sibling subtrees in line keep twice the in-group gap, diagonal ones the ordinary gap', () => {
    for (const s of [wide, tuck]) {
      const m = buildModel(s)
      const { placed } = layoutTree(m)
      const under = (id: string): string[] => [id, ...m.nodes.get(id)!.children.flatMap(under)]
      for (const id of m.order) {
        const kids = m.nodes.get(id)!.children
        for (const [i, c1] of kids.entries()) {
          for (const c2 of kids.slice(i + 1)) {
            if (m.nodes.get(c1)!.children.length === 0 && m.nodes.get(c2)!.children.length === 0) continue
            for (const a of under(c1).map((n) => placed.get(n)!)) {
              for (const b of under(c2).map((n) => placed.get(n)!)) {
                const gx = Math.abs(a.x - b.x) - BLOCK.w
                const gy = Math.abs(a.y - b.y) - BLOCK.h
                const apart =
                  gx < 0 ? gy >= 2 * BLOCK.rowGap
                  : gy < 0 ? gx >= 2 * BLOCK.colGap
                  : gx >= BLOCK.colGap || gy >= BLOCK.rowGap
                expect(apart, `${a.id} and ${b.id}`).toBe(true)
              }
            }
          }
        }
      }
    }
  })

  test('no track runs through a block other than its own two ends', () => {
    for (const s of [wide, tuck]) {
      const { placed, links } = layoutTree(buildModel(s))
      for (const l of links) {
        for (const p of placed.values()) {
          if (p.id === l.parent || p.id === l.child) continue
          l.points.slice(1).forEach(([x, y], i) => {
            const [px, py] = l.points[i]
            const crosses = Math.min(x, px) < p.x + BLOCK.w && Math.max(x, px) > p.x && Math.min(y, py) < p.y + BLOCK.h && Math.max(y, py) > p.y
            expect(crosses, `${l.parent}>${l.child} through ${p.id}`).toBe(false)
          })
        }
      }
    }
  })

  test('every parent-child pair gets a track from the parent to the child', () => {
    const m = buildModel(wide)
    const { placed, links } = layoutTree(m)
    const pairs = m.order.flatMap((id) => m.nodes.get(id)!.children.map((kid) => `${id}>${kid}`))
    expect(links.map((l) => `${l.parent}>${l.child}`).sort()).toEqual(pairs.sort())
    const inside = ([x, y]: [number, number], p: { x: number; y: number }) =>
      x >= p.x && x <= p.x + BLOCK.w && y >= p.y && y <= p.y + BLOCK.h
    for (const l of links) {
      expect(inside(l.points[0], placed.get(l.parent)!)).toBe(true)
      expect(inside(l.points[l.points.length - 1], placed.get(l.child)!)).toBe(true)
    }
  })

  test('orphans hang from the root', () => {
    const s = snap([node('.'), node('a', { parent: 'ghost' })])
    const m = buildModel(s)
    const { links } = layoutTree(m)
    expect(links).toContainEqual(expect.objectContaining({ parent: '.', child: 'a' }))
  })

  test('the layout starts at the origin and reports its size', () => {
    const s = snap([node('.'), node('a'), node('a.x'), node('b')])
    const m = buildModel(s)
    const { placed, width, height } = layoutTree(m)
    let minX = Infinity
    let minY = Infinity
    let maxRight = 0
    let maxBottom = 0
    for (const p of placed.values()) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxRight = Math.max(maxRight, p.x + BLOCK.w)
      maxBottom = Math.max(maxBottom, p.y + BLOCK.h)
    }
    expect(minX).toBe(0)
    expect(minY).toBe(0)
    expect(width).toBe(maxRight)
    expect(height).toBe(maxBottom)
  })
})

describe('layoutClassic', () => {
  // A root over groups of uneven depth and width, so packing and centring both matter.
  const uneven = snap([
    node('.'),
    ...['a', 'a.x', 'a.y', 'a.y.1', 'a.y.2', 'a.y.3', 'b', 'c', 'c.p', 'c.p.q', 'c.p.q.r', 'd', 'd.1', 'd.2'].map((id) => node(id)),
  ])
  const forest = [uneven, snap([node('.'), node('a')]), snap([node('.')])]

  test('every node is placed and no two blocks overlap', () => {
    for (const s of forest) {
      const m = buildModel(s)
      const blocks = [...layoutClassic(m).placed.values()]
      expect(blocks.map((b) => b.id).sort()).toEqual([...m.order].sort())
      for (let i = 0; i < blocks.length; i++) {
        for (let j = i + 1; j < blocks.length; j++) {
          const [a, b] = [blocks[i], blocks[j]]
          const apart = a.x + BLOCK.w <= b.x || b.x + BLOCK.w <= a.x || a.y + BLOCK.h <= b.y || b.y + BLOCK.h <= a.y
          expect(apart, `${a.id} and ${b.id}`).toBe(true)
        }
      }
    }
  })

  test('each level is one row, the next one below the last', () => {
    const m = buildModel(uneven)
    const { placed } = layoutClassic(m)
    const depth = (id: string): number => (id === '.' ? 0 : id.split('.').length)
    const rows = new Map<number, Set<number>>()
    for (const id of m.order) rows.set(depth(id), (rows.get(depth(id)) ?? new Set()).add(placed.get(id)!.y))
    for (const [d, ys] of rows) {
      expect(ys.size, `level ${d}`).toBe(1)
      if (d > 0) expect([...ys][0]).toBeGreaterThanOrEqual([...rows.get(d - 1)!][0] + BLOCK.h)
    }
  })

  test('siblings run left to right in sibling order, the parent centred over them', () => {
    const m = buildModel(uneven)
    const { placed } = layoutClassic(m)
    for (const id of m.order) {
      const kids = m.nodes.get(id)!.children.map((k) => placed.get(k)!)
      if (kids.length === 0) continue
      for (let i = 1; i < kids.length; i++) expect(kids[i].x, `${kids[i].id}`).toBeGreaterThanOrEqual(kids[i - 1].x + BLOCK.w + BLOCK.colGap)
      expect(placed.get(id)!.x).toBeCloseTo((kids[0].x + kids.at(-1)!.x) / 2)
    }
  })

  test('a subtree tucks under a wider neighbour instead of waiting beside its whole width', () => {
    // b is a lone leaf between two wide groups: packed by level, it sits nearer a than a's widest row.
    const { placed } = layoutClassic(buildModel(uneven))
    expect(placed.get('b')!.x).toBeLessThan(placed.get('a.y.3')!.x + BLOCK.w)
  })

  test('every track runs from its parent\'s bottom down to its child\'s top, in orthogonal legs', () => {
    const m = buildModel(uneven)
    const { placed, links } = layoutClassic(m)
    const pairs = m.order.flatMap((id) => m.nodes.get(id)!.children.map((kid) => `${id}>${kid}`))
    expect(links.map((l) => `${l.parent}>${l.child}`).sort()).toEqual(pairs.sort())
    for (const l of links) {
      const p = placed.get(l.parent)!
      const c = placed.get(l.child)!
      expect(l.points[0]).toEqual([p.x + BLOCK.w / 2, p.y + BLOCK.h])
      expect(l.points.at(-1)).toEqual([c.x + BLOCK.w / 2, c.y])
      l.points.slice(1).forEach(([x, y], i) => {
        const [px, py] = l.points[i]
        expect(x === px || y === py).toBe(true)
      })
    }
  })

  test('the layout starts at the origin and reports its size', () => {
    const { placed, width, height } = layoutClassic(buildModel(uneven), 90)
    const all = [...placed.values()]
    expect(Math.min(...all.map((p) => p.x))).toBe(0)
    expect(Math.min(...all.map((p) => p.y))).toBe(0)
    expect(width).toBe(Math.max(...all.map((p) => p.x + BLOCK.w)))
    expect(height).toBe(Math.max(...all.map((p) => p.y + 90)))
  })
})

describe('routeDeps', () => {
  // A chain a -> b -> c -> d plus a -> d, all siblings in one column.
  const s = snap([
    node('.'),
    node('a'),
    node('b', { deps: ['a'] }),
    node('c', { deps: ['b'] }),
    node('d', { deps: ['c', 'a'] }),
  ])
  const layout = layoutTree(buildModel(s))
  const edges = s.nodes.flatMap((n) => n.deps.map((d) => ({ from: d, to: n.id })))
  const routes = routeDeps(edges, layout.placed, BLOCK.h)

  test('no two edges share an end on the same block', () => {
    const ends = routes.flatMap((r) => [`${r.from}@${r.fromY}`, `${r.to}@${r.toY}`])
    expect(new Set(ends).size).toBe(ends.length)
  })

  test('an edge enters the upper half of the blocked node and leaves the lower half of the blocker', () => {
    for (const r of routes) {
      const from = layout.placed.get(r.from)!
      const to = layout.placed.get(r.to)!
      expect(r.fromY).toBeGreaterThan(from.y + BLOCK.h / 2)
      expect(r.toY).toBeLessThan(to.y + BLOCK.h / 2)
    }
  })

  const lo = (r: (typeof routes)[number]): number => Math.min(r.fromY, r.toY)
  const hi = (r: (typeof routes)[number]): number => Math.max(r.fromY, r.toY)
  const route = (from: string, to: string) => routes.find((r) => r.from === from && r.to === to)!

  test('edges that do not overlap share the innermost rail', () => {
    const chain = [route('a', 'b'), route('b', 'c'), route('c', 'd')]
    const innermost = Math.min(...routes.map((r) => r.railX))
    for (const r of chain) expect(r.railX).toBe(innermost)
  })

  test('an edge containing another runs outside it', () => {
    const outer = route('a', 'd')
    for (const r of routes) {
      if (r !== outer && lo(r) >= lo(outer) && hi(r) <= hi(outer)) expect(outer.railX).toBeGreaterThan(r.railX)
    }
  })

  test('edges that overlap never share a rail', () => {
    for (const x of routes) {
      for (const y of routes) {
        if (x !== y && lo(x) <= hi(y) && lo(y) <= hi(x)) expect(x.railX).not.toBe(y.railX)
      }
    }
  })

  test('an edge to a node outside the layout is dropped', () => {
    expect(routeDeps([{ from: 'ghost', to: 'a' }], layout.placed, BLOCK.h)).toEqual([])
  })

  test('a rail never runs through a block', () => {
    // Groups stacked under the root, the first with leaves and a group of its own below it.
    const stacked = snap([
      node('.'),
      ...['a', 'a.x', 'a.y', 'a.g', 'a.g.l', 'a.h', 'a.h.l', 'b', 'b.x'].map((id) => node(id)),
      node('c', { deps: ['a'] }),
      node('c.x'),
    ])
    const { placed } = layoutTree(buildModel(stacked))
    const deps = [{ from: 'a', to: 'c' }, { from: 'a.x', to: 'b.x' }]
    for (const r of routeDeps(deps, placed, BLOCK.h)) {
      for (const p of placed.values()) {
        const across = p.x < r.railX && r.railX < p.x + BLOCK.w
        const along = p.y < Math.max(r.fromY, r.toY) && Math.min(r.fromY, r.toY) < p.y + BLOCK.h
        expect(across && along, `${r.from}>${r.to} through ${p.id}`).toBe(false)
      }
    }
  })
})
