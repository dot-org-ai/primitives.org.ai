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
} from '../src/index.js'

const graphOf = (input: Parameters<typeof Graph>[0]) => buildDependencyGraph(Graph(input))
const named = { name: 'string' }

describe('the dependency graph of a list', () => {
  it.each<[string, string | [string]]>([
    ["['->Tag']", ['->Tag']],
    ['->Tag[]', '->Tag[]'],
    ["['Tag']", ['Tag']],
  ])('has a soft edge for %s, whose type comes first', (_, tags) => {
    const graph = graphOf({ Post: { tags }, Tag: named })
    expect(graph.nodes['Post']).toMatchObject({ dependsOn: [], softDependsOn: ['Tag'] })
    expect(graph.nodes['Tag']!.dependedOnBy).toEqual([])
    expect(graph.edges).toEqual([
      { from: 'Post', to: 'Tag', isArray: true, operator: '->', fieldName: 'tags' },
    ])
    expect(topologicalSort(graph, 'Post')).toEqual(['Tag', 'Post'])
    expect(getParallelGroups(graph, 'Post')).toEqual([['Tag'], ['Post']])
    expect([...getAllDependencies(graph, 'Post')]).toEqual(['Tag'])
  })

  it.each([false, true])('makes no cycle alone, with ignoreOptional: %s', (ignoreOptional) => {
    for (const [root, input] of [
      ['User', { User: { reports: ['->User'] } }],
      ['User', { User: { manager: 'User?', reports: ['User'] } }],
      ['A', { A: { b: ['->B'] }, B: { a: ['->A'] } }],
      ['A', { A: { b: ['->B|C'] }, B: { a: '->A' }, C: named }],
    ] as const) {
      const graph = graphOf(input as unknown as Parameters<typeof Graph>[0])
      expect(detectCycles(graph, { ignoreOptional })).toEqual([])
      expect(hasCycles(graph)).toBe(false)
      expect(topologicalSort(graph, root, ignoreOptional).at(-1)).toBe(root)
    }
  })

  it.each([false, true])('of a back reference makes no cycle: %s', (ignoreOptional) => {
    for (const fields of [
      { owner: '->Person.deals' },
      { backup: '->Person?', owner: '->Person.deals' },
    ]) {
      const graph = graphOf({ Deal: fields, Person: named })
      expect(detectCycles(graph, { ignoreOptional })).toEqual([])
      expect(topologicalSort(graph, 'Deal', ignoreOptional)).toEqual(['Person', 'Deal'])
      expect(topologicalSort(graph, 'Person', ignoreOptional)).toEqual(['Person'])
      expect(getParallelGroups(graph, 'Deal')).toEqual([['Person'], ['Deal']])
    }
  })

  it.each([
    ['after', { people: '->Person[]', owner: '->Person' }],
    ['before', { owner: '->Person', people: '->Person[]' }],
  ])('leaves the cycle of a required field %s it', (_, fields) => {
    const graph = graphOf({ Deal: fields, Person: { deal: '->Deal' } })
    for (const ignoreOptional of [false, true]) {
      expect(detectCycles(graph, { ignoreOptional })).toEqual([['Deal', 'Person', 'Deal']])
      expect(() => topologicalSort(graph, 'Deal', ignoreOptional)).toThrow(CircularDependencyError)
    }
  })

  it.each<[string, string | [string], string[]]>([
    ['one type', '->Person.deals', ['Person']],
    ['one type without an arrow', 'Person.deals', ['Person']],
    ['a union', '->Person|Company.deals', ['Person', 'Company']],
    ['a list', ['->Person.deals'], ['Person']],
    ['a list of a union', ['->Person|Company.deals'], ['Person', 'Company']],
  ])('comes after the types of a back reference: %s', (_, owner, types) => {
    const graph = graphOf({ Deal: { owner }, Person: named, Company: named })
    expect(topologicalSort(graph, 'Deal')).toEqual([...types, 'Deal'])
    expect(getParallelGroups(graph, 'Deal')).toEqual([types, ['Deal']])
    for (const type of types) {
      expect(topologicalSort(graph, type)).toEqual([type])
      expect(graph.nodes[type]).toMatchObject({ dependsOn: [], softDependsOn: [] })
      expect(graph.edges).toContainEqual({
        from: type,
        to: 'Deal',
        isArray: true,
        operator: '->',
        fieldName: 'deals',
        isBackReference: true,
      })
    }
  })

  it('has no order for an optional or fuzzy back reference', () => {
    for (const owner of ['->Person.deals?', '~>Person.deals']) {
      const graph = graphOf({ Deal: { owner }, Person: named })
      expect(topologicalSort(graph, 'Deal')).toEqual(['Deal'])
      expect(topologicalSort(graph, 'Person')).toEqual(['Person'])
    }
  })

  it('still has the type of a backward reference first', () => {
    const graph = graphOf({ Post: { comments: ['<-Comment.post'] }, Comment: named })
    expect(topologicalSort(graph, 'Comment')).toEqual(['Post', 'Comment'])
  })
})
