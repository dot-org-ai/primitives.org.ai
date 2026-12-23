import { describe, expect, it } from 'vitest'
import {
  buildDependencyGraph,
  CircularDependencyError,
  detectCycles,
  getParallelGroups,
  Graph,
  hasCycles,
  topologicalSort,
} from '../src/index.js'

const graphOf = (input: Parameters<typeof Graph>[0]) => buildDependencyGraph(Graph(input))
const named = { name: 'string' }

describe('the order in which records can be created', () => {
  it('has the types of a union first whose lists lead back', () => {
    const lists = { deals: ['->Deal'] as [string] }
    const graph = graphOf({ Deal: { owner: '->Person|Company' }, Person: lists, Company: lists })
    expect(topologicalSort(graph, 'Deal')).toEqual(['Person', 'Company', 'Deal'])
    expect(getParallelGroups(graph, 'Deal')).toEqual([['Person', 'Company'], ['Deal']])
    expect(hasCycles(graph)).toBe(false)
  })

  it('refuses a union whose types all need the record', () => {
    const back = { deal: '->Deal' }
    const graph = graphOf({ Deal: { owner: '->Person|Company' }, Person: back, Company: back })
    const cycles = [
      ['Deal', 'Person', 'Deal'],
      ['Deal', 'Company', 'Deal'],
    ]
    expect(detectCycles(graph)).toEqual(cycles)
    expect(hasCycles(graph)).toBe(true)
    for (const type of ['Deal', 'Person', 'Company']) {
      expect(() => topologicalSort(graph, type)).toThrow(CircularDependencyError)
      expect(getParallelGroups(graph, type)).toEqual([])
    }
    expect(() => topologicalSort(graph, 'Deal')).toThrow('Deal -> Person -> Deal')
  })

  it('takes the way through a union that is possible', () => {
    const graph = graphOf({
      A: { b: '->B|C' },
      B: { a: '->A|D' },
      C: { a: '->A' },
      D: named,
    })
    expect(hasCycles(graph)).toBe(false)
    expect(topologicalSort(graph, 'A')).toEqual(['D', 'B', 'A'])
    expect(topologicalSort(graph, 'C')).toEqual(['D', 'B', 'A', 'C'])
  })

  it.each<[string, Record<string, string | [string]>, string[]]>([
    ['single types', { x: '->X', b: '->B' }, ['X']],
    ['a union', { x: '->X|B', b: '->B' }, ['X']],
    ['a list', { x: ['->X'], b: '->B' }, ['X']],
  ])('has the groups before a cycle, with %s', (_, fields, group) => {
    const graph = graphOf({ A: fields, B: { a: '->A' }, X: named })
    expect(getParallelGroups(graph, 'A')).toEqual([group])
  })

  it('leaves out a type that can not be created', () => {
    const graph = graphOf({
      Deal: { owner: '->Person|X', notes: ['->X'] },
      Person: named,
      X: { y: '->Y|Z' },
      Y: { x: '->X' },
      Z: { x: '->X' },
    })
    expect(topologicalSort(graph, 'Deal')).toEqual(['Person', 'Deal'])
    expect(() => topologicalSort(graph, 'X')).toThrow(CircularDependencyError)
  })
})

describe('the order for small random schemas', () => {
  const types = ['A', 'B', 'C', 'D']
  let seed = 11
  const random = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor((seed / 2147483648) * max)
  }
  const pick = () => types[random(types.length)]!

  type Field = { to: string[]; kind: 'required' | 'list' | 'optional' }
  type Fields = Record<string, Field[]>

  const randomFields = (): Fields =>
    Object.fromEntries(
      types.map((type) => [
        type,
        Array.from({ length: random(4) }, () => ({
          to: [...new Set(random(2) ? [pick()] : [pick(), pick(), pick()])],
          kind: (['required', 'required', 'required', 'list', 'optional'] as const)[random(5)]!,
        })),
      ])
    )
  const toGraph = (fields: Fields, reversed: boolean) => {
    const order = <T>(items: T[]) => (reversed ? [...items].reverse() : items)
    const entries = order(Object.entries(fields)).map(([type, list]) => [
      type,
      Object.fromEntries(
        order(list.map((field, i) => [`f${i}`, field] as const)).map(([name, { to, kind }]) => {
          const text = `->${order(to).join('|')}${kind === 'optional' ? '?' : ''}`
          return [name, kind === 'list' ? [text] : text]
        })
      ),
    ])
    return graphOf(Object.fromEntries(entries))
  }

  /** Whether a caller can create a record of each type, one after the other */
  const works = (fields: Fields, order: string[]) =>
    order.every((type, i) =>
      fields[type]!.every(
        ({ to, kind }) => kind !== 'required' || to.some((t) => order.slice(0, i).includes(t))
      )
    )
  const orders = (rest: string[], start: string[] = []): string[][] => [
    start,
    ...rest.flatMap((type) =>
      orders(
        rest.filter((other) => other !== type),
        [...start, type]
      )
    ),
  ]
  const allOrders = orders(types).filter((order) => order.length > 0)

  it('exists exactly when there is no error, and is one that works', () => {
    for (let i = 0; i < 4000; i++) {
      const fields = randomFields()
      const possible = allOrders.filter((order) => works(fields, order))
      const creatable = new Set(possible.flat())
      const [graph, other] = [toGraph(fields, false), toGraph(fields, true)]
      const text = JSON.stringify(fields)
      expect(hasCycles(graph), text).toBe(creatable.size < types.length)
      for (const cycle of detectCycles(graph)) {
        expect(
          cycle.every((type) => !creatable.has(type)),
          text
        ).toBe(true)
      }
      for (const root of types) {
        if (!creatable.has(root)) {
          expect(() => topologicalSort(graph, root), text).toThrow(CircularDependencyError)
          expect(() => topologicalSort(other, root), text).toThrow(CircularDependencyError)
          expect(works(fields, getParallelGroups(graph, root).flat()), text).toBe(true)
          continue
        }
        const sorted = topologicalSort(graph, root)
        expect(works(fields, sorted), text).toBe(true)
        expect(sorted.at(-1), text).toBe(root)
        expect(new Set(sorted).size, text).toBe(sorted.length)
        expect([...topologicalSort(other, root)].sort(), text).toEqual([...sorted].sort())
        expect(topologicalSort(graph, root, true), text).toEqual(sorted)
        expect(works(fields, getParallelGroups(graph, root).flat()), text).toBe(true)
        expect(getParallelGroups(graph, root).flat().sort(), text).toEqual([...sorted].sort())
        // Each type of a list or union that can come before the record does
        for (const { to, kind } of fields[root]!) {
          if (kind === 'optional') continue
          for (const type of to) {
            const before = possible.some((o) => o.includes(type) && !o.includes(root))
            expect(sorted.slice(0, -1).includes(type), text).toBe(before)
          }
        }
      }
    }
  })
})
