import { describe, expect, it } from 'vitest'
import type { FranchiseDefinition } from 'business-as-code/franchise'
import { scoreOperations, type OrderResult, type Participation } from '../src/franchise/score.js'

const speed = { owner: 'desk', metric: 'onTime', atLeast: 0.5, minSamples: 2, windowMs: 10 }
const definition: FranchiseDefinition = {
  model: { id: 'support', version: '1', parts: {} },
  roles: [],
  workflows: {},
  offers: {},
  objectives: {
    speed,
    strict: { ...speed, atLeast: 0.95 },
    recent: { ...speed, windowMs: 5 },
    satisfaction: { ...speed, metric: 'satisfaction' },
  },
}
const agent = { mode: 'agent', minutes: 1 } as const
const delivered: OrderResult = {
  id: 'one',
  due: 20,
  completed: 20,
  missed: false,
  work: [agent],
}

describe('operating cohorts', () => {
  it('uses due dates, keeps outstanding commitments in the denominator and handles window boundaries', () => {
    const report = scoreOperations(
      definition,
      [
        { ...delivered, id: 'old', due: 10, completed: 10 },
        { ...delivered, id: 'open', due: 15, completed: null },
        delivered,
        { ...delivered, id: 'early', due: 21, work: [{ mode: 'human', minutes: 5 }] },
      ],
      20
    )
    expect(report.total).toMatchObject({
      due: 3,
      onTime: 2,
      missed: 1,
      open: 1,
      humanMinutes: 0,
      autonomy: 'fail',
    })
    expect(report.objectives).toMatchObject({
      speed: { ...speed, cohort: { due: 2, onTime: 1, open: 1 }, value: 0.5, status: 'pass' },
      strict: { value: 0.5, status: 'fail' },
      recent: { cohort: { due: 1, autonomy: 'pass' }, value: 1, status: 'inconclusive' },
      satisfaction: { value: null, status: 'inconclusive' },
    })
    expect(JSON.parse(JSON.stringify(report))).toEqual(report)
  })

  it('keeps empty populations inconclusive even with future deliveries', () => {
    const report = scoreOperations(definition, [delivered], 19)
    expect(report.total).toMatchObject({
      due: 0,
      autonomy: 'inconclusive',
      agentOnly: 'inconclusive',
    })
    expect(report.objectives['speed']).toMatchObject({ value: null, status: 'inconclusive' })
  })

  it('counts late completion, missed intermediate deadlines and pending results separately', () => {
    const report = scoreOperations(
      definition,
      [
        { ...delivered, id: 'late', due: 19 },
        { ...delivered, id: 'intermediate', missed: true },
        { ...delivered, id: 'pending', completed: 21 },
      ],
      20
    )
    expect(report.total).toMatchObject({
      due: 3,
      onTime: 0,
      missed: 3,
      open: 1,
      autonomy: 'fail',
      agentOnly: 'fail',
    })
  })

  it('counts even zero-minute interventions and does not hide unknown work behind a delivery', () => {
    const work: Participation[] = [
      agent,
      { mode: 'human', minutes: 0 },
      { mode: 'human', minutes: 4 },
      { mode: 'unknown', minutes: 2 },
      { mode: 'unknown', minutes: 1 },
    ]
    const report = scoreOperations(definition, [delivered, { ...delivered, id: 'two', work }], 20)
    expect(report.objectives['speed']).toMatchObject({
      value: 1,
      status: 'pass',
      cohort: {
        humanInterventions: 2,
        humanMinutes: 4,
        unknown: 1,
        autonomy: 'fail',
        agentOnly: 'fail',
      },
    })
  })

  it('distinguishes required external acts from operating the business', () => {
    const work: Participation[] = [agent, { mode: 'external', minutes: 10 }]
    const { total } = scoreOperations(definition, [{ ...delivered, work }], 20)
    expect(total).toMatchObject({
      externalActs: 1,
      humanInterventions: 0,
      humanMinutes: 0,
      unknown: 0,
      autonomy: 'pass',
      agentOnly: 'fail',
    })
  })

  it('requires positive evidence of who operated each order', () => {
    const report = scoreOperations(
      definition,
      [
        { ...delivered, id: 'empty', work: [] },
        { ...delivered, id: 'partial', work: [agent, { mode: 'unknown', minutes: 0 }] },
        { ...delivered, id: 'outside', work: [{ mode: 'external', minutes: 1 }] },
      ],
      20
    )
    expect(report.total).toMatchObject({ unknown: 3, autonomy: 'inconclusive' })
    expect(scoreOperations(definition, [delivered], 20).total).toMatchObject({
      autonomy: 'pass',
      agentOnly: 'pass',
    })
  })

  it('refuses duplicate IDs, malformed observations and minute overflow', () => {
    expect(() => scoreOperations(definition, [delivered, delivered], 20)).toThrow(/Duplicate/)
    expect(() => scoreOperations(definition, [], NaN)).toThrow(/time/)
    for (const invalid of [
      { id: ' ' },
      { due: NaN },
      { completed: -1 },
      { work: [{ ...agent, minutes: -1 }] },
      { work: [{ mode: 'human', minutes: Number.MAX_VALUE }] },
      { work: [{ mode: 'operator', minutes: 1 }] },
    ]) {
      const order = { ...delivered, ...invalid } as OrderResult
      expect(() => scoreOperations(definition, [order], 20)).toThrow()
    }
  })
})
