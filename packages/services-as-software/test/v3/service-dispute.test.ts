import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createMemoryProvider, DB } from 'ai-database'
import { HumanSign } from 'business-as-code/finance'
import { Code } from 'digital-tools'
import {
  AiDatabaseDisputeRepo,
  DisputeRepoSchema,
  Service,
  ServiceLifecycle,
  __resetDisputesForTests,
  completeDisputeRemedy,
  configureDisputeAuthority,
  configureDisputeRepo,
  decideDispute,
  escalateDispute,
  getDisputeRepo,
  loadDispute,
  type DisputeAuthority,
  type DisputeDecisionInput,
  type InvocationEvent,
  type OversightPolicy,
} from '../../src/v3/index.js'

const DAY = 24 * 60 * 60 * 1000

function defineService(
  overrides: { refundContract?: undefined; oversight?: OversightPolicy } = {}
) {
  return Service.define({
    $id: 'svc:receipt',
    name: 'Receipt',
    promise: 'Issue a receipt',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.string(), output: z.string() },
    binding: {
      cascade: [Code({ name: 'deliver', handler: (input) => 'receipt-' + String(input) })],
      toolPermissions: [],
      clarificationPolicy: { enabled: false },
    },
    ...('refundContract' in overrides ? {} : { refundContract: 'escalate-to-dispute' as const }),
    ...(overrides.oversight && { oversight: overrides.oversight }),
    outcomeContract: {
      $id: 'contract:receipt',
      $type: 'OutcomeContract',
      serviceRef: 'svc:receipt',
      buyer: 'worker:buyer',
      seller: 'worker:seller',
      timeoutDays: 1,
      amount: { amount: 100n, currency: 'USD' },
      predicate: HumanSign({ signerRoles: ['reviewer'] }),
    },
  })
}

async function delivered(service = defineService()) {
  const handle = service.invoke('42', { worker: 'worker:caller', tenantRef: 'tenant:a' })
  await handle.result
  return handle
}

async function disputed(service = defineService()) {
  const handle = await delivered(service)
  await handle.dispute('wrong total')
  const { reviews } = (await loadDispute(handle.id))!
  return { handle, reviewRef: reviews[0]!.$id }
}

function ruling(
  reviewRef: string,
  overrides: Partial<DisputeDecisionInput> = {}
): DisputeDecisionInput {
  return {
    reviewRef,
    decidedBy: 'worker:arbiter',
    evidence: ['doc:invoice', 'doc:delivery-log'],
    rationale: 'The total matches the invoice.',
    remedy: { kind: 'no-refund' },
    ...overrides,
  }
}

const refund = (amount: bigint, currency: 'USD' | 'EUR' = 'USD') => ({
  remedy: { kind: 'refund' as const, amount: { amount, currency } },
})

const authority = {
  authorizeDecision: vi.fn<DisputeAuthority['authorizeDecision']>(),
  confirmRemedy: vi.fn<DisputeAuthority['confirmRemedy']>(),
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime('2026-01-01T00:00:00Z')
  ServiceLifecycle.__resetForTests()
  __resetDisputesForTests()
  authority.authorizeDecision.mockReset().mockResolvedValue(true)
  authority.confirmRemedy.mockReset().mockResolvedValue(true)
  configureDisputeAuthority(authority)
})

afterEach(() => vi.useRealTimers())

describe('opening a dispute', () => {
  it('waits for a reviewer instead of closing', async () => {
    const { handle } = await disputed()
    expect(handle.state).toBe('ESCALATED_TO_HUMAN_REVIEW')
    const current = await loadDispute(handle.id)
    expect(current).toMatchObject({
      state: 'ESCALATED_TO_HUMAN_REVIEW',
      dispute: {
        invocationRef: handle.id,
        serviceRef: 'svc:receipt',
        tenantRef: 'tenant:a',
        terms: {
          refundContract: 'escalate-to-dispute',
          amount: { amount: 100n, currency: 'USD' },
        },
      },
      reviews: [{ reason: 'wrong total', expiresAt: '2026-01-15T00:00:00.000Z' }],
    })
    expect(current).not.toHaveProperty('decision')
  })

  it('does nothing before delivery', async () => {
    const handle = defineService().invoke('42')
    await handle.dispute('too early')
    await handle.result
    expect(handle.state).toBe('DELIVERED')
    expect(await loadDispute(handle.id)).toBeUndefined()
  })

  it('opens one review for repeated and simultaneous requests', async () => {
    const handle = await delivered()
    await Promise.all([handle.dispute('first'), handle.dispute('second')])
    await handle.dispute('third')
    expect((await loadDispute(handle.id))!.reviews).toMatchObject([{ reason: 'first' }])
  })

  it('stays delivered when the dispute cannot be stored, then accepts a retry', async () => {
    const handle = await delivered()
    const insert = vi.spyOn(getDisputeRepo(), 'insert')
    insert.mockRejectedValueOnce(new Error('unavailable'))
    await expect(handle.dispute('wrong total')).rejects.toThrow('unavailable')
    expect(handle.state).toBe('DELIVERED')
    await handle.dispute('wrong total')
    expect(handle.state).toBe('ESCALATED_TO_HUMAN_REVIEW')
  })

  it('keeps the terms in force at invocation when the seller edits the contract', async () => {
    const service = defineService()
    const handle = await delivered(service)
    service.outcomeContract!.amount!.amount = 1n
    service.outcomeContract!.seller = 'worker:other'
    await handle.dispute('wrong total')
    const { dispute } = (await loadDispute(handle.id))!
    expect(dispute.terms.amount).toEqual({ amount: 100n, currency: 'USD' })
    expect(dispute.parties).toContain('worker:seller')
  })
})

describe('deciding a dispute', () => {
  it('closes on an independent ruling and records who decided on what evidence', async () => {
    const { handle, reviewRef } = await disputed()
    const events: InvocationEvent<string>[] = []
    const iterator = handle.events[Symbol.asyncIterator]()
    const next = iterator.next()
    const result = await decideDispute(handle.id, ruling(reviewRef))
    events.push((await next).value)
    expect(events).toMatchObject([{ kind: 'state-changed', state: 'CLOSED' }])
    expect((await iterator.next()).done).toBe(true)
    expect(handle.state).toBe('CLOSED')
    expect(result.decision).toMatchObject({
      decidedBy: 'worker:arbiter',
      evidence: ['doc:invoice', 'doc:delivery-log'],
      decidedAt: '2026-01-01T00:00:00.000Z',
    })
  })

  it.each(['worker:buyer', 'worker:seller', 'worker:caller', 'svc:receipt', ' worker:seller '])(
    'rejects a ruling by the party %s',
    async (decidedBy) => {
      const { handle, reviewRef } = await disputed()
      await expect(
        decideDispute(handle.id, ruling(reviewRef, { decidedBy }))
      ).rejects.toMatchObject({ code: 'NOT_INDEPENDENT' })
      expect(authority.authorizeDecision).not.toHaveBeenCalled()
      expect(handle.state).toBe('ESCALATED_TO_HUMAN_REVIEW')
    }
  )

  it.each([
    ['no evidence', { evidence: [] }],
    ['blank evidence', { evidence: ['doc:invoice', ' '] }],
    ['repeated evidence', { evidence: ['doc:invoice', ' doc:invoice'] }],
    ['no reviewer', { decidedBy: '' }],
    ['no rationale', { rationale: ' ' }],
    ['malformed evidence', { evidence: 'doc:invoice' as never }],
    ['an unknown remedy', { remedy: { kind: 'apology' } as never }],
  ])('rejects %s, then accepts a complete ruling', async (_name, overrides) => {
    const { handle, reviewRef } = await disputed()
    await expect(decideDispute(handle.id, ruling(reviewRef, overrides))).rejects.toMatchObject({
      code: 'INVALID_EVIDENCE',
    })
    expect((await loadDispute(handle.id))!.state).toBe('ESCALATED_TO_HUMAN_REVIEW')
    expect((await decideDispute(handle.id, ruling(reviewRef))).state).toBe('CLOSED')
  })

  it('requires the host to affirm the reviewer for this service and tenant', async () => {
    const { handle, reviewRef } = await disputed()
    for (const answer of [false, 'true' as never]) {
      authority.authorizeDecision.mockResolvedValueOnce(answer)
      await expect(decideDispute(handle.id, ruling(reviewRef))).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      })
    }
    expect(authority.authorizeDecision).toHaveBeenCalledWith(
      expect.objectContaining({ decidedBy: 'worker:arbiter' }),
      expect.objectContaining({
        dispute: expect.objectContaining({ serviceRef: 'svc:receipt', tenantRef: 'tenant:a' }),
      })
    )
    expect(handle.state).toBe('ESCALATED_TO_HUMAN_REVIEW')
  })

  it('authorizes nobody until the host configures an authority', async () => {
    __resetDisputesForTests()
    const { handle, reviewRef } = await disputed()
    await expect(decideDispute(handle.id, ruling(reviewRef))).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
  })

  it('rejects a ruling addressed to another dispute', async () => {
    const service = defineService()
    const first = await disputed(service)
    const second = await disputed(service)
    await expect(decideDispute(first.handle.id, ruling(second.reviewRef))).rejects.toMatchObject({
      code: 'NOT_UNDER_REVIEW',
    })
    await expect(decideDispute('inv:unknown', ruling(first.reviewRef))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  it('returns the recorded ruling on a retry and rejects a different one', async () => {
    const { handle, reviewRef } = await disputed()
    const first = await decideDispute(handle.id, ruling(reviewRef))
    vi.setSystemTime(Date.now() + 30 * DAY)
    const retry = ruling(reviewRef, { evidence: ['doc:delivery-log', 'doc:invoice'] })
    expect(await decideDispute(handle.id, retry)).toEqual(first)
    expect(authority.authorizeDecision).toHaveBeenCalledTimes(1)
    await expect(decideDispute(handle.id, ruling(reviewRef, refund(100n)))).rejects.toMatchObject({
      code: 'ALREADY_DECIDED',
    })
  })

  it('keeps one of two simultaneous conflicting rulings', async () => {
    const { handle, reviewRef } = await disputed()
    const results = await Promise.allSettled([
      decideDispute(handle.id, ruling(reviewRef)),
      decideDispute(handle.id, ruling(reviewRef, refund(100n))),
    ])
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected'])
    expect(results[1]).toMatchObject({ reason: { code: 'ALREADY_DECIDED' } })
    expect(handle.state).toBe('CLOSED')
  })
})

describe('the agreed remedy', () => {
  it('waits for proof of the refund after the ruling', async () => {
    const { handle, reviewRef } = await disputed()
    const decided = await decideDispute(handle.id, ruling(reviewRef, refund(40n)))
    expect(decided.state).toBe('ESCALATED_TO_HUMAN_REVIEW')
    vi.setSystemTime(Date.now() + 60 * DAY)
    expect((await loadDispute(handle.id))!.state).toBe('ESCALATED_TO_HUMAN_REVIEW')

    authority.confirmRemedy.mockResolvedValueOnce(false)
    await expect(completeDisputeRemedy(handle.id, 'refund:1')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
    const settled = await completeDisputeRemedy(handle.id, 'refund:1')
    expect(settled).toMatchObject({ state: 'REFUNDED', receipt: { receiptRef: 'refund:1' } })
    expect(handle.state).toBe('REFUNDED')
    expect(await completeDisputeRemedy(handle.id, 'refund:1')).toEqual(settled)
    await expect(completeDisputeRemedy(handle.id, 'refund:2')).rejects.toMatchObject({
      code: 'ALREADY_DECIDED',
    })
  })

  it('cannot use one receipt to settle two disputes', async () => {
    const service = defineService()
    const first = await disputed(service)
    const second = await disputed(service)
    for (const { handle, reviewRef } of [first, second]) {
      await decideDispute(handle.id, ruling(reviewRef, refund(100n)))
    }
    await completeDisputeRemedy(first.handle.id, 'refund:1')
    await expect(completeDisputeRemedy(second.handle.id, 'refund:1')).rejects.toMatchObject({
      code: 'DUPLICATE_EVIDENCE',
    })
    expect(second.handle.state).toBe('ESCALATED_TO_HUMAN_REVIEW')
  })

  it.each([
    ['more than the price', refund(101n)],
    ['nothing', refund(0n)],
    ['another currency', refund(10n, 'EUR')],
  ])('rejects a refund of %s', async (_name, overrides) => {
    const { handle, reviewRef } = await disputed()
    await expect(decideDispute(handle.id, ruling(reviewRef, overrides))).rejects.toMatchObject({
      code: 'REMEDY_NOT_AGREED',
    })
  })

  it('offers no refund without a refund contract', async () => {
    const { handle, reviewRef } = await disputed(defineService({ refundContract: undefined }))
    await expect(decideDispute(handle.id, ruling(reviewRef, refund(1n)))).rejects.toMatchObject({
      code: 'REMEDY_NOT_AGREED',
    })
  })

  it('needs a refund ruling before a receipt', async () => {
    const { handle, reviewRef } = await disputed()
    await expect(completeDisputeRemedy(handle.id, 'refund:1')).rejects.toMatchObject({
      code: 'NOT_UNDER_REVIEW',
    })
    await decideDispute(handle.id, ruling(reviewRef))
    await expect(completeDisputeRemedy(handle.id, 'refund:1')).rejects.toMatchObject({
      code: 'NOT_UNDER_REVIEW',
    })
  })
})

describe('review expiry', () => {
  it('returns to disputed at the deadline and accepts a ruling only on a new review', async () => {
    const { handle, reviewRef } = await disputed()
    vi.setSystemTime(Date.now() + 14 * DAY)
    await expect(decideDispute(handle.id, ruling(reviewRef))).rejects.toMatchObject({
      code: 'REVIEW_EXPIRED',
    })
    expect(handle.state).toBe('DISPUTED')

    await handle.dispute('still wrong')
    expect(handle.state).toBe('ESCALATED_TO_HUMAN_REVIEW')
    const { reviews } = (await loadDispute(handle.id))!
    expect(reviews).toMatchObject([{ reason: 'wrong total' }, { reason: 'still wrong' }])
    await expect(decideDispute(handle.id, ruling(reviewRef))).rejects.toMatchObject({
      code: 'NOT_UNDER_REVIEW',
    })
    expect((await decideDispute(handle.id, ruling(reviews[1]!.$id))).state).toBe('CLOSED')
  })

  it('rejects a ruling that expires during authorization', async () => {
    const { handle, reviewRef } = await disputed()
    authority.authorizeDecision.mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + 14 * DAY)
      return true
    })
    await expect(decideDispute(handle.id, ruling(reviewRef))).rejects.toMatchObject({
      code: 'REVIEW_EXPIRED',
    })
    expect(await loadDispute(handle.id)).not.toHaveProperty('decision')
  })

  it('honors a service review window and rejects one beyond the ADR-0008 ceiling', async () => {
    const window = (value: number) =>
      defineService({
        oversight: {
          mode: 'autonomous',
          maxDwell: { ESCALATED_TO_HUMAN_REVIEW: { value, unit: 'days' } },
        },
      })
    const { handle } = await disputed(window(2))
    expect((await loadDispute(handle.id))!.reviews[0]!.expiresAt).toBe('2026-01-03T00:00:00.000Z')
    for (const value of [0, -1, NaN, 31]) expect(() => window(value)).toThrow(/maxDwell/)
  })
})

describe('restart', () => {
  // A fresh provider holds only the rows that survived serialization.
  async function restart(db: ReturnType<typeof open>) {
    const rows = JSON.parse(JSON.stringify(await db['DisputeRecord'].list())) as Array<
      Record<string, string>
    >
    __resetDisputesForTests()
    configureDisputeAuthority(authority)
    const reopened = open()
    for (const { $id, $type: _t, createdAt: _c, updatedAt: _u, ...row } of rows) {
      await reopened['DisputeRecord'].create($id!, row as never)
    }
    return reopened
  }
  function open() {
    const db = DB(DisputeRepoSchema, { provider: createMemoryProvider() })
    configureDisputeRepo(new AiDatabaseDisputeRepo(db))
    return db
  }

  it('keeps a dispute pending, then settles it from stored records alone', async () => {
    let db = open()
    const { handle, reviewRef } = await disputed()
    const before = await loadDispute(handle.id)
    db = await restart(db)
    expect(await loadDispute(handle.id)).toEqual(before)

    await expect(
      decideDispute(handle.id, ruling(reviewRef, { decidedBy: 'worker:seller' }))
    ).rejects.toMatchObject({ code: 'NOT_INDEPENDENT' })
    await decideDispute(handle.id, ruling(reviewRef, refund(100n)))
    db = await restart(db)
    expect(await loadDispute(handle.id)).toMatchObject({
      state: 'ESCALATED_TO_HUMAN_REVIEW',
      decision: refund(100n),
    })
    await completeDisputeRemedy(handle.id, 'https://bank.example/refunds/1')
    await restart(db)
    expect((await loadDispute(handle.id))!.state).toBe('REFUNDED')
  })

  it('opens another review after an expiry in a previous process', async () => {
    const db = open()
    const { handle } = await disputed()
    await restart(db)
    vi.setSystemTime(Date.now() + 15 * DAY)
    expect((await loadDispute(handle.id))!.state).toBe('DISPUTED')
    const [current] = await Promise.all([
      escalateDispute(handle.id, 'no answer'),
      escalateDispute(handle.id, 'no answer'),
    ])
    expect(current.state).toBe('ESCALATED_TO_HUMAN_REVIEW')
    expect((await loadDispute(handle.id))!.reviews).toHaveLength(2)
  })

  it('finishes opening a dispute interrupted before its review was stored', async () => {
    open()
    const handle = await delivered()
    const repo = getDisputeRepo()
    const insert = repo.insert.bind(repo)
    vi.spyOn(repo, 'insert')
      .mockImplementationOnce(insert)
      .mockRejectedValueOnce(new Error('crash'))
    await expect(handle.dispute('wrong total')).rejects.toThrow('crash')
    expect(await loadDispute(handle.id)).toMatchObject({ state: 'DISPUTED', reviews: [] })
    expect((await escalateDispute(handle.id, 'wrong total')).state).toBe(
      'ESCALATED_TO_HUMAN_REVIEW'
    )
  })
})
