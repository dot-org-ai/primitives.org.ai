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
  type ServiceCollectionOrder,
  type ServiceCollectionPage,
} from './collection.js'

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function compareForOrder(
  order: ServiceCollectionOrder,
  a: MarketplaceListing,
  b: MarketplaceListing
): number {
  // Listings have no popularity score, so the default order falls back to ID.
  const byId = compare(a.$id, b.$id)
  if (order === 'recent') return compare(b.publishedAt, a.publishedAt) || byId
  if (order === 'name') return compare(a.name.toLowerCase(), b.name.toLowerCase()) || byId
  return byId
}

function pageStart(
  rows: MarketplaceListing[],
  order: ServiceCollectionOrder,
  cursor?: ServiceCollectionCursor
): number {
  if (!cursor) return 0
  if (order === 'popularity') {
    if (cursor.popularityScore > 0) return 0
    if (cursor.popularityScore < 0) return rows.length
    const next = rows.findIndex((row) => row.$id > cursor.serviceId)
    return next < 0 ? rows.length : next
  }
  // The cursor carries no name or timestamp. Resume after the row in sorted order.
  const previous = rows.findIndex((row) => row.$id === cursor.serviceId)
  return previous < 0 ? rows.length : previous + 1
}

export class InMemoryServiceCollection implements ServiceCollection {
  constructor(private readonly repo: Pick<MarketplaceRepo, 'list'>) {}

  async page(
    filter?: ServiceCollectionFilter,
    opts?: ServiceCollectionOpts
  ): Promise<ServiceCollectionPage> {
    const order = opts?.orderBy ?? 'popularity'
    const pageSize = clampPageSize(opts?.pageSize)

    // Sort a copy to preserve the repository's order.
    const matched = [...(await this.repo.list(filter))]
    matched.sort((a, b) => compareForOrder(order, a, b))

    const startIdx = pageStart(matched, order, opts?.after)
    const slice = matched.slice(startIdx, startIdx + pageSize)
    const hasMore = startIdx + pageSize < matched.length
    const tail = slice[slice.length - 1]
    const nextCursor: ServiceCollectionCursor | undefined =
      hasMore && tail ? { popularityScore: 0, serviceId: tail.$id } : undefined

    return {
      items: slice,
      ...(nextCursor !== undefined && { nextCursor }),
      totalEstimate: matched.length,
    }
  }
}
