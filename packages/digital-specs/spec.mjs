import { verify } from './src/verify.mjs'

const states = ['equal', 'unequal', 'absent']
import { compileFeature } from './src/index.mjs'
import { prepareProperties, proposeFeature, replayFeature } from './src/finite.mjs'

const releaseVocabulary = ['1', '2'].map((v) => ({
  id: 'release@' + v,
  steps: [
    { phase: 'when', pattern: 'I publish {id}', op: 'Publish.v' + v },
    { phase: 'then', pattern: 'the release is {id}', op: 'Read.v' + v },
  ],
}))

// A separate small profile checks evidence replay without recursively checking this suite.
const approvalProfile = proposeFeature(
  await prepareProperties([
    {
      name: 'release',
      contracts: [
        {
          id: 'approved',
          domains: { stage: ['test', 'live'] },
          given: 'an independent decision',
          when: 'the request is checked',
          then: 'only the test release is approved',
          model: ({ stage }) => stage === 'test',
          observe() {
            throw Error('replay must not run observers')
          },
        },
      ],
    },
  ])
)

export default [
  {
    id: 'versioned-vocabulary',
    given: 'two releases define the same human instruction with different operations',
    when: 'a feature selects one release, both, an unknown version or no version',
    then: 'exactly one known vocabulary must bind every action and assertion before execution',
    domains: { selection: ['1', '2', 'both', '3', 'none'], verb: ['publish', 'erase'] },
    model: ({ selection, verb }) =>
      ['1', '2'].includes(selection) && verb === 'publish'
        ? ['Publish.v' + selection, 'Read.v' + selection]
        : null,
    observe({ selection, verb }) {
      const versions = selection === 'none' ? [] : selection === 'both' ? ['1', '2'] : [selection]
      const tags = versions.map((v) => '@vocabulary(release:' + v + ')').join(' ')
      const source =
        tags +
        '\nFeature: Publish\n  Scenario: Release\n    When I ' +
        verb +
        ' A\n    Then the release is A'
      try {
        return compileFeature(source, { vocabulary: releaseVocabulary }).cases[0].steps.map(
          (x) => x.op
        )
      } catch (error) {
        if (
          !/unknown vocabulary selector|missing vocabulary selector|ambiguous step|unknown step/.test(
            error.message
          )
        )
          throw error
        return null
      }
    },
  },
  {
    id: 'approval-evidence',
    given: 'a pinned model requires independent test and live claims',
    when: 'a publisher changes the claims or submits missing, incorrect or reordered observations',
    then: 'changed claims are refused, missing evidence stays inconclusive and observation order carries no authority',
    domains: {
      claim: ['intact', 'weaker', 'omitted', 'reordered'],
      evidence: ['exact', 'reordered', 'absent', 'false-positive'],
    },
    model: ({ claim, evidence }) =>
      claim !== 'intact'
        ? 'rejected'
        : { exact: 'pass', reordered: 'pass', absent: 'inconclusive', 'false-positive': 'fail' }[
            evidence
          ],
    observe({ claim, evidence }) {
      const claims = [
        { id: 'release/approved/0', input: { stage: 'test' }, expected: true },
        { id: 'release/approved/1', input: { stage: 'live' }, expected: false },
      ]
      const observations = claims.map(({ id, expected }) => ({ id, actual: expected }))
      if (claim === 'weaker') claims[1].expected = true
      if (claim === 'omitted') claims.pop()
      if (claim === 'reordered') claims.reverse()
      if (evidence === 'reordered') observations.reverse()
      if (evidence === 'absent') observations.pop()
      if (evidence === 'false-positive') observations[1].actual = true
      try {
        return replayFeature(approvalProfile, { claims, observations }).status
      } catch (error) {
        if (!/unapproved model table|Unknown or out-of-order claim/.test(error.message)) throw error
        return 'rejected'
      }
    },
  },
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
