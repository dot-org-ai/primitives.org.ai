/**
 * `ai-database`-backed adapters for {@link MarketplaceRepo} and
 * {@link RuntimeUnitRepo}.
 *
 * Production round-5+ persistence path. Wraps a `DB` instance (from
 * `ai-database`) and routes `put`/`get`/`list`/`byService` through the
 * configured `DBProvider`. The Nouns for `MarketplaceListing` and
 * `RuntimeUnit` are declared at module scope so the same Noun shape is
 * shared across every catalog reader.
 *
 * Round-10 will materialize the catalog read-path into a ClickHouse MV
 * (per ADR-0005); the writes remain on this adapter, the reads fan out to
 * the MV. At that point this module gets a sibling `clickhouse-repo.ts`
 * with the same {@link MarketplaceRepo} surface.
 *
 * @packageDocumentation
 */

import { defineNoun, ValidationError, type DBResult, type DatabaseSchema } from 'ai-database'

import { matchesVisibility, type MarketplaceListing } from './listing.js'
import type { RuntimeUnit } from './runtime-unit.js'
import {
  latestForService,
  versionVectorEquals,
  type MarketplaceListingFilter,
  type MarketplaceRepo,
  type RuntimeUnitFilter,
  type RuntimeUnitRepo,
} from './repo.js'
import type { VersionVector } from '../lineage.js'

// ============================================================================
// Noun definitions — MDXLD-style with `$id` / `$type`
// ============================================================================

/**
 * `MarketplaceListing` Noun. The schema declares the **filterable** scalar
 * fields the catalog read-path indexes on (`serviceRef`, `archetype`,
 * `visibility`, `tenantRef`, `publishedAt`, plus the round-14 denormalized
 * `name` / `promise` / `description` / `audience` columns); the deeply-nested
 * `rendered` / `provenance` blocks ride along as opaque payload via
 * `metadata`.
 *
 * MDXLD conventions: every persisted listing carries `$id` (the canonical
 * id minted by `Service.publish`) and `$type === 'MarketplaceListing'`.
 */
export const MarketplaceListingNoun = defineNoun({
  singular: 'marketplaceListing',
  plural: 'marketplaceListings',
  description:
    'Catalog-side artifact emitted by Service.publish per v3 §11. ' +
    'Carries pre-rendered UI shapes, lineage, verification-report ref, ' +
    'and a back-reference to the paired RuntimeUnit.',
  properties: {
    serviceRef: { type: 'string', description: 'Originating Service `$id`.' },
    name: { type: 'string', description: 'Denormalized Service name (round-14, ADR-0005).' },
    promise: { type: 'string', description: 'Denormalized Service promise (round-14, ADR-0005).' },
    description: {
      type: 'string',
      description: 'Denormalized Service description; absent when Service has none.',
    },
    audience: {
      type: 'string',
      description:
        'Denormalized primary Service audience; first entry when Service.audience is an array.',
    },
    archetype: { type: 'string', description: 'Originating Service archetype ref.' },
    visibility: { type: 'string', description: "'public' | 'tenant' | tenant-id list (JSON)." },
    tenantRef: { type: 'string', description: 'Owning tenant; required when visibility=tenant.' },
    publishedAt: { type: 'string', description: 'ISO-8601 publish timestamp.' },
    retiredAt: { type: 'string', description: 'ISO-8601 retire timestamp; absent when active.' },
    runtimeUnitRef: { type: 'string', description: 'Paired RuntimeUnit `$id`.' },
  },
})

/**
 * `RuntimeUnit` Noun. Filterable scalars are `serviceRef`, `tenantRef`,
 * and the version-vector axes (engine/ontology/...); the structured
 * `commitment` / `fulfillment` / `demand` blocks ride as payload.
 */
export const RuntimeUnitNoun = defineNoun({
  singular: 'runtimeUnit',
  plural: 'runtimeUnits',
  description:
    'Runtime-side artifact paired 1:1 with a MarketplaceListing per v3 §11. ' +
    'Pins the behavioral commitment, fulfillment mechanics, demand-side ' +
    'commitments, and verify-time provenance for runtime dispatch.',
  properties: {
    serviceRef: { type: 'string', description: 'Originating Service `$id`.' },
    tenantRef: { type: 'string', description: 'Owning tenant.' },
    listingRef: { type: 'string', description: 'Paired MarketplaceListing `$id`.' },
    emittedAt: { type: 'string', description: 'ISO-8601 emission timestamp.' },
    syntheticInvocationRef: { type: 'string', description: 'VerificationReport `$id` (today).' },
  },
})

// ============================================================================
// Schema shape passed to DB() — minimal scalar fields for filtering
// ============================================================================

/**
 * Schema fragment a caller passes to `DB()` to enable both adapters. We
 * only declare the filterable scalar fields; deep payloads serialize as
 * additional fields on the stored Thing via `upsert`.
 *
 * @example
 * ```ts
 * import { DB } from 'ai-database'
 * import {
 *   MarketplaceRepoSchema,
 *   AiDatabaseMarketplaceRepo,
 *   AiDatabaseRuntimeUnitRepo,
 *   configureMarketplaceRepo,
 *   configureRuntimeUnitRepo,
 * } from 'services-as-software/v3'
 *
 * const { db } = DB({ ...MarketplaceRepoSchema, ...someOtherSchema })
 * configureMarketplaceRepo(new AiDatabaseMarketplaceRepo(db))
 * configureRuntimeUnitRepo(new AiDatabaseRuntimeUnitRepo(db))
 * ```
 */
export const MarketplaceRepoSchema = {
  MarketplaceListing: {
    serviceRef: 'string',
    name: 'string',
    promise: 'string',
    description: 'string?',
    audience: 'string',
    archetype: 'string',
    visibility: 'string',
    tenantRef: 'string?',
    publishedAt: 'string',
    retiredAt: 'string?',
    runtimeUnitRef: 'string',
  },
  RuntimeUnit: {
    serviceRef: 'string',
    tenantRef: 'string?',
    listingRef: 'string',
    emittedAt: 'string',
    syntheticInvocationRef: 'string',
  },
} as const satisfies DatabaseSchema

// ============================================================================
// Internal helpers
// ============================================================================

type AnyDB = DBResult<DatabaseSchema> | DBResult<typeof MarketplaceRepoSchema>['db']

interface PersistenceMeta {
  readonly $id: string
  readonly marketplaceId?: string
  readonly createdAt?: string
  readonly updatedAt?: string
}

type Lookup = { get(key: string): PromiseLike<PersistenceMeta | null> }

// Prefer existing literal keys. Providers such as MemoryProvider reject
// colons, so store the public ID alongside a provider-safe key in that case.
const keyPrefix = 'marketplace_id_'

async function locate(ops: Lookup, id: string) {
  try {
    const row = await ops.get(id)
    // Keep legacy plain keys, including any already using the reserved prefix.
    if (row ? row.marketplaceId === undefined : !id.startsWith(keyPrefix)) return { key: id, row }
  } catch (error) {
    const cause =
      error instanceof Error && error.cause instanceof ValidationError ? error.cause : error
    if (
      !(cause instanceof ValidationError) ||
      cause.field !== 'id' ||
      cause.value !== id ||
      !id.includes(':')
    ) {
      throw error
    }
  }

  let key = keyPrefix + id.replaceAll('_', '__').replaceAll(':', '_c')
  // A literal key from an older adapter can occupy the first candidate.
  let row = await ops.get(key)
  while (row && row.marketplaceId !== id) {
    key = keyPrefix + key
    row = await ops.get(key)
  }
  return { key, row }
}

type WriteOps = Lookup & {
  upsert(key: string, data: Record<string, unknown>): Promise<unknown>
}

async function putRecord(
  ops: WriteOps,
  { $id, $type: _t, ...data }: MarketplaceListing | RuntimeUnit
) {
  const key = $id.includes(':') || $id.startsWith(keyPrefix) ? (await locate(ops, $id)).key : $id
  await ops.upsert(key, key === $id ? data : { ...data, marketplaceId: $id })
}

function stripPersistenceMeta<T extends PersistenceMeta>(raw: T) {
  const { createdAt: _c, updatedAt: _u, marketplaceId, ...rest } = raw
  return { ...rest, $id: marketplaceId ?? raw.$id }
}

// ============================================================================
// MarketplaceRepo — ai-database adapter
// ============================================================================

/**
 * `ai-database`-backed {@link MarketplaceRepo}. Routes writes through the
 * provided `DB` instance's configured provider; reads use `list()` +
 * client-side filter (round 10 swaps the read-path for the CH MV per
 * ADR-0005).
 */
export class AiDatabaseMarketplaceRepo implements MarketplaceRepo {
  constructor(private readonly db: AnyDB) {}

  async put(listing: MarketplaceListing): Promise<void> {
    // Use upsert so re-publish of the same listing id (rare; usually a new
    // id per publish) is idempotent rather than throwing EntityAlreadyExists.
    const ops = this.db['MarketplaceListing'] as WriteOps | undefined
    if (!ops) {
      throw new Error(
        "AiDatabaseMarketplaceRepo: DB instance has no 'MarketplaceListing' entity. " +
          'Did you spread `MarketplaceRepoSchema` into your DB() schema?'
      )
    }
    await putRecord(ops, listing)
  }

  async get(id: string): Promise<MarketplaceListing | undefined> {
    const ops = this.db['MarketplaceListing']
    if (!ops) return undefined
    const { row: raw } = await locate(ops, id)
    if (!raw) return undefined
    return stripPersistenceMeta(raw) as unknown as MarketplaceListing
  }

  async list(filter?: MarketplaceListingFilter): Promise<MarketplaceListing[]> {
    const ops = this.db['MarketplaceListing']
    if (!ops) return []
    const raw = await ops.list()
    const needle = filter?.query?.toLowerCase()
    const out: MarketplaceListing[] = []
    for (const r of raw) {
      const listing = stripPersistenceMeta(r) as unknown as MarketplaceListing
      if (!matchesVisibility(listing.visibility, filter?.visibility)) continue
      if (filter?.tenantRef !== undefined && listing.tenantRef !== filter.tenantRef) continue
      if (filter?.serviceRef !== undefined && listing.serviceRef !== filter.serviceRef) continue
      if (filter?.archetype !== undefined && listing.archetype !== filter.archetype) continue
      if (filter?.audience !== undefined && listing.audience !== filter.audience) continue
      if (needle !== undefined && needle.length > 0) {
        const haystack = `${listing.name} ${listing.promise} ${
          listing.description ?? ''
        }`.toLowerCase()
        if (!haystack.includes(needle)) continue
      }
      out.push(listing)
    }
    return out
  }

  async byService(serviceRef: string): Promise<MarketplaceListing | undefined> {
    return latestForService(await this.list({ serviceRef }), serviceRef)
  }
}

// ============================================================================
// RuntimeUnitRepo — ai-database adapter
// ============================================================================

/**
 * `ai-database`-backed {@link RuntimeUnitRepo}.
 */
export class AiDatabaseRuntimeUnitRepo implements RuntimeUnitRepo {
  constructor(private readonly db: AnyDB) {}

  async put(unit: RuntimeUnit): Promise<void> {
    const ops = this.db['RuntimeUnit'] as WriteOps | undefined
    if (!ops) {
      throw new Error(
        "AiDatabaseRuntimeUnitRepo: DB instance has no 'RuntimeUnit' entity. " +
          'Did you spread `MarketplaceRepoSchema` into your DB() schema?'
      )
    }
    await putRecord(ops, unit)
  }

  async get(id: string): Promise<RuntimeUnit | undefined> {
    const ops = this.db['RuntimeUnit']
    if (!ops) return undefined
    const { row: raw } = await locate(ops, id)
    if (!raw) return undefined
    return stripPersistenceMeta(raw) as unknown as RuntimeUnit
  }

  async list(filter?: RuntimeUnitFilter): Promise<RuntimeUnit[]> {
    const ops = this.db['RuntimeUnit']
    if (!ops) return []
    const raw = await ops.list()
    const out: RuntimeUnit[] = []
    for (const r of raw) {
      const unit = stripPersistenceMeta(r) as unknown as RuntimeUnit
      if (filter?.serviceRef !== undefined && unit.serviceRef !== filter.serviceRef) continue
      if (filter?.tenantRef !== undefined && unit.tenantRef !== filter.tenantRef) continue
      out.push(unit)
    }
    return out
  }

  async byService(serviceRef: string): Promise<RuntimeUnit | undefined> {
    return latestForService(await this.list({ serviceRef }), serviceRef)
  }

  async byVersionVector(vv: VersionVector): Promise<RuntimeUnit | undefined> {
    const all = await this.list()
    for (const unit of all) {
      if (versionVectorEquals(unit.versionVector, vv)) return unit
    }
    return undefined
  }
}
