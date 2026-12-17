import { describe, expect, it } from 'vitest'
import { defineFranchise, type FranchiseDefinition } from '../src/franchise/definition.js'
import type { OperatingModel } from '../src/operations.js'

// A host chooses its obligations separately from the submitted implementation.
const profile = {
  id: 'desk',
  version: '1',
  parts: {
    tickets: { kind: 'system', checks: ['retained'] },
    support: { kind: 'team', checks: ['staffed'] },
    writer: { kind: 'role', checks: ['trained'], requires: ['support'] },
    editor: { kind: 'role', checks: ['qualified'], requires: ['support'] },
    answer: { kind: 'function', checks: ['accurate'], requires: ['writer', 'tickets'] },
    review: { kind: 'service', checks: ['reviewed'], requires: ['editor'] },
    send: { kind: 'api', checks: ['delivered'], requires: ['tickets'] },
    reply: { kind: 'workflow', checks: ['timely'], requires: ['answer', 'review', 'send'] },
    triage: { kind: 'process', checks: ['prioritized'], requires: ['reply'] },
    advice: { kind: 'capability', checks: ['available'], requires: ['triage'] },
    help: { kind: 'offer', checks: ['terms'], requires: ['advice'] },
  },
} satisfies OperatingModel

function desk() {
  return {
    model: structuredClone(profile),
    roles: [
      { id: 'writer', team: 'support', skills: ['research'], actions: ['answer'] },
      { id: 'editor', team: 'support', skills: ['qa'], actions: ['review', 'send'] },
    ],
    workflows: {
      reply: [
        { id: 'draft', role: 'writer', operation: 'answer', withinMs: 5000, evidence: 'article' },
        {
          id: 'edit',
          role: 'editor',
          operation: 'review',
          withinMs: 3000,
          evidence: 'approval',
          after: ['draft'],
          independentOf: ['draft'],
        },
        { id: 'ship', role: 'editor', operation: 'send', withinMs: 1000, evidence: 'receipt' },
      ],
    },
    offers: {
      help: {
        promise: 'A reviewed answer in ten seconds',
        price: { amount: '250', currency: 'USD' },
        workflow: 'reply',
        deadlineMs: 10000,
      },
    },
    objectives: {
      speed: {
        owner: 'support',
        metric: 'onTime',
        atLeast: 0.95,
        windowMs: 86400000,
        minSamples: 10,
      },
    },
  } satisfies FranchiseDefinition
}

describe('defineFranchise', () => {
  it('survives a JSON round trip and snapshots terms, obligations and role grants', () => {
    const draft = desk()
    const definition = defineFranchise(profile, draft)
    expect(defineFranchise(profile, JSON.parse(JSON.stringify(definition)))).toEqual(draft)
    draft.offers.help.price.amount = '0'
    draft.model.parts.reply.requires.pop()
    draft.roles[0]!.actions.push('review')
    draft.workflows.reply[1]!.independentOf!.pop()
    draft.objectives.speed.minSamples = 1
    expect(definition).toEqual(desk())
    expect(Object.isFrozen(definition.workflows['reply']![1]!.independentOf)).toBe(true)
    expect(Object.isFrozen(definition.offers['help']!.price)).toBe(true)
  })

  it('can adopt extra controls without changing the applicability profile', () => {
    const draft = desk()
    draft.model.parts.tickets.checks.push('encrypted')
    draft.model.parts.reply.requires.push('tickets')
    draft.model.version = '2.0.0'
    draft.offers.help.price.amount = '9007199254740993'
    draft.objectives.speed.owner = 'editor'
    expect(defineFranchise(profile, draft)).toEqual(draft)
  })

  it('keeps independent review between occupants of the same role possible', () => {
    const draft = desk()
    draft.workflows.reply[2]!.independentOf = ['edit']
    expect(defineFranchise(profile, draft)).toEqual(draft)
  })

  it('keeps an explicitly required team when a candidate adds another team', () => {
    const draft = desk()
    Object.assign(draft.model.parts, { sales: { kind: 'team', checks: ['quota'] } })
    draft.model.parts.editor.requires.push('sales')
    draft.roles[1]!.team = 'sales'
    expect(() => defineFranchise(profile, draft)).toThrow(/Invalid team for editor/)
  })

  it('does not let a new grant override a required reviewer role', () => {
    const draft = desk()
    draft.model.parts.review.requires.push('writer')
    draft.roles[0]!.actions.push('review')
    draft.workflows.reply[1]!.role = 'writer'
    expect(() => defineFranchise(profile, draft)).toThrow(/Invalid role for review/)
  })

  it('rejects co-removal of obligations and all their references from an otherwise valid model', () => {
    const draft = desk()
    const applicable = {
      ...profile,
      parts: {
        ...profile.parts,
        retention: { kind: 'process', checks: ['retentionPeriod'] },
        tickets: { ...profile.parts.tickets, requires: ['retention'] },
      },
    } satisfies OperatingModel
    expect(() => defineFranchise(applicable, draft)).toThrow(/retention/)
  })

  it('does not allow a local check or prerequisite to be dropped or moved', () => {
    const draft = desk()
    draft.model.parts.review.checks = ['grammar']
    draft.model.parts.answer.checks.push('reviewed')
    expect(() => defineFranchise(profile, draft)).toThrow(/review.reviewed/)
    draft.model = structuredClone(profile)
    draft.model.parts.answer.requires = ['writer']
    expect(() => defineFranchise(profile, draft)).toThrow(/answer -> tickets/)
  })

  it('rejects unbound roles, workflows and offers even when they are additional', () => {
    for (const name of ['editor', 'reply', 'help'] as const) {
      const draft = desk()
      Object.assign(draft.model.parts, {
        extra: { ...profile.parts[name], checks: ['additional'] },
      })
      expect(() => defineFranchise(profile, draft)).toThrow(/binding extra/)
    }
  })

  it('rejects operations outside the grant, declared workflow or required sequence', () => {
    const draft = desk()
    draft.roles[1]!.actions.pop()
    expect(() => defineFranchise(profile, draft)).toThrow(/cannot execute send/)
    draft.workflows.reply.pop()
    expect(() => defineFranchise(profile, draft)).toThrow(/Missing required operation send/)
    Object.assign(draft.model.parts, { erase: { kind: 'api', checks: ['erased'] } })
    draft.workflows.reply[1]!.operation = 'erase'
    draft.roles[1]!.actions.push('erase')
    expect(() => defineFranchise(profile, draft)).toThrow(/Unlinked operation erase/)
  })

  it.each(['after', 'independentOf'] as const)(
    'requires unique, earlier step ids for %s',
    (key) => {
      for (const refs of [['edit'], ['ship'], ['unknown'], ['draft', 'draft']]) {
        const draft = desk()
        draft.workflows.reply[1]![key] = refs
        expect(() => defineFranchise(profile, draft)).toThrow(/distinct previous steps/)
      }
    }
  )

  it('rejects malformed terms and unmeasurable objectives', () => {
    const draft = desk()
    const offer = draft.offers.help
    for (const price of [
      { amount: '-2', currency: 'USD' },
      { amount: '10.50', currency: 'USD' },
      { amount: '01', currency: 'USD' },
      { amount: '100', currency: 'usd' },
    ]) {
      offer.price = price
      expect(() => defineFranchise(profile, draft)).toThrow(/Invalid price/)
    }
    offer.price = { amount: '0', currency: 'USD' }
    expect(defineFranchise(profile, draft)).toEqual(draft)
    for (const invalid of [
      { owner: 'tickets' },
      { atLeast: NaN },
      { atLeast: 1.1 },
      { windowMs: 0 },
      { minSamples: 0.5 },
    ]) {
      draft.objectives.speed = { ...desk().objectives.speed, ...invalid }
      expect(() => defineFranchise(profile, draft)).toThrow()
    }
  })

  it('does not execute accessors or silently drop nonportable fields', () => {
    const draft = desk()
    let read = false
    Object.defineProperty(draft.offers.help.price, 'amount', {
      enumerable: true,
      get() {
        read = true
        return '0'
      },
    })
    expect(() => defineFranchise(profile, draft)).toThrow(/Invalid field/)
    expect(read).toBe(false)
    const steps = desk().workflows.reply
    Object.defineProperty(steps, 'metadata', { value: 'hidden' })
    expect(() => defineFranchise(profile, { ...desk(), workflows: { reply: steps } })).toThrow()
    Object.assign(draft.model.parts.tickets.checks, { override: 'erase' })
    expect(() => defineFranchise(profile, draft)).toThrow(/tickets.checks/)
  })
})
