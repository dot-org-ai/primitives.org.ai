import { edgeFor } from './src/lifecycle.ts'

const stages = ['idea', 'named', 'sited', 'sellable', 'running']
const approvals = ['growth', 'product', 'money', 'delivery']

export default [
  {
    id: 'startup-lifecycle',
    given: 'a startup at any stage including dissolution',
    when: 'a founder proposes a lifecycle change',
    then: 'each legal change names its destination and authority and only pivots carry lineage',
    domains: {
      from: [...stages, 'dissolved'],
      change: ['advance', 'revert', 'pivot', 'rename', 'dissolve'],
    },
    model: ({ from, change }) => {
      const position = stages.indexOf(from)
      if (position < 0) return null
      if (change === 'dissolve') return ['dissolved', 'legal', false]
      if (change === 'rename') return [from, 'schema', false]
      if (change === 'pivot') return position === 0 ? null : ['idea', 'growth', true]
      const target = position + (change === 'advance' ? 1 : -1)
      if (!stages[target]) return null
      return [stages[target], approvals[Math.min(position, target)], false]
    },
    observe: async ({ from, change }) => {
      const edge = edgeFor(change, from)
      return edge ? [edge.to, edge.domain, edge.carriesLineage] : null
    },
  },
]
