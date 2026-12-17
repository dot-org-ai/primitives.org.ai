/**
 * In-memory adapter for {@link ServiceCollection}.
 *
 * The repository filters listings. This adapter sorts and paginates the
 * results in memory.
 *
 * @packageDocumentation
 */

import type { MarketplaceListing } from './listing.js'
import type { MarketplaceRepo } from './repo.js'
import {
  clampPageSize,
  type ServiceCollection,
  type ServiceCollectionCursor,
  type ServiceCollectionFilter,
  type ServiceCollectionOpts,
  type ServiceCollectionPage,
} from './collection.js'

// ============================================================================
// Helpers
// ============================================================================

// Listings have no popularity score, so the default order falls back to ID.
function popularityOf(_listing: MarketplaceListing): number {
  return 0
}

function compareForOrder(
  order: 'popularity' | 'recent' | 'name',
  a: MarketplaceListing,
  b: MarketplaceListing
): number {
  switch (order) {
    case 'popularity': {
      const pa = popularityOf(a)
      const pb = popularityOf(b)
      if (pa !== pb) return pb - pa // DESC
      return a.$id < b.$id ? -1 : a.$id > b.$id ? 1 : 0
    }
    case 'recent': {
      if (a.publishedAt !== b.publishedAt) {
        return a.publishedAt < b.publishedAt ? 1 : -1 // DESC
      }
      return a.$id < b.$id ? -1 : a.$id > b.$id ? 1 : 0
    }
    case 'name': {
      const na = (a.rendered?.catalog?.hero?.headline ?? a.serviceRef).toLowerCase()
      const nb = (b.rendered?.catalog?.hero?.headline ?? b.serviceRef).toLowerCase()
      if (na !== nb) return na < nb ? -1 : 1
      return a.$id < b.$id ? -1 : a.$id > b.$id ? 1 : 0
    }
  }
}

/**
 * Test whether `listing` lies strictly after `cursor` under the given sort.
 * Used to skip rows up to and including the cursor row.
 */
function isAfterCursor(
  order: 'popularity' | 'recent' | 'name',
  listing: MarketplaceListing,
  cursor: ServiceCollectionCursor
): boolean {
  if (order === 'popularity') {
    const score = popularityOf(listing)
    if (score < cursor.popularityScore) return true
    if (score > cursor.popularityScore) return false
    return listing.$id > cursor.serviceId
  }
  // For 'recent' / 'name' we encode the secondary tiebreaker into the cursor's
  // serviceId; popularityScore is unused but echoed back for API symmetry.
  return listing.$id > cursor.serviceId
}

export class InMemoryServiceCollection implements ServiceCollection {
  constructor(private readonly repo: MarketplaceRepo) {}

  async page(
    filter?: ServiceCollectionFilter,
    opts?: ServiceCollectionOpts
  ): Promise<ServiceCollectionPage> {
    const order = opts?.orderBy ?? 'popularity'
    const pageSize = clampPageSize(opts?.pageSize)

    // Sort a copy to preserve the repository's order.
    const matched = [...(await this.repo.list(filter))]
    matched.sort((a, b) => compareForOrder(order, a, b))

    let startIdx = 0
    if (opts?.after) {
      const cursor = opts.after
      // Linear scan — fine at in-memory scale (Map<string, T>); the CH
      // adapter uses keyset SQL.
      startIdx = matched.findIndex((l) => isAfterCursor(order, l, cursor))
      if (startIdx === -1) startIdx = matched.length
    }

    const slice = matched.slice(startIdx, startIdx + pageSize)
    const hasMore = startIdx + pageSize < matched.length
    const tail = slice[slice.length - 1]
    const nextCursor: ServiceCollectionCursor | undefined =
      hasMore && tail ? { popularityScore: popularityOf(tail), serviceId: tail.$id } : undefined

    return {
      items: slice,
      ...(nextCursor !== undefined && { nextCursor }),
      totalEstimate: matched.length,
    }
  }
}
