import { createRegistry, toMCP } from './src/registry.ts'

const catalog = [
  { id: 'approve', audience: 'human', tags: ['release'] },
  { id: 'summarize', audience: 'agent', tags: ['draft'] },
  { id: 'preview', audience: 'both', tags: ['draft', 'release'] },
  { id: 'inspect', tags: ['release'] },
]

export default [
  {
    id: 'tool-discovery',
    given: 'a registry with human, agent and shared tools',
    when: 'a worker discovers tools by audience and topic',
    then: 'only matching tools appear in the MCP list and shared tools serve either audience',
    domains: { audience: ['agent', 'human'], topic: ['draft', 'release', 'unknown'] },
    model: ({ audience, topic }) => {
      const visible = {
        human: { release: ['approve', 'preview', 'inspect'], draft: ['preview'] },
        agent: { release: ['preview', 'inspect'], draft: ['summarize', 'preview'] },
      }
      return visible[audience][topic] ?? []
    },
    observe: async ({ audience, topic }) => {
      const registry = createRegistry()
      for (const tool of catalog) {
        registry.register({
          ...tool,
          name: `${tool.id} tool`,
          description: 'Review a document',
          category: 'productivity',
          parameters: [],
          handler: (document) => document,
        })
      }
      return registry.query({ audience, tags: [topic] }).map((tool) => toMCP(tool).name)
    },
  },
]
