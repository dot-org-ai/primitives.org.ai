import { describe, expect, it } from 'vitest'
import { evaluateOperations } from '../src/operations.js'
import {
  deriveApplicability,
  type ApplicabilityFacts,
  type ApplicabilityInventory,
} from '../src/franchise/applicability.js'

const inventory = {
  base: {
    id: 'support',
    version: '3',
    parts: { intake: { kind: 'process', checks: ['recorded'] } },
  },
  rules: {
    delegated: {
      fact: 'outsourced',
      equals: true,
      parts: {
        provider: {
          kind: 'service',
          checks: ['authorized', 'receipt'],
          requires: ['intake'],
        },
      },
    },
    internal: {
      fact: 'outsourced',
      equals: false,
      parts: { desk: { kind: 'team', checks: ['staffed'] } },
    },
  },
} as const satisfies ApplicabilityInventory

const scope = {
  tenant: 'tenant',
  startup: 'first',
  company: 'shared',
  environment: 'live',
  release: '1',
} as const

const review: ApplicabilityFacts<'outsourced'> = {
  scope,
  version: '3',
  from: 10,
  until: 20,
  evidence: 'review:first:1',
  values: { outsourced: true },
}

describe('deriveApplicability', () => {
  it('derives distinct profiles for two startups operated by the same company', () => {
    const second = { ...scope, startup: 'second' }
    const firstProfile = deriveApplicability(inventory, scope, review, 10)
    const secondProfile = deriveApplicability(
      inventory,
      second,
      {
        ...review,
        scope: second,
        evidence: 'review:second:1',
        values: { outsourced: false },
      },
      19
    )
    expect(Object.keys(firstProfile.parts)).toEqual(['intake', 'provider'])
    expect(Object.keys(secondProfile.parts)).toEqual(['intake', 'desk'])
    expect(() => deriveApplicability(inventory, second, review, 12)).toThrow(/startup/)
  })

  it('still needs proof of a delegated result after the provider is approved', () => {
    const model = deriveApplicability(inventory, scope, review, 10)
    const report = evaluateOperations(model, [
      { id: 'recorded', status: 'pass' },
      { id: 'authorized', status: 'pass' },
    ])
    expect(report.status).toBe('inconclusive')
    expect(report.parts['provider']!.missing).toEqual(['receipt'])
  })

  it('rejects review reuse across tenant, company, environment, release or inventory revision', () => {
    for (const difference of [
      { tenant: 'other' },
      { company: 'other' },
      { environment: 'test' as const },
      { release: '2' },
    ]) {
      expect(() => deriveApplicability(inventory, { ...scope, ...difference }, review, 12)).toThrow(
        /scope/
      )
    }
    expect(() => deriveApplicability(inventory, scope, { ...review, version: '2' }, 12)).toThrow(
      /version/
    )
  })

  it('cannot infer exclusions from omissions, unknown values or stale evidence', () => {
    for (const values of [
      {},
      { outsourced: null },
      { outsourced: 'false' },
      { ...review.values, extra: true },
    ]) {
      const submitted = JSON.parse(JSON.stringify({ ...review, values }))
      expect(() => deriveApplicability(inventory, scope, submitted, 12)).toThrow(/fact/)
    }
    for (const at of [9, 20, 21, NaN]) {
      expect(() => deriveApplicability(inventory, scope, review, at)).toThrow(/validity/)
    }
    expect(() => deriveApplicability(inventory, scope, { ...review, evidence: ' ' }, 12)).toThrow(
      /evidence/
    )
  })

  it('checks inactive rules and prevents an optional rule from replacing a baseline part', () => {
    const rule = inventory.rules.internal
    const rules = {
      ...inventory.rules,
      internal: { ...rule, parts: { desk: { ...rule.parts.desk, requires: ['unknown'] } } },
    }
    expect(() => deriveApplicability({ ...inventory, rules }, scope, review, 12)).toThrow(
      /prerequisite/
    )
    const conflicting = { ...rule, parts: { intake: rule.parts.desk } }
    expect(() =>
      deriveApplicability(
        {
          ...inventory,
          rules: { ...inventory.rules, conflicting },
        },
        scope,
        review,
        12
      )
    ).toThrow(/Duplicate obligation/)
  })
})
