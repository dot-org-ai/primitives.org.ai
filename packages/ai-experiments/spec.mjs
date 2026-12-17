import { decide } from './src/decide.ts'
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
]
