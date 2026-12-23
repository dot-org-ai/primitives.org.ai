import { describe, expect, it } from 'vitest'
import {
  buildDependencyGraph,
  detectCycles,
  topologicalSort,
} from '../../src/schema/dependency-graph.js'
import { parseSchema } from '../../src/schema/parse.js'

const named = { name: 'string' }

describe('the dependencies of a union', () => {
  it('has each type before the record', () => {
    const schema = parseSchema({
      Deal: { owner: '->Person|Company' },
      Person: named,
      Company: { parent: '->Company|Deal' },
    })
    const graph = buildDependencyGraph(schema)
    expect(graph.nodes['Deal']!.softDependsOn).toEqual(['Person', 'Company'])
    expect(detectCycles(graph)).toEqual([])
    expect(topologicalSort(graph, 'Deal')).toEqual(['Person', 'Deal'])
  })
})

describe('parseSchema() with a union that has the type itself', () => {
  it.each(['->Deal|Ghost', '->Ghost|Deal', '->Deal|Person|Ghost', '~>Deal|Ghost'])(
    'refuses an unknown type in %s',
    (owner) => {
      expect(() => parseSchema({ Deal: { owner }, Person: named })).toThrow(
        "Deal.owner references non-existent type 'Ghost'"
      )
    }
  )

  it.each(['->Deal', '->Deal|Person', '->Person|Deal'])('accepts %s', (owner) => {
    expect(() => parseSchema({ Deal: { owner }, Person: named })).not.toThrow()
  })
})
