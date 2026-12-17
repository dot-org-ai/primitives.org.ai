import { decide } from './src/decide.ts'
import { Experiment } from './src/experiment.ts'
import { configureTracking, getTrackingConfig } from './src/tracking.ts'

export default [
  {
    id: 'challenger-score',
    given: 'a baseline and a challenger with measured scores',
    when: 'the experiment chooses a winner',
    then: 'the challenger wins only on a strict improvement',
    domains: { baseline: [-1, 0, 1], challenger: [-1, 0, 1] },
    model: ({ baseline, challenger }) => ({
      selected: challenger > baseline ? 'challenger' : 'baseline',
      score: Math.max(baseline, challenger),
    }),
    observe: async (scores) => {
      const previous = getTrackingConfig()
      configureTracking({ enabled: false })
      try {
        return await decide({
          options: ['baseline', 'challenger'],
          score: async (name) => scores[name],
        })
      } finally {
        configureTracking(previous)
      }
    },
  },
  {
    id: 'experiment-failure-policy',
    given:
      'three candidate strategies with a fixed quality ranking and possible execution failures',
    when: 'a business compares them sequentially with a policy to stop or continue after failure',
    then: 'only measured successes can win and no new work starts after a required stop',
    domains: {
      failures: [[], ['baseline'], ['premium'], ['economy'], ['baseline', 'premium', 'economy']],
      stopOnError: [false, true],
    },
    model: ({ failures, stopOnError }) => {
      const order = ['baseline', 'premium', 'economy']
      const stop = order.findIndex((id) => failures.includes(id))
      const calls = stopOnError && stop >= 0 ? order.slice(0, stop + 1) : order
      const eligible = calls.filter((id) => !failures.includes(id))
      const best = ['premium', 'economy', 'baseline'].find((id) => eligible.includes(id))
      return {
        calls,
        successes: eligible.length,
        errors: calls.length - eligible.length,
        best: best ?? null,
      }
    },
    observe: async ({ failures, stopOnError }) => {
      const previous = getTrackingConfig()
      configureTracking({ enabled: false })
      try {
        const calls = []
        const scores = { baseline: 10, premium: 30, economy: 20 }
        const summary = await Experiment(
          {
            id: 'select-strategy',
            name: 'Select strategy',
            variants: Object.keys(scores).map((id) => ({ id, name: id, config: id })),
            execute: async (id) => {
              calls.push(id)
              if (failures.includes(id)) throw Error('supplier unavailable')
              return scores[id]
            },
            metric: (score) => score,
          },
          { parallel: false, stopOnError }
        )
        return {
          calls,
          successes: summary.successCount,
          errors: summary.failureCount,
          best: summary.bestVariant?.variantId ?? null,
        }
      } finally {
        configureTracking(previous)
      }
    },
  },
]
