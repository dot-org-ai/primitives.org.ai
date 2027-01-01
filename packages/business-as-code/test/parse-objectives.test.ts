import { describe, it, expect } from 'vitest'
import { parseObjectives } from '../src/objectives/index.js'

const text = `Period: 2027-Q1

Objective care: Resolve tickets
  Owner: team Customer Support
  Depends on: hosting, review
  Key result resolved: Durable resolutions at least 80% over 100 observations

Objective hosting: Keep the inbox available
  Owner: service Edge
  Key result uptime: Availability at least 99.9%
  Key result latency: p95 latency in ms at most 250

Objective review: Review escalations
  Owner: human Jo
  Contributes to: care
  Key result time: Hours to review at most 4
`

describe('parseObjectives', () => {
  it('reads owners, both link types, units and minimum sample sizes', () => {
    const { objectives, period } = parseObjectives(text.replaceAll('\n', '\r\n'))
    expect(period).toBe('2027-Q1')
    expect(objectives[0]).toEqual({
      id: 'care',
      objective: 'Resolve tickets',
      level: 'team',
      owner: 'Customer Support',
      dependsOn: ['hosting', 'review'],
      keyResults: [
        {
          id: 'resolved',
          metric: 'Durable resolutions',
          unit: 'percent',
          atLeast: 0.8,
          minObservations: 100,
        },
      ],
    })
    expect(objectives[1]?.keyResults[0]?.atLeast).toBe(0.999)
    expect(objectives[1]?.keyResults[1]).toEqual({
      id: 'latency',
      metric: 'p95 latency in ms',
      atMost: 250,
    })
    expect(objectives[2]).toMatchObject({
      level: 'role',
      actor: 'human',
      owner: 'Jo',
      contributesTo: ['care'],
    })
    expect(parseObjectives(text.replace('human Jo', 'agent Sam')).objectives[2]?.actor).toBe(
      'agent'
    )
  })

  it.each([
    ['Period:', 'Window:', /line 1/],
    ['team Customer Support', 'group Support', /line 4/],
    ['Owner: human Jo', '# Owner: human Jo', /missing Owner/],
    ['Owner: human Jo', 'Owner: human Jo\nOwner: agent Jo', /duplicate Owner/],
    ['Depends on:', 'Depend on:', /line 5/],
    ['hosting, review', 'hosting, missing', /Unknown objective/],
    ['over 100', 'over 0', /minObservations/],
    ['80%', '80% at most 90%', /line 6/],
    ['at least 80%', 'at least eighty percent', /line 6/],
    ['at most 4', 'at most 4 or so', /unrecognized/],
    ['Hours to review at most', '   at most', /line 16: unrecognized/],
  ])('rejects changing %s to %s', (before, after, error) => {
    expect(() => parseObjectives(text.replace(before, after))).toThrow(error)
  })
})
