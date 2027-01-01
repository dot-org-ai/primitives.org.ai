import { describe, expect, it } from 'vitest'
import { evaluateObjectives, validateObjectives } from '../src/objectives/index.js'
import type { MetricSnapshot, ObjectiveGraph } from '../src/objectives/index.js'

const graph = {
  $type: 'ObjectiveGraph',
  period: '2026-Q4',
  objectives: [
    {
      id: 'revenue',
      level: 'studio',
      owner: 'Studio',
      objective: 'Earn outside revenue',
      keyResults: [{ id: 'earning', metric: 'venturesWithOutsideRevenue', atLeast: 2 }],
    },
    {
      id: 'support',
      level: 'team',
      owner: 'Care',
      objective: 'Resolve real tickets',
      contributesTo: ['revenue'],
      dependsOn: ['provider'],
      keyResults: [
        { id: 'resolved', metric: 'confirmationRate', atLeast: 0.8, minObservations: 10 },
        { id: 'reopened', metric: 'reopenRate', atMost: 0.05 },
      ],
    },
    {
      id: 'provider',
      level: 'service',
      owner: 'Partner',
      objective: 'Meet the support SLA',
      keyResults: [{ id: 'sla', metric: 'lateReplies', atMost: 0 }],
    },
  ],
} as const satisfies ObjectiveGraph

function reading(owner: string, metric: string, value: number, observations = 10): MetricSnapshot {
  return { owner, metric, period: graph.period, value, observations, source: 'ledger://2026/q4' }
}

const support = [reading('Care', 'confirmationRate', 0.8), reading('Care', 'reopenRate', 0.05)]

describe('objective graph', () => {
  it('keeps contribution independent and uses inclusive bounds in document order', () => {
    const snapshots = [...support, reading('Partner', 'lateReplies', 0)]
    const results = evaluateObjectives(graph, snapshots)
    expect(results.map((row) => [row.id, row.status])).toEqual([
      ['earning', 'pending'],
      ['resolved', 'met'],
      ['reopened', 'met'],
      ['sla', 'met'],
    ])
    expect(results[1]?.evidence).toEqual(support[0])
    expect(evaluateObjectives(graph, snapshots.reverse())).toEqual(results)
  })

  it('preserves both a measured miss and a failed external dependency', () => {
    const results = evaluateObjectives(graph, [
      reading('Studio', 'venturesWithOutsideRevenue', 2),
      reading('Care', 'confirmationRate', 0.8),
      reading('Care', 'reopenRate', 0.2),
      reading('Partner', 'lateReplies', 1),
    ])
    expect(results[0]?.status).toBe('met')
    expect(results[1]).toMatchObject({
      measurement: 'met',
      status: 'blocked',
      blockedBy: ['provider'],
    })
    expect(results[2]).toMatchObject({
      measurement: 'missed',
      status: 'missed',
      blockedBy: ['provider'],
    })
    expect(results[3]?.status).toBe('missed')
  })

  it('requires sufficient observations for the exact owner, metric and period', () => {
    const results = evaluateObjectives(graph, [
      reading('Care', 'confirmationRate', 1, 9),
      reading('Partner', 'lateReplies', 0, 0),
      reading('Other', 'reopenRate', 0),
      { ...reading('Care', 'reopenRate', 0), period: '2026-Q3' },
    ])
    expect(results.map((row) => row.status)).toEqual([
      'pending',
      'insufficient',
      'pending',
      'insufficient',
    ])
    expect(results[1]?.blockedBy).toEqual(['provider'])
  })

  it('propagates missing commitments through a chain of owners', () => {
    const [studio, team, service] = graph.objectives
    const plan = {
      ...graph,
      objectives: [{ ...studio, dependsOn: ['support'] }, { ...team, contributesTo: [] }, service],
    }
    const results = evaluateObjectives(plan, [
      ...support,
      reading('Studio', 'venturesWithOutsideRevenue', 3),
    ])
    expect(results[0]).toMatchObject({
      measurement: 'met',
      status: 'blocked',
      blockedBy: ['support'],
    })
  })

  it('accepts portfolios, startups and human and agent roles in a portable record', () => {
    const node = graph.objectives[0]
    const objectives = ['portfolio', 'startup', 'role', 'role'].map((level, i) => ({
      ...node,
      id: 'objective-' + i,
      level,
      owner: 'Owner-' + i,
      ...(level === 'role' && { actor: i === 2 ? 'agent' : 'human' }),
      keyResults: [{ id: 'kr-' + i, metric: 'completed', atLeast: 1 }],
    }))
    const doc: unknown = JSON.parse(JSON.stringify({ ...graph, objectives }))
    validateObjectives(doc)
    expect(evaluateObjectives(doc, []).map((row) => row.status)).toEqual(Array(4).fill('pending'))
  })

  it('allows a team to contribute to a startup that depends on the team', () => {
    const [studio, team] = graph.objectives
    const startup = { ...studio, level: 'startup', dependsOn: ['support'] } as const
    const plan = { ...graph, objectives: [startup, { ...team, dependsOn: [] }] }
    const evidence = [reading('Studio', 'venturesWithOutsideRevenue', 2), ...support]
    expect(evaluateObjectives(plan, evidence)[0]?.status).toBe('met')
    expect(evaluateObjectives(plan, evidence.slice(0, 1))[0]?.status).toBe('blocked')
  })

  it.each(['contributesTo', 'dependsOn'] as const)('rejects a cycle of %s links', (relation) => {
    const [studio, team] = graph.objectives
    const objectives = [
      { ...studio, [relation]: [team.id] },
      { ...team, dependsOn: [], contributesTo: [], [relation]: [studio.id] },
    ]
    expect(() => validateObjectives({ ...graph, objectives })).toThrow(/cycle/)
  })

  it('refuses unknown links, duplicate ids and incomplete targets', () => {
    const [studio, team] = graph.objectives
    for (const objectives of [
      [],
      [team],
      [studio, studio],
      [studio, { ...studio, id: 'other' }],
      [{ ...studio, dependsOn: ['revenue'] }],
      [{ ...studio, contributesTo: ['other'] }],
      [{ ...studio, keyResults: [] }],
      [{ ...studio, owner: '' }],
      ...[
        {},
        { atLeast: 1, atMost: 2 },
        { atLeast: Infinity },
        { atLeast: 1, minObservations: 0 },
      ].map((bound) => [{ ...studio, keyResults: [{ id: 'kr', metric: 'm', ...bound }] }]),
    ])
      expect(() => validateObjectives({ ...graph, objectives })).toThrow()
  })

  it('rejects misspelled restrictions while allowing linked data identifiers', () => {
    const [studio] = graph.objectives
    const node = { ...studio, $id: 'https://example.test/revenue' }
    validateObjectives({ ...graph, objectives: [node] })
    const typo = { ...studio.keyResults[0], minObservation: 100 }
    for (const fields of [{ dependOn: ['service'] }, { keyResults: [typo] }]) {
      expect(() => validateObjectives({ ...graph, objectives: [{ ...node, ...fields }] })).toThrow(
        /Unknown objective field/
      )
    }
  })

  it('rejects unknown restrictions on the graph itself', () => {
    expect(() => validateObjectives({ ...graph, minObservations: 100 })).toThrow(
      /Unknown objective field: minObservations/
    )
    validateObjectives({ ...graph, $id: 'https://example.test/okrs' })
  })

  it('refuses to share evidence between a human and an agent with the same name', () => {
    const roles = (['human', 'agent'] as const).map((actor) => ({
      id: actor,
      level: 'role',
      owner: 'Jo',
      actor,
      objective: 'Review escalations',
      keyResults: [{ id: actor + '-kr', metric: 'reviewed', atLeast: 1 }],
    }))
    expect(() => validateObjectives({ ...graph, objectives: roles })).toThrow(
      'Owner Jo is both human and agent'
    )
    const second = { ...roles[0], id: 'other', keyResults: [{ ...roles[1]!.keyResults[0] }] }
    validateObjectives({ ...graph, objectives: [roles[0], second] })
  })

  it('rejects ambiguous or untraceable snapshots', () => {
    const sample = reading('Partner', 'lateReplies', 0)
    expect(() => evaluateObjectives(graph, [sample, sample])).toThrow(/Duplicate snapshot/)
    for (const bad of [
      { source: ' ' },
      { value: NaN },
      { observations: -1 },
      { observations: 0.2 },
    ])
      expect(() => evaluateObjectives(graph, [{ ...sample, ...bad }])).toThrow()
  })
})
