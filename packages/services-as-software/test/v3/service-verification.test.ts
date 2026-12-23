import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { $ } from 'business-as-code'
import { createMemoryProvider, DB } from 'ai-database'
import {
  AND,
  EvaluatorPass,
  External,
  HumanSign,
  LoadBearingPass,
  OverallFloor,
  SchemaMatch,
  type ProofPredicate,
} from 'business-as-code/finance'
import { Code } from 'digital-tools'
import {
  AiDatabaseMarketplaceRepo,
  AiDatabaseRuntimeUnitRepo,
  EvaluatorPanel,
  InMemoryMarketplaceRepo,
  InMemoryServiceCollection,
  MarketplaceRepoSchema,
  Service,
  ServiceLifecycle,
  __resetMarketplaceReposForTests,
  __resetVerifiersForTests,
  configureMarketplaceRepo,
  configureRuntimeUnitRepo,
  configureServiceCollection,
  getMarketplaceRepo,
  getRuntimeUnitRepo,
  publishService,
  registerVerifier,
  verifiers,
  verifyService,
  type EvaluationContext,
  type PanelVerdict,
} from '../../src/v3/index.js'

const signed = { humanSignatures: [{ signerRole: 'reviewer' }] }
const reviewer = HumanSign({ signerRoles: ['reviewer'] })
const evidence = External({ verifier: 'auditor', spec: {} })

function defineService(predicate: ProofPredicate = HumanSign({ signerRoles: ['reviewer'] })) {
  const schema = { input: z.string(), output: z.string() }
  return Service.define({
    $id: 'svc:receipt',
    name: 'Receipt',
    promise: 'Issue a receipt',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema,
    outputContract: {
      input: { schema: schema.input },
      output: { schema: schema.output },
      sensitivityTier: 'internal',
    },
    binding: {
      cascade: [
        Code({
          name: 'deliver',
          handler: (input) => 'receipt-' + String(input),
          oversight: { mode: 'autonomous' },
        }),
      ],
      toolPermissions: ['receipts.read'],
      clarificationPolicy: { enabled: false },
    },
    evaluators: EvaluatorPanel.define({
      $id: 'panel:receipt',
      personas: [{ name: 'automatic', persona: 'Review', signOff: 'advisory', config: {} }],
      signOffPolicy: 'all-approve',
      iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' },
    }),
    outcomeContract: {
      $id: 'contract:receipt',
      $type: 'OutcomeContract',
      serviceRef: 'svc:receipt',
      buyer: 'buyer',
      seller: 'seller',
      timeoutDays: 1,
      amount: { amount: 1n, currency: 'USD' },
      predicate,
    },
  })
}

beforeEach(() => {
  ServiceLifecycle.__resetForTests()
  __resetMarketplaceReposForTests()
  __resetVerifiersForTests()
})

describe('Service.verify', () => {
  it('cannot certify a service after a fixture getter starts a newer failed attempt', async () => {
    const service = defineService()
    let newer!: ReturnType<typeof service.verify>
    const earlier = service.verify({
      fixtures: [
        {
          input: '42',
          get context() {
            newer = service.verify({ fixtures: [{ input: 'unsigned' }] })
            return signed
          },
        },
      ],
    })

    expect((await earlier).passed).toBe(true)
    expect((await newer).passed).toBe(false)
    expect(ServiceLifecycle.getVerificationReport(service.$id)).toBeUndefined()
    await expectRejectedWithoutWrites(service.publish({ force: true }))
  })

  it('continues verification and publication when the action log is unavailable', async () => {
    const service = defineService()
    const error = new Error('action log unavailable')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    Object.assign(getMarketplaceRepo(), {
      db: {
        get actions(): never {
          throw error
        },
      },
    })
    try {
      const report = await service.verify({
        fixtures: [{ input: '42', context: signed }],
        emitToCascadeEventLog: true,
      })
      expect(report).toMatchObject({ passed: true, emittedEvents: [] })
      expect(warn).toHaveBeenCalledWith(expect.any(String), error)
      warn.mockClear()
      await expect(service.publish()).resolves.toMatchObject({ serviceRef: service.$id })
      expect(warn).toHaveBeenCalledWith(expect.any(String), error)
    } finally {
      warn.mockRestore()
    }
  })

  it('records both action ID formats in event order and forwards tags', async () => {
    const service = defineService()
    const create = vi
      .fn()
      .mockResolvedValueOnce({ $id: 'first' })
      .mockResolvedValueOnce({ id: 'second' })
    Object.assign(getMarketplaceRepo(), { db: { actions: { create } } })
    const report = await service.verify({
      fixtures: [{ input: '42', context: signed }],
      emitToCascadeEventLog: true,
      cascadeEventTags: ['test'],
    })
    expect(report.emittedEvents).toEqual(['first', 'second'])
    expect(create).toHaveBeenCalledWith({
      actor: 'role:verifier',
      action: 'verify-step',
      object: service.$id,
      objectData: { event: 'delivered', payload: { payload: 'receipt-42', notReviewed: true } },
      meta: { tags: ['test'] },
    })
  })

  it('cannot verify the reviewer contract by temporarily accepting seller evidence', async () => {
    const service = defineService()
    const contract = service.outcomeContract!
    const original = contract.predicate
    const context = { humanSignatures: [{ signerRole: 'seller' }] }
    const pending = service.verify({ fixtures: [{ input: '42', context }] })
    contract.predicate = HumanSign({ signerRoles: ['seller'] })
    const report = await pending
    contract.predicate = original

    expect(report.passed).toBe(false)
    expect(report.failures[0]?.detail).toContain('reviewer')
    await expectRejectedWithoutWrites(service.publish({ force: true }))
  })

  it('uses the original cascade, inputs and expectations throughout verification', async () => {
    const service = defineService()
    const fixtures = [
      { input: '42', context: signed, expect: { predicate: SchemaMatch(z.literal('receipt-42')) } },
      { input: '43', context: signed, expect: { predicate: SchemaMatch(z.literal('receipt-43')) } },
    ]
    const pending = service.verify({ fixtures })
    service.binding.cascade[0] = Code({ name: 'replacement', handler: () => 'changed' })
    fixtures[1]!.input = 'changed'
    fixtures[1]!.expect.predicate = SchemaMatch(z.literal('wrong'))

    const report = await pending
    expect(report.passed).toBe(true)
    expect(report.passingFixtures).toHaveLength(2)
    await expectRejectedWithoutWrites(service.publish())
  })

  it('runs a predicate shared by the outcome and fixture exactly once', async () => {
    const verify = vi.fn(async () => ({ passed: true }))
    registerVerifier({ name: 'auditor', verify })
    const service = defineService(evidence)
    const report = await service.verify({
      fixtures: [{ input: '42', expect: { predicate: evidence } }],
    })
    expect(report.passed).toBe(true)
    expect(verify).toHaveBeenCalledTimes(1)
  })

  it('uses the verifiers it is given instead of the process-wide registry', async () => {
    const wide = vi.fn(async () => ({ passed: true }))
    registerVerifier({ name: 'auditor', verify: wide })
    const verify = vi.fn(async () => ({ passed: false, detail: 'not audited' }))
    const scoped = $.extend(verifiers([{ name: 'auditor', verify }]))
    const service = defineService(evidence)

    const report = await service.verify({ verifiers: scoped.verifiers })
    expect(report.passed).toBe(false)
    expect(report.failures[0]?.detail).toContain('not audited')
    expect(wide).not.toHaveBeenCalled()
    await expectRejectedWithoutWrites(service.publish())

    verify.mockResolvedValue({ passed: true, detail: '' })
    expect((await service.verify({ verifiers: scoped.verifiers })).passed).toBe(true)
    expect(wide).not.toHaveBeenCalled()
  })

  it('requires named rubric items and the overall pass rate in addition to the contract', async () => {
    const service = defineService()
    // 0.28 * 25 rounds above 7, but exactly 7 passing items meet the floor.
    const rubricBreakdown = Array.from({ length: 25 }, (_, i) => ({
      id: String(i),
      passed: i < 7,
    }))
    const fixture = (overallPassRate: number, ...loadBearing: string[]) => ({
      input: '42',
      context: { ...signed, rubricBreakdown },
      expect: { floors: { overallPassRate, loadBearing } },
    })
    const report = await service.verify({
      fixtures: [
        fixture(0.28, '0', '6'),
        {
          input: '42',
          context: { ...signed, rubricBreakdown: [{ id: 'tax', score: 1 }, { id: 'fee' }] },
          expect: { floors: { loadBearing: ['tax'] } },
        },
        fixture(0.29, '0'),
        fixture(0.28, '7'),
        fixture(0, 'missing'),
        { ...fixture(0.28), context: { rubricBreakdown } },
      ],
    })
    expect(report.passingFixtures).toEqual([`${report.$id}#fixture-0`, `${report.$id}#fixture-1`])
    expect(report.failures.map((failure) => failure.detail)).toEqual([
      expect.stringContaining('overall-floor'),
      expect.stringContaining('load-bearing-pass'),
      expect.stringContaining('missing'),
      expect.stringContaining('human-sign'),
    ])
    await expectRejectedWithoutWrites(service.publish({ force: true }))
  })

  it('rejects invalid rates and requires valid rubric evidence for positive rates', async () => {
    const service = defineService()
    const fixture = (overallPassRate: number, context: EvaluationContext = signed) => ({
      input: '42',
      context,
      expect: { floors: { overallPassRate } },
    })
    const valid = { ...signed, rubricBreakdown: [{ id: 'tax', score: 1 as const }] }
    const report = await service.verify({
      fixtures: [
        fixture(0),
        fixture(1, valid),
        fixture(0.01),
        fixture(0.01, { ...signed, rubricBreakdown: [] }),
        fixture(0.01, { ...signed, rubricBreakdown: [{ id: 'tax' }, { id: 'fee', passed: true }] }),
        fixture(0.01, {
          ...signed,
          rubricBreakdown: [...valid.rubricBreakdown, ...valid.rubricBreakdown],
        }),
        ...[-1, 1.1, NaN, Infinity].map((rate) => fixture(rate, valid)),
      ],
    })
    expect(report.passingFixtures).toEqual([`${report.$id}#fixture-0`, `${report.$id}#fixture-1`])
    expect(report.failures).toHaveLength(8)
  })

  it('requires exactly the declared number of grades even when enough items pass', async () => {
    const overall = OverallFloor({ minPasses: 2, outOfTotal: 3 })
    const grades = ['tax', 'fee', 'total', 'extra'].map((id) => ({ id, passed: true }))
    const contract = defineService(AND(reviewer, overall))
    const result = await contract.verify({
      fixtures: [{ input: '42', context: { ...signed, rubricBreakdown: grades.slice(0, 2) } }],
    })
    expect(result.passed).toBe(false)

    const explicit = await defineService().verify({
      fixtures: [
        {
          input: '42',
          context: { ...signed, rubricBreakdown: grades },
          expect: { predicate: overall },
        },
      ],
    })
    expect(explicit.passed).toBe(false)
  })

  it('rejects repeated rubric IDs in outcome contracts and explicit fixture predicates', async () => {
    const tax = { id: 'tax', passed: true }
    const overall = OverallFloor({ minPasses: 2, outOfTotal: 2 })
    const service = defineService(AND(reviewer, overall))
    const report = await service.verify({
      fixtures: [{ input: '42', context: { ...signed, rubricBreakdown: [tax, tax] } }],
    })
    expect(report.passed).toBe(false)
    await expectRejectedWithoutWrites(service.publish())

    const named = defineService()
    const result = await named.verify({
      fixtures: [
        {
          input: '42',
          context: { ...signed, rubricBreakdown: [{ id: 'tax', passed: false }, tax] },
          expect: { predicate: LoadBearingPass(['tax']) },
        },
      ],
    })
    expect(result.passed).toBe(false)
    await expectRejectedWithoutWrites(named.publish())
  })

  it('requires every explicit fixture to prove the contract, even with a passing expectation', async () => {
    const service = defineService(AND(reviewer, evidence))
    const complete = { ...signed, externalResults: { auditor: { passed: true } } }
    const report = await service.verify({
      fixtures: [
        { input: 'first', context: complete },
        { input: 'second', context: signed, expect: { predicate: reviewer } },
        { input: 'third', context: { externalResults: complete.externalResults } },
      ],
    })
    expect(report.passed).toBe(false)
    expect(report.passingFixtures).toEqual([`${report.$id}#fixture-0`])
    expect(report.failures).toMatchObject([
      { reason: 'predicate-failed', detail: expect.stringContaining('auditor') },
      { reason: 'predicate-failed', detail: expect.stringContaining('human-sign') },
    ])
    expect(ServiceLifecycle.canPublish(service.$id)).toBe(false)

    const verified = await service.verify({ fixtures: [{ input: 'first', context: complete }] })
    expect(verified.passed).toBe(true)
    await expect(service.publish()).resolves.toMatchObject({
      provenance: { verificationReportRef: verified.$id },
    })
  })

  it('checks additional expectations against the delivered payload and honors an explicit output', async () => {
    const service = defineService()
    const expectReceipt = { predicate: SchemaMatch(z.literal('receipt-42')) }
    const result = await service.verify({
      fixtures: [
        { input: '42', context: signed, expect: expectReceipt },
        { input: '41', context: { ...signed, output: 'receipt-42' }, expect: expectReceipt },
      ],
    })
    expect(result.passed).toBe(true)
    const failed = await service.verify({
      fixtures: [{ input: '41', context: signed, expect: expectReceipt }],
    })
    expect(failed.failures[0]?.detail).toContain('schema-match')
  })

  it.each(['standalone', 'nested'])(
    'requires real panel evidence for a %s evaluator-pass',
    async (kind) => {
      const rule = EvaluatorPass({ panelRef: 'self', minScore: 'all-approved' })
      const service = defineService(kind === 'standalone' ? rule : AND(rule))
      for (const report of [
        await service.verify(),
        await service.verify({ fixtures: [{ input: '42' }] }),
      ]) {
        expect(report.passed).toBe(false)
        expect(report.failures[0]?.detail).toContain('no PanelVerdict')
        expect(report.evaluatorPasses).toEqual([])
      }
    }
  )

  const partial: PanelVerdict = {
    verdict: 'partial',
    approvals: [
      { reviewer: 'a', rationale: 'OK' },
      { reviewer: 'b', rationale: 'OK' },
    ],
    rejections: [{ reviewer: 'c', rationale: 'Incomplete' }],
    rounds: 1,
    costUsd: 0,
  }
  it.each([
    ['all-approved', false],
    ['majority', true],
    [2 / 3, true],
    [0.7, false],
  ] as const)(
    'honors %s with a supplied verdict, standalone and nested',
    async (minScore, passed) => {
      const rule = EvaluatorPass({ panelRef: 'self', minScore })
      for (const predicate of [rule, AND(reviewer, rule)]) {
        const report = await defineService(predicate).verify({
          fixtures: [{ input: '42', context: { ...signed, panelVerdict: partial } }],
        })
        expect(report.passed).toBe(passed)
        expect(report.evaluatorPasses).toEqual(partial.approvals)
      }
    }
  )
})

async function verifiedService() {
  const service = defineService()
  const report = await service.verify({ fixtures: [{ input: '42', context: signed }] })
  expect(report.passed).toBe(true)
  return service
}

async function expectRejectedWithoutWrites(attempt: Promise<unknown>) {
  await expect(attempt).rejects.toMatchObject({ code: 'UNVERIFIED' })
  expect(await getRuntimeUnitRepo().list()).toEqual([])
  expect(await getMarketplaceRepo().list()).toEqual([])
}

describe('Service.collection', () => {
  it.each(['name', 'recent', 'popularity'] as const)(
    'resumes in %s order when listing IDs disagree with names and dates',
    async (orderBy) => {
      const service = await verifiedService()
      const listing = await service.publish()
      const repo = getMarketplaceRepo()
      // All three have the same rendered headline. The two newest tie on name and date.
      await repo.put({ ...listing, name: 'Beta', publishedAt: '2026-01-01T00:00:00Z' })
      const newer = { ...listing, publishedAt: '2026-01-02T00:00:00Z' }
      await repo.put({ ...newer, $id: 'z', name: 'Alpha' })
      await repo.put({ ...newer, $id: 'a', name: 'alpha' })

      const ids = orderBy === 'popularity' ? ['a', listing.$id, 'z'] : ['a', 'z', listing.$id]
      const opts = { orderBy, pageSize: 2 }
      const first = await Service.collection({}, opts)
      expect(first.items.map((row) => row.$id)).toEqual(ids.slice(0, 2))
      expect(first.nextCursor).toEqual({ popularityScore: 0, serviceId: ids[1] })
      const last = await Service.collection({}, { ...opts, after: first.nextCursor! })
      expect(last.items.map((row) => row.$id)).toEqual(ids.slice(2))
      expect(last.nextCursor).toBeUndefined()
    }
  )

  it('follows repository changes unless a collection is configured explicitly', async () => {
    const service = await verifiedService()
    const listing = await service.publish()
    const original = getMarketplaceRepo()
    expect((await Service.collection()).items).toEqual([listing])
    configureMarketplaceRepo(new InMemoryMarketplaceRepo())
    expect((await Service.collection()).items).toEqual([])

    configureServiceCollection(new InMemoryServiceCollection(original))
    configureMarketplaceRepo(new InMemoryMarketplaceRepo())
    expect((await Service.collection()).items).toEqual([listing])
  })
})

describe('Service.publish', () => {
  it('requires a tenant and pins the verified service before reading the tenant reference', async () => {
    const service = await verifiedService()
    for (const options of [{}, { tenantRef: '' }, { tenantRef: '  ' }]) {
      await expect(service.publish({ visibility: 'tenant', ...options })).rejects.toThrow(
        'tenantRef'
      )
      expect(await getRuntimeUnitRepo().list()).toEqual([])
      expect(await getMarketplaceRepo().list()).toEqual([])
      expect(ServiceLifecycle.canPublish(service.$id)).toBe(true)
    }

    let reads = 0
    const listing = await service.publish({
      visibility: 'tenant',
      get tenantRef() {
        service.binding.toolPermissions.push('receipts.write')
        return `tenant:${++reads}`
      },
    })
    expect(await getMarketplaceRepo().get(listing.$id)).toMatchObject({
      visibility: 'tenant',
      tenantRef: 'tenant:1',
    })
    expect(await getRuntimeUnitRepo().get(listing.runtimeUnitRef)).toMatchObject({
      tenantRef: 'tenant:1',
      commitment: { binding: { toolPermissions: ['receipts.read'] } },
    })
  })

  it('reads the publisher before either write', async () => {
    const service = await verifiedService()
    const options = {
      get publishedBy(): string {
        throw new Error('publisher unavailable')
      },
    }
    await expect(service.publish(options)).rejects.toThrow('publisher unavailable')
    expect(await getRuntimeUnitRepo().list()).toEqual([])
    expect(await getMarketplaceRepo().list()).toEqual([])
    expect(ServiceLifecycle.canPublish(service.$id)).toBe(true)
  })

  it('isolates the published visibility from edits by the caller and action logger', async () => {
    const service = await verifiedService()
    const create = vi.fn(async ({ meta }: { meta: { visibility: string[] } }) => {
      meta.visibility.push('observer')
    })
    Object.assign(getMarketplaceRepo(), { db: { actions: { create } } })
    const options = { publishedBy: 'user:publisher', visibility: ['buyer'] }
    const pending = service.publish(options)
    options.publishedBy = 'user:other'
    options.visibility.push('seller')
    const listing = await pending
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ actor: 'user:publisher', object: service.$id })
    )
    expect(listing.visibility).toEqual(['buyer'])
    expect(ServiceLifecycle.getMarketplaceListing(service.$id)).toEqual(listing)
    expect(await getMarketplaceRepo().get(listing.$id)).toEqual(listing)
  })

  it('rejects stale registrations through the public helpers without disturbing the current draft', async () => {
    const previous = defineService()
    const current = defineService()
    current.binding.cascade[0] = Code({ name: 'replacement', handler: () => 'new' })
    const options = { fixtures: [{ input: '42', context: signed }] }
    const stale = { code: 'NOT_FOUND' }
    await expect(previous.verify(options)).rejects.toMatchObject(stale)
    await expect(verifyService(previous, options)).rejects.toMatchObject(stale)
    expect(ServiceLifecycle.canPublish(current.$id)).toBe(false)

    const report = await verifyService({ ...current, description: 'New copy' }, options)
    await expect(verifyService(previous, options)).rejects.toMatchObject(stale)
    await expect(publishService(previous)).rejects.toMatchObject(stale)
    await expect(publishService(previous, { force: true })).rejects.toMatchObject(stale)
    await expect(previous.publish({ force: true })).rejects.toMatchObject(stale)
    expect(ServiceLifecycle.getVerificationReport(current.$id)).toEqual(report)
    expect(await getRuntimeUnitRepo().list()).toEqual([])
    expect(await getMarketplaceRepo().list()).toEqual([])
    await expect(current.publish()).resolves.toMatchObject({
      provenance: { verificationReportRef: report.$id },
    })
  })

  it('publishes a reference per passing fixture, independent of the number of reviewers', async () => {
    const service = defineService()
    const report = await service.verify({
      fixtures: [
        { input: 'first', context: signed },
        { input: 'second', context: signed },
      ],
    })
    const refs = [`${report.$id}#fixture-0`, `${report.$id}#fixture-1`]
    expect(report.evaluatorPasses).toEqual([])
    expect(report.passingFixtures).toEqual(refs)
    report.passingFixtures!.push('fake-from-verify')
    ServiceLifecycle.getVerificationReport(service.$id)!.passingFixtures!.push(
      'fake-from-lifecycle'
    )
    expect(ServiceLifecycle.getVerificationReport(service.$id)?.passingFixtures).toEqual(refs)
    const listing = await service.publish()
    const unit = await getRuntimeUnitRepo().get(listing.runtimeUnitRef)
    expect(unit?.runtimeContract.passingFixtures).toEqual(refs)
    expect(unit?.runtimeContract.passingFixtures).not.toBe(report.passingFixtures)
    await Service.load(service.$id)
    expect(ServiceLifecycle.getVerificationReport(service.$id)?.passingFixtures).toEqual(refs)
  })

  describe.each(['in-memory', 'ai-database'])('%s repositories', (adapter) => {
    beforeEach(() => {
      if (adapter === 'ai-database') {
        const db = DB(MarketplaceRepoSchema, { provider: createMemoryProvider() })
        configureMarketplaceRepo(new AiDatabaseMarketplaceRepo(db))
        configureRuntimeUnitRepo(new AiDatabaseRuntimeUnitRepo(db))
      }
    })

    it.each(['unit', 'listing'] as const)(
      'recovers from another process after a crash following the %s write',
      async (last) => {
        const service = await verifiedService()
        const repo = getMarketplaceRepo()
        const put = repo.put.bind(repo)
        vi.spyOn(repo, 'put').mockImplementationOnce(async (listing) => {
          if (last === 'listing') await put(listing)
          throw new Error('crash')
        })
        await expect(service.publish({ visibility: ['buyer'] })).rejects.toThrow('crash')
        ServiceLifecycle.__resetForTests()

        const listing = await Service.recoverPublication(service.$id)
        expect(listing).toMatchObject({ serviceRef: service.$id, visibility: ['buyer'] })
        expect(await repo.list()).toEqual([listing])
        expect(await getRuntimeUnitRepo().list()).toMatchObject([{ $id: listing.runtimeUnitRef }])
        expect(await Service.recoverPublication(service.$id)).toEqual(listing)
        await expect(Service.load(service.$id)).resolves.toMatchObject({ name: 'Receipt' })
      }
    )

    it.each(['unit', 'listing'] as const)(
      'reuses both IDs on a retry after the %s write was stored but not acknowledged',
      async (unacknowledged) => {
        const service = await verifiedService()
        const repo = unacknowledged === 'unit' ? getRuntimeUnitRepo() : getMarketplaceRepo()
        const put = repo.put.bind(repo) as (record: unknown) => Promise<void>
        vi.spyOn(repo, 'put').mockImplementationOnce(async (record: unknown) => {
          await put(record)
          throw new Error('timeout')
        })
        await expect(service.publish()).rejects.toThrow('timeout')
        const listing = await service.publish({ visibility: 'tenant', tenantRef: 'buyer' })
        expect(await getMarketplaceRepo().list()).toEqual([listing])
        expect(await getRuntimeUnitRepo().list()).toMatchObject([
          { $id: listing.runtimeUnitRef, tenantRef: 'buyer' },
        ])
        await expect(Service.load(service.$id)).resolves.toMatchObject({ name: 'Receipt' })
      }
    )

    it('drops optional fields when replacing a published pair', async () => {
      const service = await verifiedService()
      const listing = await service.publish({ visibility: 'tenant', tenantRef: 'buyer' })
      const listings = getMarketplaceRepo()
      const units = getRuntimeUnitRepo()
      const unit = (await units.get(listing.runtimeUnitRef))!
      await listings.put({ ...listing, description: 'old text', retiredAt: listing.publishedAt })
      const { tenantRef: _owner, description: _text, ...current } = listing
      const { tenantRef: _tenant, ...runtime } = unit
      await listings.put({ ...current, visibility: 'public' })
      await units.put(runtime)
      expect(await listings.list({ tenantRef: 'buyer' })).toEqual([])
      expect(await units.list({ tenantRef: 'buyer' })).toEqual([])
      const stored = await listings.get(listing.$id)
      for (const field of ['description', 'retiredAt', 'tenantRef']) {
        expect(stored).not.toHaveProperty(field)
      }
      expect(await units.get(unit.$id)).not.toHaveProperty('tenantRef')
    })

    it('filters copied tenant allow-lists', async () => {
      const service = await verifiedService()
      const listing = await service.publish({ visibility: ['buyer', 'partner'] })
      const repo = getMarketplaceRepo()
      const filter = { visibility: ['partner', 'buyer'] }
      expect((await repo.list(filter)).map((row) => row.$id)).toEqual([listing.$id])
      expect((await Service.collection(filter)).items.map((row) => row.$id)).toEqual([listing.$id])
      for (const visibility of [['buyer'], ['buyer', 'seller'], ['buyer', 'partner', 'seller']]) {
        expect(await repo.list({ visibility })).toEqual([])
      }
      expect(await repo.list({ visibility: 'public' })).toEqual([])
    })

    it('combines primary audience and search on published fields before paging', async () => {
      const service = await verifiedService()
      const listing = await publishService({ ...service, description: 'Reconcile expenses' })
      const repo = getMarketplaceRepo()
      await repo.put({ ...listing, $id: 'other-audience', audience: 'human' })
      await repo.put({ ...listing, $id: 'other-description', description: 'Archive invoices' })

      const filter = { audience: 'business', query: 'EXPENSE' } as const
      expect((await repo.list(filter)).map((row) => row.$id)).toEqual([listing.$id])
      const page = await Service.collection(filter, { pageSize: 1 })
      expect(page.items.map((row) => row.$id)).toEqual([listing.$id])
      expect(page.totalEstimate).toBe(1)
      expect(page.nextCursor).toBeUndefined()
      expect((await Service.collection({ audience: 'agent' })).items).toEqual([])
    })

    it('finds a listing once under each audience it serves', async () => {
      const service = await verifiedService()
      const listing = await publishService({
        ...service,
        audience: ['human', 'business', 'human'],
      })
      expect(listing).toMatchObject({ audience: 'human', audiences: ['human', 'business'] })
      const repo = getMarketplaceRepo()
      for (const audience of ['human', 'business'] as const) {
        expect((await repo.list({ audience })).map((row) => row.$id)).toEqual([listing.$id])
        const page = await Service.collection({ audience })
        expect(page.items.map((row) => row.$id)).toEqual([listing.$id])
        expect(page.totalEstimate).toBe(1)
      }
      expect(await repo.list({ audience: 'agent' })).toEqual([])
      expect((await Service.collection()).items).toHaveLength(1)
      expect((await Service.load(service.$id)).audience).toEqual(['human', 'business'])
    })

    it('reads single-audience records and clears audiences on replacement', async () => {
      const service = await verifiedService()
      const listing = await service.publish()
      expect(listing).not.toHaveProperty('audiences')
      const repo = getMarketplaceRepo()
      expect(await repo.list({ audience: 'business' })).toEqual([listing])
      expect((await Service.load(service.$id)).audience).toBe('business')

      await repo.put({ ...listing, audiences: ['business', 'agent'] })
      expect(await repo.list({ audience: 'agent' })).toHaveLength(1)
      await repo.put(listing)
      expect(await repo.list({ audience: 'agent' })).toEqual([])
      expect(await repo.get(listing.$id)).toEqual(listing)
    })

    it('searches the published name and promise independently of the rendered hero', async () => {
      const service = await verifiedService()
      const listing = await service.publish()
      await getMarketplaceRepo().put({ ...listing, name: 'Billing', promise: 'Send invoices' })

      for (const query of ['BILL', 'invoice']) {
        const page = await Service.collection({ query })
        expect(page.items.map((row) => row.$id)).toEqual([listing.$id])
      }
      for (const query of [listing.name, listing.serviceRef, listing.archetype]) {
        expect((await Service.collection({ query })).items).toEqual([])
      }
    })

    it('keeps publication evidence and visibility private when callers edit returned listings', async () => {
      const service = await verifiedService()
      const listing = await service.publish({ visibility: ['buyer'] })
      const report = listing.provenance.verificationReportRef
      const lifecycle = () => ServiceLifecycle.getMarketplaceListing(service.$id)!
      const repo = getMarketplaceRepo()
      for (const copy of [
        listing,
        lifecycle(),
        (await repo.get(listing.$id))!,
        ...(await repo.list()),
      ]) {
        copy.provenance.verificationReportRef = 'other'
        if (Array.isArray(copy.visibility)) copy.visibility.push('seller')
      }
      const published = { visibility: ['buyer'], provenance: { verificationReportRef: report } }
      expect(lifecycle()).toMatchObject(published)
      await Service.load(listing.$id)
      expect(lifecycle()).toMatchObject(published)
    })

    it('isolates runtime unit data on both write and read', async () => {
      const service = await verifiedService()
      const { runtimeUnitRef } = await service.publish()
      const repo = getRuntimeUnitRepo()
      const unit = (await repo.get(runtimeUnitRef))!
      const writing = repo.put(unit)
      unit.commitment.binding.toolPermissions.push('changed during write')
      await writing
      for (const copy of [(await repo.get(runtimeUnitRef))!, ...(await repo.list())]) {
        copy.commitment.binding.toolPermissions.push('changed after read')
      }
      const loaded = await Service.load(service.$id)
      expect(loaded.binding.toolPermissions).toEqual(['receipts.read'])
    })
  })

  it('keeps the published contract independent of both the original and reloaded services', async () => {
    const service = await verifiedService()
    const output = service.schema.output
    const [step] = service.binding.cascade
    const listing = await service.publish()
    const loaded = await Service.load(service.$id)
    for (const editable of [service, loaded]) {
      editable.binding.toolPermissions.push('receipts.write')
      editable.binding.cascade[0]!.oversight!.mode = 'supervised'
      editable.outcomeContract!.predicate = HumanSign({ signerRoles: ['seller'] })
      editable.evaluators!.personas[0]!.signOff = 'must-approve'
      editable.schema.output = z.string().min(4)
    }
    const unit = await getRuntimeUnitRepo().get(listing.runtimeUnitRef)
    expect(unit?.commitment.binding.toolPermissions).toEqual(['receipts.read'])
    expect(unit?.commitment.binding.cascade[0]?.oversight?.mode).toBe('autonomous')
    expect(unit?.fulfillment.outcomeContract?.predicate).toEqual(reviewer)
    expect(unit?.fulfillment.evaluators?.personas[0]?.signOff).toBe('advisory')
    expect(unit?.commitment.schema.output).toBe(output)
    if (step?.kind !== 'code') throw new Error('expected code step')
    expect(unit?.commitment.binding.cascade[0]).toMatchObject({ handler: step.handler })
  })

  it('rejects in-place permission edits until the modified service verifies', async () => {
    const service = await verifiedService()
    service.binding.toolPermissions.push('receipts.write')
    await expectRejectedWithoutWrites(service.publish())
    const report = await service.verify({ fixtures: [{ input: '42', context: signed }] })
    await expect(service.publish()).resolves.toMatchObject({
      provenance: { verificationReportRef: report.$id },
    })
  })

  it('detects edits inside predicates, steps, validators and personas', async () => {
    const service = await verifiedService()
    const predicate = service.outcomeContract!.predicate
    if (predicate.kind !== 'human-sign') throw new Error('expected human-sign')
    predicate.signerRoles[0] = 'seller'
    await expectRejectedWithoutWrites(service.publish())
    predicate.signerRoles[0] = 'reviewer'

    const step = service.binding.cascade[0]!
    step.oversight!.mode = 'supervised'
    await expectRejectedWithoutWrites(service.publish())
    step.oversight!.mode = 'autonomous'

    const original = service.schema.output
    service.schema.output = z.string().min(4)
    await expectRejectedWithoutWrites(service.publish())
    service.schema.output = original
    service.outputContract!.output.schema = z.string().min(4)
    await expectRejectedWithoutWrites(service.publish())
    service.outputContract!.output.schema = original

    service.evaluators!.personas[0]!.signOff = 'must-approve'
    await expectRejectedWithoutWrites(service.publish())
  })

  it('publishes cosmetic edits under the original ID even if the copy changes during writes', async () => {
    const service = await verifiedService()
    service.outputContract!.output.examples = ['receipt-42']
    const copy = { ...service, description: 'New copy' }
    const pending = publishService(copy)
    copy.$id = 'svc:other'
    const listing = await pending
    expect(listing).toMatchObject({ serviceRef: service.$id, description: 'New copy' })
    expect(ServiceLifecycle.getState(service.$id)).toBe('published')
    expect(ServiceLifecycle.getMarketplaceListing(service.$id)).toEqual(listing)
  })

  it('allows force for drift only', async () => {
    const service = await verifiedService()
    service.binding.toolPermissions.length = 0
    await expectRejectedWithoutWrites(service.publish())
    await expect(service.publish({ force: true })).resolves.toMatchObject({
      serviceRef: service.$id,
    })
  })

  it('revokes a previous success after failed verification, even with force', async () => {
    const service = await verifiedService()
    const report = await service.verify({ fixtures: [{ input: '42' }] })
    expect(report.passed).toBe(false)
    expect(ServiceLifecycle.canPublish(service.$id)).toBe(false)
    await expectRejectedWithoutWrites(service.publish({ force: true }))
  })

  it('revokes a pending success even if reading the next fixture throws', async () => {
    const service = defineService()
    const pending = service.verify({ fixtures: [{ input: '42', context: signed }] })
    const broken = {
      get input(): string {
        throw new Error('fixture unavailable')
      },
    }
    await expect(service.verify({ fixtures: [broken] })).rejects.toThrow('fixture unavailable')
    expect((await pending).passed).toBe(true)
    await expectRejectedWithoutWrites(service.publish({ force: true }))
  })

  it('rejects a retired service before either write, even with force', async () => {
    const service = await verifiedService()
    await service.retire()
    await expectRejectedWithoutWrites(service.publish({ force: true }))
  })

  it('reserves the lifecycle across both writes', async () => {
    const service = await verifiedService()
    const publishing = service.publish()
    expect(ServiceLifecycle.canPublish(service.$id)).toBe(false)
    const retirement = service.retire()
    const reverification = service.verify({ fixtures: [{ input: 'unsigned' }] })
    expect(() => defineService()).toThrow(/publishing/)
    await expect(retirement).rejects.toMatchObject({ code: 'UNVERIFIED' })
    await expect(reverification).rejects.toMatchObject({ code: 'UNVERIFIED' })
    const listing = await publishing
    expect(ServiceLifecycle.getState(service.$id)).toBe('published')
    expect(await getMarketplaceRepo().list()).toEqual([listing])
    expect(await getRuntimeUnitRepo().list()).toMatchObject([{ $id: listing.runtimeUnitRef }])
    await service.retire()
    expect(ServiceLifecycle.getState(service.$id)).toBe('retired')
  })

  it('releases the reservation on a repository failure so the caller can retry', async () => {
    const service = await verifiedService()
    vi.spyOn(getRuntimeUnitRepo(), 'put').mockRejectedValueOnce(new Error('write failed'))
    await expect(service.publish()).rejects.toThrow('write failed')
    expect(ServiceLifecycle.canPublish(service.$id)).toBe(true)
    await expect(service.publish()).resolves.toMatchObject({ serviceRef: service.$id })
  })

  it('completes a failed publication in the same process and logs it once', async () => {
    const service = await verifiedService()
    const repo = getMarketplaceRepo()
    const create = vi.fn(async () => ({ $id: 'action' }))
    Object.assign(repo, { db: { actions: { create } } })
    vi.spyOn(repo, 'put').mockRejectedValueOnce(new Error('write failed'))
    await expect(service.publish({ publishedBy: 'user:publisher' })).rejects.toThrow('write failed')
    expect(create).not.toHaveBeenCalled()

    const listing = await Service.recoverPublication(service.$id)
    expect(ServiceLifecycle.getState(service.$id)).toBe('published')
    expect(ServiceLifecycle.getMarketplaceListing(service.$id)).toEqual(listing)
    await Service.recoverPublication(service.$id)
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ actor: 'user:publisher', action: 'publish', object: service.$id })
    )
  })

  it('leaves a retired listing retired when recovery is repeated', async () => {
    const service = await verifiedService()
    const listing = await service.publish()
    const retired = { ...listing, retiredAt: listing.publishedAt }
    await getMarketplaceRepo().put(retired)
    expect(await Service.recoverPublication(service.$id)).toEqual(retired)
    expect(await getMarketplaceRepo().get(listing.$id)).toEqual(retired)
  })

  it('does not recover during a publication, or without a stored one', async () => {
    const service = await verifiedService()
    await expect(Service.recoverPublication(service.$id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    const publishing = service.publish()
    await expect(Service.recoverPublication(service.$id)).rejects.toMatchObject({
      code: 'UNVERIFIED',
    })
    await publishing
  })

  it('does not resurrect a failed publication that a later one replaced', async () => {
    const service = await verifiedService()
    const repo = getMarketplaceRepo()
    vi.spyOn(repo, 'put').mockRejectedValueOnce(new Error('write failed'))
    await expect(service.publish()).rejects.toThrow('write failed')
    await service.verify({ fixtures: [{ input: '42', context: signed }] })
    const listing = await service.publish()
    expect(await Service.recoverPublication(service.$id)).toEqual(listing)
    expect(await repo.list()).toEqual([listing])
  })

  it('writes just one pair for simultaneous or repeated publish attempts', async () => {
    const service = await verifiedService()
    const publishing = service.publish()
    await expect(service.publish()).rejects.toMatchObject({ code: 'UNVERIFIED' })
    const listing = await publishing
    await expect(service.publish({ force: true })).rejects.toMatchObject({ code: 'UNVERIFIED' })
    expect(await getMarketplaceRepo().list()).toEqual([listing])
    expect(await getRuntimeUnitRepo().list()).toMatchObject([{ $id: listing.runtimeUnitRef }])
  })
})
