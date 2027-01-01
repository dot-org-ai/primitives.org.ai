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

  it('has a type that could not come before another one, but can before the record', () => {
    const graph = graphOf({ A: { d: '->D' }, B: { d: '->D' }, D: { a: '->A|F' }, F: named })
    expect(topologicalSort(graph, 'B')).toEqual(['F', 'D', 'A', 'B'])
    expect(getParallelGroups(graph, 'B')).toEqual([['F'], ['D'], ['A'], ['B']])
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
    order.every((type, i) => canFollow(fields, type, new Set(order.slice(0, i))))
  const canFollow = (fields: Fields, type: string, created: Set<string>) =>
    fields[type]!.every(({ to, kind }) => kind !== 'required' || to.some((t) => created.has(t)))

  /** Every set of types that a caller can have created. It stands for all orders that lead to it. */
  const createdSets = (fields: Fields): Set<string>[] => {
    const sets = new Map([['', new Set<string>()]])
    for (const created of sets.values()) {
      for (const type of types) {
        if (created.has(type) || !canFollow(fields, type, created)) continue
        const next = new Set([...created, type])
        sets.set([...next].sort().join(), next)
      }
    }
    return [...sets.values()]
  }

  const orderOf = (graph: ReturnType<typeof graphOf>, root: string, ignoreOptional = false) => {
    try {
      return topologicalSort(graph, root, ignoreOptional)
    } catch (error) {
      if (error instanceof CircularDependencyError) return undefined
      throw error
    }
  }

  function* faultsOf(fields: Fields): Generator<string> {
    const possible = createdSets(fields)
    const creatable = new Set(possible.flatMap((created) => [...created]))
    const [graph, other] = [toGraph(fields, false), toGraph(fields, true)]
    const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join()

    if (hasCycles(graph) !== creatable.size < types.length) yield 'hasCycles'
    if (
      detectCycles(graph)
        .flat()
        .some((type) => creatable.has(type))
    )
      yield 'false cycle'
    for (const root of types) {
      const sorted = orderOf(graph, root)
      const reversed = orderOf(other, root)
      const groups = getParallelGroups(graph, root).flat()
      if (!works(fields, groups)) yield `groups of ${root}`
      if (!creatable.has(root)) {
        if (sorted || reversed) yield `no error for ${root}`
        continue
      }
      if (!sorted || !reversed) {
        yield `false error for ${root}`
        continue
      }
      if (!works(fields, sorted)) yield `order of ${root}`
      if (sorted.at(-1) !== root || new Set(sorted).size !== sorted.length) yield `end of ${root}`
      if (!same(sorted, reversed)) yield `other types for ${root} if reversed`
      if (!same(sorted, groups)) yield `other types in the groups of ${root}`
      if (orderOf(graph, root, true)?.join() !== sorted.join()) yield `ignoreOptional for ${root}`
      // Each type of a list or union that can come before the record does
      for (const type of fields[root]!.flatMap(({ to, kind }) => (kind === 'optional' ? [] : to))) {
        const canBeBefore = possible.some((created) => created.has(type) && !created.has(root))
        if (sorted.slice(0, -1).includes(type) !== canBeBefore) yield `${type} before ${root}`
      }
    }
  }

  it('exists exactly when there is no error, and is one that works', () => {
    for (let i = 0; i < 500; i++) {
      const fields = randomFields()
      const faults = [...faultsOf(fields)]
      if (faults.length > 0) expect(faults, JSON.stringify(fields)).toEqual([])
    }
  })
})
