import { verify } from './src/verify.mjs'

const states = ['equal', 'unequal', 'absent']
export default [
  {
    id: 'verdict',
    given: 'every combination of two matching, mismatching or missing observations',
    when: 'the verifier replays both claims with a forged successful verdict',
    then: 'any mismatch fails, otherwise missing evidence is inconclusive, and replay is unsigned',
    domains: { a: states, b: states },
    model({ a, b }) {
      const severity = Math.max(...[a, b].map((x) => ({ equal: 0, absent: 1, unequal: 2 }[x])))
      return [['pass', 'inconclusive', 'fail'][severity], severity === 0, false]
    },
    observe(input) {
      const claims = Object.keys(input).map((id) => ({ id, expected: null }))
      const observations = Object.entries(input)
        .filter(([, state]) => state !== 'absent')
        .map(([id, state]) => ({ id, actual: state === 'equal' ? null : false }))
      const result = verify({ claims, observations, status: 'pass', attested: true })
      return [result.status, result.passed, result.attested]
    },
  },
]
