/**
 * Marketplace repo ports — async storage abstraction over
 * {@link MarketplaceListing} and {@link RuntimeUnit}.
 *
 * Replaces the round-4 in-memory `Map<string, T>` registries with a thin
 * Promise-shaped surface so callers can swap between the in-memory adapter
 * (default; used by tests + dev) and the `ai-database` Repo writes (round
 * 5+; production catalog read-path per ADR-0005).
 *
 * - {@link InMemoryMarketplaceRepo} / {@link InMemoryRuntimeUnitRepo} —
 *   process-local Map-backed adapter. Default until a caller wires a real
 *   provider via {@link configureMarketplaceRepo}.
 * - `AiDatabaseMarketplaceRepo` / `AiDatabaseRuntimeUnitRepo` (in
 *   `./ai-database-repo.ts`) — production path, wraps a `DB` instance.
 *
 * Tenant-scoping is filter-shaped per ADR-0007: callers pass `tenantRef` /
 * `visibility` to {@link MarketplaceRepo.list} and the adapter ANDs them.
 *
 * @packageDocumentation
 */

import {
  listingAudiences,
  matchesVisibility,
  type MarketplaceListing,
  type MarketplaceVisibility,
} from './listing.js'
import type { RuntimeUnit } from './runtime-unit.js'
import type { VersionVector } from '../lineage.js'

export function versionVectorEquals(a: VersionVector, b: VersionVector): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof VersionVector>
  for (const k of keys) {
    if (a[k] !== b[k]) return false
  }
  return true
}

/** Ties go to the last row in adapter order (insertion order for a Map). */
export function latestForService<T extends MarketplaceListing | RuntimeUnit>(
  rows: Iterable<T>,
  serviceRef: string
): T | undefined {
  let latest: T | undefined
  let latestTime = ''
  for (const row of rows) {
    if (row.serviceRef !== serviceRef) continue
    const time = 'publishedAt' in row ? row.publishedAt : row.emittedAt
    if (time >= latestTime) {
      latest = row
      latestTime = time
    }
  }
  return latest
}

// ============================================================================
// MarketplaceListing repo port
// ============================================================================

/**
 * {@link MarketplaceRepo.list} returns listings that match every supplied field.
 */
export interface MarketplaceListingFilter {
  visibility?: MarketplaceVisibility
  tenantRef?: string
  serviceRef?: string
  archetype?: string
  /** Matches a listing that serves this audience, alone or among others. */
  audience?: string
  /** Case-insensitive substring of the listing's name, promise and description. */
  query?: string
}

export function listingPredicate(filter: MarketplaceListingFilter = {}) {
  const { audience } = filter
  const query = filter.query?.toLowerCase()
  return (listing: MarketplaceListing): boolean => {
    if (!matchesVisibility(listing.visibility, filter.visibility)) return false
    if (filter.tenantRef !== undefined && listing.tenantRef !== filter.tenantRef) return false
    if (filter.serviceRef !== undefined && listing.serviceRef !== filter.serviceRef) return false
    if (filter.archetype !== undefined && listing.archetype !== filter.archetype) return false
    if (audience !== undefined && !listingAudiences(listing).some((a) => a === audience)) {
      return false
    }
    if (!query) return true
    const text = `${listing.name} ${listing.promise} ${listing.description ?? ''}`
    return text.toLowerCase().includes(query)
  }
}

/**
 * Async port for {@link MarketplaceListing} persistence. Both adapters
 * (in-memory and `ai-database`-backed) satisfy this surface.
 */
export interface MarketplaceRepo {
  /** Insert or replace a listing keyed by `$id`. */
  put(listing: MarketplaceListing): Promise<void>

  /** Fetch by `$id`; resolves to `undefined` when absent. */
  get(id: string): Promise<MarketplaceListing | undefined>

  /** Enumerate listings, optionally filtered. Order is adapter-defined. */
  list(filter?: MarketplaceListingFilter): Promise<MarketplaceListing[]>

  /**
   * Convenience accessor — return the most-recently-published listing for
   * a given service ref, or `undefined` when none exist.
   */
  byService(serviceRef: string): Promise<MarketplaceListing | undefined>
}

// ============================================================================
// RuntimeUnit repo port
// ============================================================================

/**
 * Filter accepted by {@link RuntimeUnitRepo.list}.
 */
export interface RuntimeUnitFilter {
  serviceRef?: string
  tenantRef?: string
}

/**
 * Async port for {@link RuntimeUnit} persistence.
 */
export interface RuntimeUnitRepo {
  /** Insert or replace a runtime unit keyed by `$id`. */
  put(unit: RuntimeUnit): Promise<void>

  /** Fetch by `$id`; resolves to `undefined` when absent. */
  get(id: string): Promise<RuntimeUnit | undefined>

  /** Enumerate runtime units, optionally filtered. */
  list(filter?: RuntimeUnitFilter): Promise<RuntimeUnit[]>

  /** Convenience accessor — most recent runtime unit for a service. */
  byService(serviceRef: string): Promise<RuntimeUnit | undefined>

  /**
   * Lookup by exact {@link VersionVector} match. Returns the unit whose
   * `versionVector` field deep-equals `vv`, or `undefined` when none match.
   * Used by the runtime when invoking against a pinned spec revision.
   */
  byVersionVector(vv: VersionVector): Promise<RuntimeUnit | undefined>
}
