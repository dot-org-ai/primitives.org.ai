import { describe, expect, it } from 'vitest'
import {
  buildDependencyGraph,
  CircularDependencyError,
  detectCycles,
  Graph,
  topologicalSort,
  type DependencyGraph,
} from '../src/index.js'

const graphOf = (input: Parameters<typeof Graph>[0]) => buildDependencyGraph(Graph(input))
const named = { name: 'string' }
const ignoreOptional = true

describe('several fields between two types, with ignoreOptional', () => {
  const required = { optional: '->Person?', required: '->Person' }
  const union = { optional: '->Person?', required: '->Company|Person' }
  const reversed = (fields: Record<string, string>) =>
    Object.fromEntries(Object.entries(fields).reverse())

  it.each([
    ['a required field after an optional one', required],
    ['a required field before an optional one', reversed(required)],
    ['a required list after an optional field', { ...required, required: '->Person[]' }],
    ['a required field after an optional union', { a: '->Company|Person?', b: '->Person' }],
    ['a required union after an optional field', union],
    ['a required union before an optional field', reversed(union)],
  ])('sorts the type first for %s', (_, fields) => {
    const graph = graphOf({ Deal: fields, Person: named, Company: named })
    const sorted = topologicalSort(graph, 'Deal', ignoreOptional)
    expect(sorted).toContain('Person')
    expect(sorted).toEqual(topologicalSort(graph, 'Deal'))
  })

  it.each([
    ['after', required],
    ['before', reversed(required)],
  ])('finds the cycle of a required field %s an optional one', (_, fields) => {
    const graph = graphOf({ Deal: fields, Person: { deal: '->Deal' } })
    expect(detectCycles(graph, { ignoreOptional })).toEqual([['Deal', 'Person', 'Deal']])
    expect(() => topologicalSort(graph, 'Deal', ignoreOptional)).toThrow(CircularDependencyError)
  })

  it.each([
    ['only optional fields', { a: '->Person?', b: '->Person?' }],
    ['an optional field and a fuzzy one', { a: '->Person?', b: '~>Person' }],
    ['an optional field and a backward one', { a: '->Person?', b: '<-Person' }],
    ['a required union after an optional field', union],
    ['a required union before an optional field', reversed(union)],
  ])('has no cycle for %s', (_, fields) => {
    const graph = graphOf({ Deal: fields, Person: { deal: '->Deal' }, Company: named })
    expect(detectCycles(graph, { ignoreOptional })).toEqual([])
    expect(topologicalSort(graph, 'Deal', ignoreOptional)).not.toContain('Person')
  })

  it('has each type of a union after an optional field to its first type', () => {
    const graph = graphOf({ A: { b: '->B?', f: '->B|C' }, B: named, C: named })
    expect(topologicalSort(graph, 'A', ignoreOptional)).toEqual(['B', 'C', 'A'])
  })

  it('still ignores a dependency of a graph made by hand that only optional fields have', () => {
    const node = { dependsOn: [], dependedOnBy: [], softDependsOn: [] }
    const edge = { from: 'A', to: 'B', isArray: false, operator: '->' as const }
    const graph: DependencyGraph = {
      nodes: { A: { ...node, name: 'A', dependsOn: ['B'] }, B: { ...node, name: 'B' } },
      edges: [
        { ...edge, fieldName: 'x?' },
        { ...edge, fieldName: 'y?' },
      ],
    }
    expect(topologicalSort(graph, 'A', ignoreOptional)).toEqual(['A'])
    expect(topologicalSort(graph, 'A')).toEqual(['B', 'A'])
  })
})
