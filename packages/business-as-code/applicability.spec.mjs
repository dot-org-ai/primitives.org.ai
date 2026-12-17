import { deriveApplicability } from './src/franchise/applicability.ts'

const inventory = {
  base: {
    id: 'support',
    version: '2',
    parts: { intake: { kind: 'process', checks: ['recorded'] } },
  },
  rules: {
    delegated: {
      fact: 'outsourced',
      equals: true,
      parts: { provider: { kind: 'service', checks: ['authority', 'receipt'] } },
    },
    internal: {
      fact: 'outsourced',
      equals: false,
      parts: { desk: { kind: 'team', checks: ['staffed'] } },
    },
  },
}

const scope = {
  tenant: 't',
  company: 'shared',
  startup: 'first',
  release: '1',
  environment: 'live',
}

export default [
  {
    id: 'franchise-applicability',
    given:
      'two startups share a company and use a reviewed inventory of internal and delegated duties',
    when: 'the fact, startup, inventory version, evidence and evaluation time vary',
    then: 'only a current review of the same startup selects duties and delegation retains receipt checks',
    domains: {
      outsourced: [true, false, 'unknown'],
      startup: ['first', 'second'],
      version: ['1', '2'],
      evidence: ['', 'decision'],
      at: [9, 10, 19, 20],
    },
    model({ outsourced, startup, version, evidence, at }) {
      if (
        outsourced === 'unknown' ||
        startup !== 'first' ||
        version !== '2' ||
        !evidence ||
        ![10, 19].includes(at)
      )
        return 'blocked'
      return outsourced ? ['recorded', 'authority', 'receipt'] : ['recorded', 'staffed']
    },
    observe({ outsourced, startup, version, evidence, at }) {
      const facts = {
        scope: { ...scope, startup },
        version,
        evidence,
        from: 10,
        until: 20,
        values: { outsourced },
      }
      try {
        const model = deriveApplicability(inventory, scope, facts, at)
        return Object.values(model.parts).flatMap((part) => part.checks)
      } catch (error) {
        if (error.constructor !== Error) throw error
        return 'blocked'
      }
    },
  },
]
