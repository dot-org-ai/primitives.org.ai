import { scoreOperations } from './src/franchise/score.ts'

const agent = { mode: 'agent', minutes: 1 }
const order = { id: 'one', due: 20, completed: 20, missed: false, work: [agent] }
const target = { owner: 'support', metric: 'onTime', windowMs: 10, atLeast: 1, minSamples: 1 }

export default [
  {
    id: 'autonomy-provenance',
    given:
      'a delivery can involve agents, human operators, required external acts or incomplete records',
    when: 'an order is scored against its commitments and all recorded work',
    then: 'timely autonomous operation and wholly agent execution are separate claims with explicit evidence',
    domains: {
      outcome: ['future', 'onTime', 'late', 'open', 'intermediateMiss'],
      source: ['agent', 'manual', 'zeroMinutes', 'external', 'outsideOnly', 'unknown', 'empty'],
    },
    model({ outcome, source }) {
      const empty = {
        due: 0,
        onTime: 0,
        missed: 0,
        open: 0,
        humanInterventions: 0,
        humanMinutes: 0,
        externalActs: 0,
        unknown: 0,
        autonomy: 'inconclusive',
        agentOnly: 'inconclusive',
      }
      if (outcome === 'future') return empty
      const [autonomy, agentOnly] = {
        agent: ['pass', 'pass'],
        manual: ['fail', 'fail'],
        zeroMinutes: ['fail', 'fail'],
        external: ['pass', 'fail'],
        outsideOnly: ['inconclusive', 'fail'],
        unknown: ['inconclusive', 'inconclusive'],
        empty: ['inconclusive', 'inconclusive'],
      }[source]
      const timely = outcome === 'onTime'
      return {
        due: 1,
        onTime: Number(timely),
        missed: Number(!timely),
        open: Number(outcome === 'open'),
        humanInterventions: { manual: 2, zeroMinutes: 1 }[source] ?? 0,
        humanMinutes: source === 'manual' ? 5 : 0,
        externalActs: Number(['external', 'outsideOnly'].includes(source)),
        unknown: Number(['unknown', 'outsideOnly', 'empty'].includes(source)),
        autonomy: timely ? autonomy : 'fail',
        agentOnly: timely ? agentOnly : 'fail',
      }
    },
    observe({ outcome, source }) {
      const outside = { mode: 'external', minutes: 10 }
      const unknown = { mode: 'unknown', minutes: 0 }
      const work = {
        agent: [agent],
        manual: [{ mode: 'human', minutes: 3 }, agent, { mode: 'human', minutes: 2 }],
        zeroMinutes: [agent, { mode: 'human', minutes: 0 }],
        external: [agent, outside],
        outsideOnly: [outside],
        unknown: [unknown, agent, unknown],
        empty: [],
      }[source]
      const result = {
        future: { due: 21 },
        onTime: {},
        late: { due: 19 },
        open: { completed: null },
        intermediateMiss: { missed: true },
      }[outcome]
      return scoreOperations({ objectives: { speed: target } }, [{ ...order, ...result, work }], 20)
        .total
    },
  },
  {
    id: 'objective-cohort',
    given: 'a ten millisecond window ends at time twenty with one delivery and one open obligation',
    when: 'due dates move across either boundary, the threshold changes or the metric lacks observations',
    then: 'only orders due inside the window contribute and insufficient samples stay inconclusive',
    domains: {
      delivered: [10, 11, 20, 21],
      open: [10, 11, 20, 21],
      minSamples: [1, 2],
      atLeast: [0.5, 1],
      metric: ['onTime', 'satisfaction'],
    },
    model({ delivered, open, minSamples, atLeast, metric }) {
      const successes = Number([11, 20].includes(delivered))
      const due = successes + Number([11, 20].includes(open))
      const value = metric === 'satisfaction' || !due ? null : successes / due
      if (due < minSamples || value === null) return [due, value, 'inconclusive']
      return [due, value, value === 1 || (value === 0.5 && atLeast === 0.5) ? 'pass' : 'fail']
    },
    observe({ delivered, open, minSamples, atLeast, metric }) {
      const speed = { ...target, minSamples, atLeast, metric }
      const orders = [
        { ...order, due: delivered, completed: 10 },
        { ...order, id: 'two', due: open, completed: null },
      ]
      const result = scoreOperations({ objectives: { speed } }, orders, 20).objectives.speed
      return [result.cohort.due, result.value, result.status]
    },
  },
]
