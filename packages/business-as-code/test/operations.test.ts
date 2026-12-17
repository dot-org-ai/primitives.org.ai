import { describe, expect, it } from 'vitest'
import { defineOperations, evaluateOperations } from '../src/operations.js'
import type { OperatingModel, OperatingPart, OperationCheckResult } from '../src/operations.js'

// Deliberately declare dependents first. A capability and its reviewer share a service.
const model = {
  id: 'support',
  version: '1.0',
  parts: {
    plan: { kind: 'offer', checks: ['price'], requires: ['resolve', 'review'] },
    resolve: { kind: 'capability', checks: ['answer'], requires: ['inbox'] },
    review: { kind: 'role', checks: ['signed'], requires: ['inbox'] },
    inbox: { kind: 'service', checks: ['mail.read', 'mail-send', 'audit'] },
  },
} as const satisfies OperatingModel

const passing: OperationCheckResult[] = Object.values(model.parts).flatMap(({ checks }) =>
  checks.map((id) => ({ id, status: 'pass' as const }))
)

describe('operating model', () => {
  it('preserves a deeply frozen, portable snapshot without freezing the input', () => {
    const input = JSON.parse(JSON.stringify(model))
    const snapshot = defineOperations(input)
    input.parts.plan.requires.pop()
    input.parts.resolve.checks.push('extra')
    input.parts.review.kind = 'team'
    expect(snapshot).toEqual(model)
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(model)
    const plan = snapshot.parts['plan']!
    for (const value of [snapshot, snapshot.parts, plan, plan.checks, plan.requires]) {
      expect(Object.isFrozen(value)).toBe(true)
    }
  })

  it('accepts all operational kinds and ordinary IDs that match inherited property names', () => {
    const kinds = [
      'system',
      'process',
      'workflow',
      'team',
      'role',
      'function',
      'service',
      'api',
      'capability',
    ] as const
    const parts: Record<string, OperatingPart> = {}
    for (const kind of kinds) parts[kind] = { kind, checks: ['test.' + kind] }
    parts['constructor'] = { kind: 'offer', checks: ['toString'], requires: ['capability'] }
    const report = evaluateOperations(defineOperations({ ...model, parts }), [])
    expect(report.parts['constructor']?.missing).toEqual(['toString'])
    expect(report.status).toBe('inconclusive')
  })

  const api = { kind: 'api', checks: ['read'] }
  it.each([
    [null, /record/],
    [{ ...model, id: ' ' }, /id/],
    [{ ...model, version: 2 }, /version/],
    [{ ...model, version: '' }, /version/],
    [{ ...model, parts: [] }, /record/],
    [{ ...model, parts: {} }, /at least one/],
    [{ ...model, parts: { 'bad id': api } }, /Invalid ID/],
    [{ ...model, parts: { a: null } }, /record/],
    [{ ...model, parts: { a: { ...api, kind: 'unknown' } } }, /kind/],
    [{ ...model, parts: { a: { ...api, requres: ['b'] } } }, /requres/],
    [{ ...model, parts: { a: { kind: 'api' } } }, /checks/],
    [{ ...model, parts: { a: { ...api, checks: [] } } }, /checks/],
    [{ ...model, parts: { a: { ...api, checks: ['bad/id'] } } }, /Invalid ID/],
    [{ ...model, parts: { a: { ...api, checks: ['read', 'read'] } } }, /Duplicate/],
    [{ ...model, parts: { a: api, b: api } }, /Duplicate/],
    [{ ...model, parts: { a: { ...api, requires: 'b' } } }, /requires/],
    [{ ...model, parts: { a: { ...api, requires: ['b', 'b'] } } }, /Duplicate/],
    [{ ...model, parts: { a: { ...api, requires: ['constructor'] } } }, /Unknown prerequisite/],
    [{ ...model, parts: { a: { ...api, requires: ['a'] } } }, /cycle/],
    [{ ...model, parts: { ...model.parts, inbox: { ...api, requires: ['plan'] } } }, /cycle/],
  ] as const)('rejects invalid operating data #%# before using it', (input, error) => {
    const malformed = input as unknown as OperatingModel
    expect(() => defineOperations(malformed)).toThrow(error)
    expect(() => evaluateOperations(malformed, [])).toThrow(error)
  })

  it.each([{ requires: [] }, { requires: ['review'] }, { requires: ['inbox', 'review'] }])(
    'requires a direct capability for offer #%#',
    ({ requires }) => {
      const parts = {
        ...model.parts,
        review: { ...model.parts.review, requires: ['resolve'] },
        plan: { ...model.parts.plan, requires },
      }
      expect(() => defineOperations({ ...model, parts })).toThrow(/direct capability/)
    }
  )
})

describe('operating evidence', () => {
  it('passes the complete model in any result order after a JSON round trip', () => {
    const restored = JSON.parse(JSON.stringify(defineOperations(model)))
    const report = evaluateOperations(restored, passing)
    expect(report.status).toBe('pass')
    expect(report).toEqual(evaluateOperations(restored, [...passing].reverse()))
    expect(report.parts['plan']).toEqual({
      own: 'pass',
      status: 'pass',
      failed: [],
      missing: [],
      inconclusive: [],
      blockedBy: [],
    })
  })

  it('reports each missing or inconclusive check and follows dependencies through the diamond', () => {
    const report = evaluateOperations(model, [
      ...passing.slice(0, 3),
      { id: 'audit', status: 'inconclusive' },
    ])
    expect(report.status).toBe('inconclusive')
    expect(report.parts['inbox']).toMatchObject({
      missing: ['mail.read', 'mail-send'],
      inconclusive: ['audit'],
      blockedBy: [],
    })
    expect(report.parts['resolve']?.blockedBy).toEqual(['inbox'])
    expect(report.parts['plan']).toMatchObject({
      own: 'pass',
      status: 'inconclusive',
      blockedBy: ['resolve', 'review'],
    })
  })

  it('propagates failure past missing evidence', () => {
    const report = evaluateOperations(model, [
      { id: 'price', status: 'pass' },
      { id: 'signed', status: 'pass' },
      { id: 'mail-send', status: 'fail' },
    ])
    expect(report.status).toBe('fail')
    expect(report.parts['inbox']).toMatchObject({
      own: 'fail',
      failed: ['mail-send'],
      missing: ['mail.read', 'audit'],
    })
    expect(report.parts['resolve']).toMatchObject({ own: 'inconclusive', status: 'fail' })
    expect(report.parts['plan']).toMatchObject({ own: 'pass', status: 'fail' })
  })

  it('keeps an independent capability available when the reviewer fails', () => {
    const report = evaluateOperations(
      model,
      passing.map(({ id }) => ({
        id,
        status: id === 'signed' ? 'fail' : 'pass',
      }))
    )
    expect(report.status).toBe('fail')
    expect(report.parts['plan']?.blockedBy).toEqual(['review'])
    expect(report.parts['resolve']?.status).toBe('pass')
  })

  it.each([
    [null, /array/],
    [[null], /record/],
    [[{ id: 'plan', status: 'pass' }], /Unknown check/],
    [[{ id: 'price', status: 'ok' }], /Invalid status/],
    [[...passing, { id: 'price', status: 'fail' }], /Duplicate result/],
  ] as const)('rejects malformed or ambiguous evidence #%#', (results, error) => {
    expect(() => evaluateOperations(model, results as unknown as OperationCheckResult[])).toThrow(
      error
    )
  })
})
