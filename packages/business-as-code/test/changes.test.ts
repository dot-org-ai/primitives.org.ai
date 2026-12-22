import { describe, expect, it } from 'vitest'
import { decideChange, openChange, type Decision, type Versions } from '../src/changes.js'
import { ChangeEntity, DecisionEntity, Entities } from '../src/index.js'
import { Decision as DecisionNoun } from '../src/entities/communication.js'

const change = openChange({
  id: 'change-1',
  name: 'Raise the Pro price',
  base: 41,
  edits: [
    { thing: 'offers/pro', base: 7, after: { price: 120 } },
    { thing: 'offers/team', base: null, after: { price: 300 } },
    { thing: 'offers/old', base: 3, after: null },
  ],
})
const current: Versions = { 'offers/pro': 7, 'offers/team': null, 'offers/old': 3 }
const merge = {
  id: 'decision-1',
  outcome: 'merged',
  rationale: 'Costs rose',
  decisionMaker: 'roles/pricing',
  decidedDate: '2026-12-22T10:00:00Z',
} as const
const refuse = { ...merge, outcome: 'refused', rationale: 'Too soon' } as const

describe('openChange', () => {
  it('records the proposed edits with the Versions they were drafted against', () => {
    expect(change).toMatchObject({ $id: 'change-1', $type: 'Change', status: 'open', base: 41 })
    expect(change.edits.map((e) => e.base)).toEqual([7, null, 3])
  })

  it('takes one edit per Thing, and at least one', () => {
    const edit = { thing: 'offers/pro', base: 7, after: {} }
    expect(() => openChange({ id: 'c', base: 1, edits: [] })).toThrow(/no edits/)
    expect(() => openChange({ id: 'c', base: 1, edits: [edit, edit] })).toThrow(/twice/)
    expect(() => openChange({ id: '', base: 1, edits: [edit] })).toThrow(/id/)
  })

  it('rejects an edit that deletes a Thing that did not exist', () => {
    const edits = [{ thing: 'offers/pro', base: null, after: null }]
    expect(() => openChange({ id: 'c', base: 1, edits })).toThrow(/changes nothing/)
  })
})

describe('decideChange', () => {
  it('merges when every base Version is still current, and says why', () => {
    const result = decideChange(change, merge, current)
    if (result.status !== 'merged') throw Error(result.status)
    expect(result.change).toMatchObject({ status: 'merged', decision: 'decision-1' })
    expect(result.decision).toEqual({
      $id: 'decision-1',
      $type: 'Decision',
      change: 'change-1',
      outcome: 'merged',
      rationale: 'Costs rose',
      decisionMaker: 'roles/pricing',
      decidedDate: '2026-12-22T10:00:00Z',
    })
    expect(change.status).toBe('open')
  })

  it.each([
    ['a Thing moved', { ...current, 'offers/pro': 8 }, ['offers/pro']],
    ['a Thing now exists', { ...current, 'offers/team': 1 }, ['offers/team']],
    ['a Thing is gone', { ...current, 'offers/old': null }, ['offers/old']],
    ['nobody looked a Thing up', { 'offers/pro': 7, 'offers/old': 3 }, ['offers/team']],
  ])('goes back to review without a Decision when %s', (_, versions, conflicts) => {
    const result = decideChange(change, merge, versions)
    expect(result).toEqual({
      status: 'reviewing',
      change: { ...change, status: 'reviewing', conflicts },
    })
  })

  it('merges a rebased Change and forgets the old conflict', () => {
    const moved = { ...current, 'offers/pro': 8 }
    const { change: reviewing } = decideChange(change, merge, moved)
    const edits = reviewing.edits.map((e) => (e.thing === 'offers/pro' ? { ...e, base: 8 } : e))
    const result = decideChange({ ...reviewing, edits }, merge, moved)
    expect(result.status).toBe('merged')
    expect(result.change).not.toHaveProperty('conflicts')
  })

  it('closes a refused Change with a Decision, whatever its Versions', () => {
    const result = decideChange(change, refuse)
    if (result.status !== 'closed') throw Error(result.status)
    expect(result.change).toMatchObject({ status: 'closed', decision: 'decision-1' })
    expect(result.decision).toMatchObject({ outcome: 'refused', rationale: 'Too soon' })
  })

  it('decides a Change once', () => {
    const merged = decideChange(change, merge, current).change
    expect(() => decideChange(merged, refuse)).toThrow(/already merged/)
    const closed = decideChange(change, refuse).change
    expect(() => decideChange(closed, merge, current)).toThrow(/already closed/)
  })

  it('never changes a Decision once made', () => {
    const alternatives = ['Wait a quarter']
    const result = decideChange(change, { ...refuse, alternatives })
    const decision = (result as { decision: Decision }).decision
    alternatives.push('Later')
    expect(decision.alternatives).toEqual(['Wait a quarter'])
    expect(Object.isFrozen(decision) && Object.isFrozen(decision.alternatives)).toBe(true)
  })

  it('needs a reason, a decision maker and a date', () => {
    expect(() => decideChange(change, { ...refuse, rationale: ' ' })).toThrow(/rationale/)
    expect(() => decideChange(change, { ...refuse, decisionMaker: '' })).toThrow(/decisionMaker/)
    expect(() => decideChange(change, { ...refuse, decidedDate: 'soon' })).toThrow(/decidedDate/)
    expect(() => decideChange(change, { ...refuse, stakes: 101 })).toThrow(/stakes/)
  })

  it('merges a revert only with the Decision it supersedes', () => {
    const revert = openChange({
      id: 'change-2',
      base: 42,
      edits: [{ thing: 'offers/pro', base: 8, after: { price: 99 } }],
      reverts: 'change-1',
    })
    const now = { 'offers/pro': 8 }
    const input = { ...merge, id: 'decision-2' }
    expect(() => decideChange(revert, input, now)).toThrow(/supersedes/)
    const result = decideChange(revert, { ...input, supersedes: 'decision-1' }, now)
    expect(result).toMatchObject({ status: 'merged', decision: { supersedes: 'decision-1' } })
  })
})

describe('the Nouns', () => {
  it('are registered once', () => {
    expect(Entities.Change).toBe(ChangeEntity)
    expect(Entities.Decision).toBe(DecisionEntity)
    expect(DecisionEntity).toBe(DecisionNoun)
  })

  it('describe every field a record carries', () => {
    const supersedes = 'decision-0'
    const premise = 'Costs stay high'
    const result = decideChange(
      openChange({ ...change, id: 'c', reverts: 'change-0' }),
      { ...merge, supersedes, premise, stakes: 40, conviction: 'decided', alternatives: ['Wait'] },
      current
    )
    if (result.status !== 'merged') throw Error(result.status)
    const reviewing = decideChange(change, merge, {}).change
    for (const [noun, record] of [
      [DecisionEntity, result.decision],
      [ChangeEntity, { ...reviewing, ...result.change }],
    ] as const) {
      const known = { ...noun.properties, ...noun.relationships }
      const fields = Object.keys(record).filter((key) => !key.startsWith('$'))
      expect(fields.filter((key) => !(key in known))).toEqual([])
    }
  })
})
