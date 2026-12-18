/**
 * Tests for `Service.load()` — round-trip define → publish → load.
 *
 * Covers:
 *   - happy path: hydrated ServiceInstance carries the same readable fields
 *     as the original (name, promise, audience, archetype, lineage, schema,
 *     binding, pricing, oversight, etc.)
 *   - INVALID_REF for empty / non-string refs
 *   - NOT_FOUND when no listing matches
 *   - CORRUPT_STATE when the listing exists but the runtime unit is missing
 *   - bound methods on the loaded instance work (retire transitions FSM)
 *   - load registers the hydrated service in the lifecycle as `published`
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createMemoryProvider, DB, ValidationError, wrapDatabaseError } from 'ai-database'

import { Code } from 'digital-tools'
import type { FunctionRef } from 'digital-tools'

import { Pricing } from 'business-as-code/finance'

import {
  AiDatabaseMarketplaceRepo,
  AiDatabaseRuntimeUnitRepo,
  MarketplaceRepoSchema,
  Service,
  ServiceLifecycle,
  ServiceLoadError,
  __resetMarketplaceReposForTests,
  configureMarketplaceRepo,
  configureRuntimeUnitRepo,
  getMarketplaceRepo,
  getRuntimeUnitRepo,
  InMemoryRuntimeUnitRepo,
  verifyService,
  publishService,
} from '../src/v3/index.js'
import type { ServiceInstance, ServiceRef } from '../src/v3/index.js'

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

interface SummarizeIn {
  text: string
}
interface SummarizeOut {
  summary: string
}

/**
 * Build a fully-specced Service that we round-trip through publish + load.
 * Keeps the spec minimal but exercises the optional fields the loader is
 * supposed to hydrate (description, pricing, oversight, lineage).
 */
function defineSummarizeService(prefix = 'summary'): ServiceInstance<SummarizeIn, SummarizeOut> {
  const handler = async (input: SummarizeIn): Promise<SummarizeOut> => ({
    summary: `${prefix} of ${input.text.slice(0, 16)}`,
  })

  const codeStep = Code<SummarizeIn, SummarizeOut>({
    name: 'summarize-step',
    handler,
  })
  const schema = {
    input: z.object({ text: z.string() }),
    output: z.object({ summary: z.string() }),
  }

  return Service.define<SummarizeIn, SummarizeOut>({
    name: 'Summarize',
    promise: 'One-paragraph summary of any text.',
    description: 'Distil a passage to its single most important sentence.',
    audience: 'human',
    archetype: 'transactional-workflow',
    schema,
    outputContract: {
      input: { schema: schema.input },
      output: { schema: schema.output },
      sensitivityTier: 'internal',
    },
    costModel: { perInvocation: 4n },
    reward: { keyResultRef: 'kr:summaries' },
    binding: {
      cascade: [codeStep as unknown as FunctionRef],
      toolPermissions: [],
      clarificationPolicy: { enabled: false },
    },
    pricing: Pricing.perInvocation({
      tiers: [{ id: 'std', amount: 100n }],
    }),
    oversight: { mode: 'autonomous' },
    lineage: {
      cellRef: 'cell:test-cell',
      icpContextProblemRef: 'icp:test-problem',
      foundingHypothesisRef: 'fh:test-hypothesis',
      cascadeRunId: 'run:test-run',
      versionVector: {
        ontology: '1.0.0',
        engine: '1.0.0',
        generation: '1.0.0',
        fh: '1.0.0',
      },
    },
  })
}

/**
 * Drive the full publish pipeline (define already happened; this just runs
 * verify + publish so a listing+runtime-unit pair exists in the configured
 * repos).
 */
async function publishViaPipeline(svc: ServiceInstance<SummarizeIn, SummarizeOut>) {
  const report = await verifyService(svc, {
    fixtures: [{ input: { text: 'hello world' } }],
  })
  expect(report.passed).toBe(true)
  return publishService(svc)
}

// ----------------------------------------------------------------------------
// Reset state between tests
// ----------------------------------------------------------------------------

beforeEach(() => {
  __resetMarketplaceReposForTests()
  ServiceLifecycle.__resetForTests()
})

// ----------------------------------------------------------------------------
// Happy path
// ----------------------------------------------------------------------------

describe('Service.load — round-trip', () => {
  it('hydrates a ServiceInstance whose readable fields match the original', async () => {
    const original = defineSummarizeService()
    await publishViaPipeline(original)

    const loaded = await Service.load<SummarizeIn, SummarizeOut>(original.$id as ServiceRef)

    expect(loaded.$id).toBe(original.$id)
    expect(loaded.$type).toBe('Service')
    expect(loaded.name).toBe(original.name)
    expect(loaded.promise).toBe(original.promise)
    expect(loaded.description).toBe(original.description)
    // Single-audience services denormalize the scalar audience straight back.
    expect(loaded.audience).toBe('human')
    expect(loaded.archetype).toBe(original.archetype)
    expect(loaded.binding).toEqual(original.binding)
    expect(loaded.schema).toEqual(original.schema)
    expect(loaded.pricing).toEqual(original.pricing)
    expect(loaded.oversight).toEqual(original.oversight)
    expect(loaded.lineage).toEqual(original.lineage)
  })

  it('attaches the rendered UI shapes from the listing', async () => {
    const svc = defineSummarizeService()
    await publishViaPipeline(svc)

    const loaded = await Service.load<SummarizeIn, SummarizeOut>(svc.$id as ServiceRef)

    expect(loaded.catalog).toBeDefined()
    expect(loaded.order).toBeDefined()
    expect(loaded.onboarding).toBeDefined()
    expect(loaded.delivery).toBeDefined()
    expect(loaded.portal).toBeDefined()
  })

  it('registers the loaded service in the lifecycle as `published`', async () => {
    const svc = defineSummarizeService()
    await publishViaPipeline(svc)

    // Reset just the lifecycle FSM so the load has to re-register; the repo
    // still carries the listing + runtime unit.
    ServiceLifecycle.__resetForTests()

    const loaded = await Service.load<SummarizeIn, SummarizeOut>(svc.$id as ServiceRef)
    expect(ServiceLifecycle.getState(loaded.$id)).toBe('published')
  })

  it('resolves a listing $id (lst:...) as well as a service $id (svc:...)', async () => {
    const svc = defineSummarizeService()
    await publishViaPipeline(svc)

    const listing = await getMarketplaceRepo().byService(svc.$id)
    expect(listing).toBeDefined()

    const loaded = await Service.load<SummarizeIn, SummarizeOut>(listing!.$id as ServiceRef)
    expect(loaded.$id).toBe(svc.$id)
  })
})

describe('Service.load — repeated publication of the same service', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
  afterEach(() => vi.useRealTimers())

  it('cannot use a loaded report to certify a new registration under the same ID', async () => {
    const listing = await publishViaPipeline(defineSummarizeService())
    await Service.load(listing.$id)
    const prior = ServiceLifecycle.getVerificationReport(listing.serviceRef)!
    const revised = defineSummarizeService('abstract')
    revised.binding.toolPermissions.push('text.write')
    expect(revised.$id).toBe(prior.serviceRef)
    const reuse = () => ServiceLifecycle.markVerified(revised.$id, prior)
    expect(reuse).toThrow(expect.objectContaining({ code: 'UNVERIFIED' }))
    await expect(revised.publish({ force: true })).rejects.toMatchObject({ code: 'UNVERIFIED' })
    expect(await getRuntimeUnitRepo().list()).toHaveLength(1)
    expect(await getMarketplaceRepo().list()).toHaveLength(1)

    const current = await revised.verify({ fixtures: [{ input: { text: 'revised' } }] })
    ServiceLifecycle.markVerified(revised.$id, current)
    expect(reuse).toThrow(expect.objectContaining({ code: 'UNVERIFIED' }))
    expect((await revised.publish()).provenance.verificationReportRef).toBe(current.$id)
  })

  it.each(['in-memory', 'ai-database'])(
    'loads the last publication on a timestamp tie with %s',
    async (adapter) => {
      if (adapter === 'ai-database') {
        const db = DB(MarketplaceRepoSchema, { provider: createMemoryProvider() })
        configureMarketplaceRepo(new AiDatabaseMarketplaceRepo(db))
        configureRuntimeUnitRepo(new AiDatabaseRuntimeUnitRepo(db))
      }
      const original = await publishViaPipeline(defineSummarizeService())
      const revised = defineSummarizeService('abstract')
      revised.binding.toolPermissions.push('text.write')
      const latest = await publishViaPipeline(revised)
      expect(latest.serviceRef).toBe(original.serviceRef)
      expect(latest.publishedAt).toBe(original.publishedAt)
      expect((await getRuntimeUnitRepo().byService(latest.serviceRef))?.$id).toBe(
        latest.runtimeUnitRef
      )

      const old = await Service.load<SummarizeIn, SummarizeOut>(original.$id)
      expect(old.binding.toolPermissions).toEqual([])
      expect(ServiceLifecycle.getVerificationReport(old.$id)?.$id).toBe(
        original.provenance.verificationReportRef
      )
      const current = await Service.load<SummarizeIn, SummarizeOut>(original.serviceRef)
      expect(current.binding.toolPermissions).toEqual(['text.write'])
      await expect(old.invoke({ text: 'x' }).result).resolves.toEqual({ summary: 'summary of x' })
      await expect(current.invoke({ text: 'x' }).result).resolves.toEqual({
        summary: 'abstract of x',
      })
      await expect(old.retire()).rejects.toMatchObject({ code: 'NOT_FOUND' })
      expect(ServiceLifecycle.getState(current.$id)).toBe('published')
    }
  )

  it('ignores a newer runtime unit whose listing write failed', async () => {
    const original = await publishViaPipeline(defineSummarizeService())
    const revised = defineSummarizeService()
    revised.binding.toolPermissions.push('text.write')
    vi.spyOn(getMarketplaceRepo(), 'put').mockRejectedValueOnce(new Error('listing write failed'))
    await expect(publishViaPipeline(revised)).rejects.toThrow('listing write failed')

    expect(await getRuntimeUnitRepo().list()).toHaveLength(2)
    const loaded = await Service.load(original.serviceRef)
    expect(loaded.binding.toolPermissions).toEqual([])
    expect(ServiceLifecycle.getVerificationReport(loaded.$id)?.$id).toBe(
      original.provenance.verificationReportRef
    )
  })
})

describe('ai-database marketplace keys', () => {
  it('queries only the requested service and returns isolated publication records', async () => {
    const provider = createMemoryProvider()
    const db = DB(MarketplaceRepoSchema, { provider })
    const listings = new AiDatabaseMarketplaceRepo(db)
    const units = new AiDatabaseRuntimeUnitRepo(db)
    configureMarketplaceRepo(listings)
    configureRuntimeUnitRepo(units)
    const published = await publishViaPipeline(defineSummarizeService())
    const { serviceRef, runtimeUnitRef } = published
    const list = vi.spyOn(provider, 'list')

    const listing = await listings.byService(serviceRef)
    const unit = await units.byService(serviceRef)
    expect(list.mock.calls).toEqual([
      ['MarketplaceListing', { where: { serviceRef } }],
      ['RuntimeUnit', { where: { serviceRef } }],
    ])
    expect(listing).toEqual(published)
    expect(unit).toEqual(await units.get(runtimeUnitRef))
    listing!.provenance.verificationReportRef = 'changed'
    unit!.commitment.binding.toolPermissions.push('changed')
    expect(await listings.get(published.$id)).toEqual(published)
    expect((await units.get(runtimeUnitRef))?.commitment.binding.toolPermissions).toEqual([])
  })

  it('indexes both publication references without exposing storage columns on the unit', async () => {
    const provider = createMemoryProvider()
    const db = DB(MarketplaceRepoSchema, { provider })
    const units = new AiDatabaseRuntimeUnitRepo(db)
    configureMarketplaceRepo(new AiDatabaseMarketplaceRepo(db))
    configureRuntimeUnitRepo(units)
    const listing = await publishViaPipeline(defineSummarizeService())
    const refs = {
      listingRef: listing.$id,
      syntheticInvocationRef: listing.provenance.verificationReportRef,
    }
    expect(await provider.list('RuntimeUnit', { where: refs })).toEqual([
      expect.objectContaining(refs),
    ])
    const unit = await units.get(listing.runtimeUnitRef)
    expect(unit).not.toHaveProperty('listingRef')
    expect(unit).not.toHaveProperty('syntheticInvocationRef')
    expect(unit?.marketplace.listingRef).toBe(refs.listingRef)
    expect(unit?.runtimeContract.syntheticInvocationRef).toBe(refs.syntheticInvocationRef)
  })

  it('preserves literal IDs on providers that already support them', async () => {
    const listing = await publishViaPipeline(defineSummarizeService())
    const provider = createMemoryProvider()
    const repo = new AiDatabaseMarketplaceRepo(DB(MarketplaceRepoSchema, { provider }))
    const get = vi.spyOn(provider, 'get').mockResolvedValueOnce({ ...listing })
    expect(await repo.get(listing.$id)).toEqual(listing)
    expect(get.mock.calls).toEqual([['MarketplaceListing', listing.$id]])
  })

  it('keeps colliding plain, legacy and encoded keys distinct on read and update', async () => {
    const listing = await publishViaPipeline(defineSummarizeService())
    const provider = createMemoryProvider()
    const repo = new AiDatabaseMarketplaceRepo(DB(MarketplaceRepoSchema, { provider }))
    const legacy = 'marketplace_id_lst_clegacy'
    await provider.create('MarketplaceListing', legacy, { ...listing, name: 'original' })
    for (const id of ['lst:legacy', 'lst:new', 'marketplace_id_lst_cnew']) {
      await repo.put({ ...listing, $id: id, name: 'first' })
      await repo.put({ ...listing, $id: id, name: id })
    }
    const ids = [legacy, 'lst:legacy', 'lst:new', 'marketplace_id_lst_cnew']
    expect((await repo.list()).map((row) => row.$id)).toEqual(ids)
    for (const id of ids) {
      expect(await repo.get(id)).toMatchObject({ $id: id, name: id === legacy ? 'original' : id })
    }
  })

  it('handles wrapped ID validation errors and propagates unrelated database errors', async () => {
    const listing = await publishViaPipeline(defineSummarizeService())
    const provider = createMemoryProvider()
    const repo = new AiDatabaseMarketplaceRepo(DB(MarketplaceRepoSchema, { provider }))
    const invalid = new ValidationError('Invalid id', 'Input', 'id', listing.$id)
    const get = vi.spyOn(provider, 'get')
    get.mockRejectedValueOnce(wrapDatabaseError(invalid, 'get', 'MarketplaceListing', listing.$id))
    await repo.put(listing)
    expect(await repo.get(listing.$id)).toEqual(listing)
    get.mockRejectedValueOnce(new Error('provider offline'))
    await expect(repo.get(listing.$id)).rejects.toThrow('provider offline')
  })
})

// ----------------------------------------------------------------------------
// Bound methods
// ----------------------------------------------------------------------------

describe('Service.load — bound methods', () => {
  it('retire() transitions the loaded service to `retired`', async () => {
    const svc = defineSummarizeService()
    await publishViaPipeline(svc)
    ServiceLifecycle.__resetForTests()

    const loaded = await Service.load<SummarizeIn, SummarizeOut>(svc.$id as ServiceRef)
    await loaded.retire('end-of-life')

    expect(ServiceLifecycle.getState(loaded.$id)).toBe('retired')
  })
})

// ----------------------------------------------------------------------------
// Errors
// ----------------------------------------------------------------------------

describe('Service.load — errors', () => {
  it.each([
    { serviceRef: 'svc:other' },
    { marketplace: { listingRef: 'lst:other' } },
    { tenantRef: 'tenant:other' },
    { runtimeContract: { syntheticInvocationRef: 'vrep:other', passingFixtures: [] } },
  ])(
    'rejects mismatched publication references %o before registering the service',
    async (patch) => {
      const listing = await publishViaPipeline(defineSummarizeService())
      const repo = getRuntimeUnitRepo()
      const unit = await repo.get(listing.runtimeUnitRef)
      await repo.put({ ...unit!, ...patch })
      ServiceLifecycle.__resetForTests()

      await expect(Service.load(listing.$id)).rejects.toMatchObject({ code: 'CORRUPT_STATE' })
      expect(ServiceLifecycle.getState(listing.serviceRef)).toBeUndefined()
    }
  )

  it('throws INVALID_REF for an empty string', async () => {
    await expect(Service.load('' as ServiceRef)).rejects.toMatchObject({
      name: 'ServiceLoadError',
      code: 'INVALID_REF',
    })
  })

  it('throws INVALID_REF for a non-string ref', async () => {
    // Cast to bypass the compile-time type — runtime validation is the safety net.
    await expect(Service.load(undefined as unknown as ServiceRef)).rejects.toMatchObject({
      name: 'ServiceLoadError',
      code: 'INVALID_REF',
    })
  })

  it('throws NOT_FOUND when no listing matches the ref', async () => {
    await expect(Service.load('svc:nonexistent' as ServiceRef)).rejects.toMatchObject({
      name: 'ServiceLoadError',
      code: 'NOT_FOUND',
    })
  })

  it('throws CORRUPT_STATE when the listing exists but the runtime unit is missing', async () => {
    const svc = defineSummarizeService()
    await publishViaPipeline(svc)

    // Swap in a fresh empty RuntimeUnit repo while keeping the marketplace
    // listing in place. Now the listing exists but the runtime unit lookup
    // returns undefined.
    configureRuntimeUnitRepo(new InMemoryRuntimeUnitRepo())

    await expect(
      Service.load<SummarizeIn, SummarizeOut>(svc.$id as ServiceRef)
    ).rejects.toMatchObject({
      name: 'ServiceLoadError',
      code: 'CORRUPT_STATE',
    })
  })

  it('ServiceLoadError carries the offending ref', async () => {
    const ref = 'svc:does-not-exist' as ServiceRef
    try {
      await Service.load(ref)
      throw new Error('expected throw')
    } catch (err) {
      expect(err).toBeInstanceOf(ServiceLoadError)
      const e = err as ServiceLoadError
      expect(e.code).toBe('NOT_FOUND')
      expect(e.ref).toBe(ref)
    }
  })
})

// ----------------------------------------------------------------------------
// Round-trip limitations (documented in load.ts JSDoc)
// ----------------------------------------------------------------------------

describe('Service.load — round-trip limitations', () => {
  it('omits the output contract, cost model and reward from a loaded service', async () => {
    const svc = defineSummarizeService()
    expect(svc.outputContract).toBeDefined()
    expect(svc.costModel).toBeDefined()
    expect(svc.reward).toBeDefined()
    await publishViaPipeline(svc)

    const loaded = await Service.load<SummarizeIn, SummarizeOut>(svc.$id as ServiceRef)
    expect(loaded.outputContract).toBeUndefined()
    expect(loaded.costModel).toBeUndefined()
    expect(loaded.reward).toBeUndefined()
  })
})
