import { describe, expect, it } from 'vitest'
import {
  buildDependencyGraph,
  CircularDependencyError,
  detectCycles,
  getAllDependencies,
  getParallelGroups,
  Graph,
  hasCycles,
  topologicalSort,
  validateGraph,
  visualizeGraph,
} from '../src/index.js'

const graphOf = (input: Parameters<typeof Graph>[0]) => buildDependencyGraph(Graph(input))
const named = { name: 'string' }

describe('the dependency graph of a union', () => {
  it('has a soft edge to each type', () => {
    const graph = graphOf({ Deal: { owner: '->Person|Company' }, Person: named, Company: named })
    expect(graph.nodes['Deal']).toEqual({
      name: 'Deal',
      dependsOn: [],
      dependedOnBy: [],
      softDependsOn: ['Person', 'Company'],
    })
    const edge = { from: 'Deal', isArray: false, operator: '->', fieldName: 'owner', isUnion: true }
    expect(graph.edges).toEqual([
      { ...edge, to: 'Person' },
      { ...edge, to: 'Company' },
    ])
    expect(visualizeGraph(graph)).toContain('~> Person, Company (soft deps)')
  })

  it.each(['->Person', '->Person|Person'])('is a hard one for one type: %s', (owner) => {
    const graph = graphOf({ Deal: { owner }, Person: named })
    expect(graph.nodes['Deal']).toMatchObject({ dependsOn: ['Person'], softDependsOn: [] })
    expect(graph.edges).toEqual([
      { from: 'Deal', to: 'Person', isArray: false, operator: '->', fieldName: 'owner' },
    ])
  })

  it('has an edge for each type that is no primitive', () => {
    const graph = graphOf({ Deal: { owner: '->string|Person' }, Person: named })
    expect(graph.edges.map((edge) => edge.to)).toEqual(['Person'])
  })

  it('stays hard for a type that another field needs', () => {
    const graph = graphOf({
      Deal: { owner: '->Person|Company', buyer: '->Company' },
      Person: { deal: '->Deal' },
      Company: named,
    })
    expect(graph.nodes['Deal']!.dependsOn).toEqual(['Company'])
    expect(topologicalSort(graph, 'Deal')).toEqual(['Company', 'Deal'])
  })

  it('sorts each type before the record that can need it', () => {
    const graph = graphOf({
      Deal: { owner: '->Person|Company', product: '->Product' },
      Person: named,
      Company: { city: '->City' },
      City: named,
      Product: named,
    })
    expect(topologicalSort(graph, 'Deal')).toEqual(['Person', 'City', 'Company', 'Product', 'Deal'])
    expect(getParallelGroups(graph, 'Deal')).toEqual([
      ['Person', 'City', 'Product'],
      ['Company'],
      ['Deal'],
    ])
    expect([...getAllDependencies(graph, 'Deal')].sort()).toEqual([
      'City',
      'Company',
      'Person',
      'Product',
    ])
  })

  it.each(['->Person|Company', '->Company|Person'])('makes no cycle: %s', (owner) => {
    const graph = graphOf({ Deal: { owner }, Person: { deal: '->Deal' }, Company: named })
    expect(detectCycles(graph)).toEqual([])
    expect(hasCycles(graph)).toBe(false)
    expect(topologicalSort(graph, 'Deal')).toEqual(['Company', 'Deal'])
    expect(topologicalSort(graph, 'Person')).toEqual(['Company', 'Deal', 'Person'])
    expect(getParallelGroups(graph, 'Person')).toEqual([['Company'], ['Deal'], ['Person']])
    expect([...getAllDependencies(graph, 'Deal')].sort()).toEqual(['Company', 'Deal', 'Person'])
  })

  it('makes no cycle of unions, or with the type itself', () => {
    const graph = graphOf({
      A: { b: '->B|C' },
      B: { a: '->A|C' },
      C: { self: '->C|D' },
      D: named,
    })
    expect(hasCycles(graph)).toBe(false)
    expect(topologicalSort(graph, 'A')).toEqual(['D', 'C', 'B', 'A'])
    expect(topologicalSort(graph, 'B')).toEqual(['D', 'C', 'A', 'B'])
  })

  it('does not lead into a cycle that another type of it does not have', () => {
    const cycle = { X: { y: '->Y' }, Y: { x: '->X' }, Z: { x: '->X' }, Person: named }
    for (const owner of ['->Person|X', '->X|Person', '->Z|Person']) {
      const graph = graphOf({ Deal: { owner }, ...cycle })
      expect(topologicalSort(graph, 'Deal')).toEqual(['Person', 'Deal'])
      expect(getParallelGroups(graph, 'Deal')).toEqual([['Person'], ['Deal']])
      expect(() => topologicalSort(graph, 'X')).toThrow(CircularDependencyError)
    }
  })

  it.each(['->Person|Company?', '~>Person|Company', '<-Person|Company', '<~Person|Company'])(
    'keeps the order of today for %s, which needs no type first',
    (owner) => {
      const graph = graphOf({ Deal: { owner }, Person: named, Company: named })
      expect(graph.edges.map((edge) => edge.to)).toEqual(['Person', 'Company'])
      expect(topologicalSort(graph, 'Deal')).toEqual(['Deal'])
      expect(getAllDependencies(graph, 'Deal').size).toBe(0)
    }
  )

  it.each(['->Person|Company?', '~>Person|Company?'])(
    'does not hide a required field to the same type: %s',
    (owner) => {
      const graph = graphOf({
        Deal: { owner, buyer: '->Company' },
        Person: named,
        Company: { deal: '->Deal' },
      })
      expect(detectCycles(graph, { ignoreOptional: true })).toEqual([['Deal', 'Company', 'Deal']])
      expect(() => topologicalSort(graph, 'Deal', true)).toThrow(CircularDependencyError)
    }
  )

  it('comes first also if a later optional field has the same type', () => {
    const graph = graphOf({
      Deal: { owner: '->Person|Company', buyer: '->Person?' },
      Person: named,
      Company: named,
    })
    expect(topologicalSort(graph, 'Deal', true)).toEqual(['Person', 'Company', 'Deal'])
  })

  it('orders long chains of unions in linear time', () => {
    const chain = (length: number) =>
      buildDependencyGraph(
        Graph(
          Object.fromEntries(
            Array.from({ length }, (_, i) => [`T${i}`, i ? { a: `->T${i - 1}|T0` } : named])
          )
        )
      )
    const graph = chain(1500)
    expect(topologicalSort(graph, 'T1499')).toHaveLength(1500)
    expect(getParallelGroups(graph, 'T1499')).toHaveLength(1500)
  })
})

describe('validateGraph() with a union', () => {
  const errorsOf = (owner: string | [string]) =>
    validateGraph(Graph({ Deal: { owner }, Person: named, Company: named })).errors

  it('accepts one whose types are all there', () => {
    expect(errorsOf('->Person|Company|Deal')).toEqual([])
  })

  it.each<[string | [string], string[]]>([
    ['->Person|Ghost', ['Ghost']],
    ['->Ghost|Person', ['Ghost']],
    ['->Person|Ghost|Phantom?', ['Ghost', 'Phantom']],
    [['~>Company|Ghost'], ['Ghost']],
    ['<-Person|Ghost.deals', ['Ghost']],
    ['->Ghost', ['Ghost']],
  ])('reports each unknown type of %s', (owner, names) => {
    expect(errorsOf(owner)).toEqual(
      names.map((name) => ({
        code: 'UNKNOWN_RELATION_TARGET',
        message: `Relation 'Deal.owner' references non-existent entity '${name}'`,
        entity: 'Deal',
        field: 'owner',
      }))
    )
  })
})
