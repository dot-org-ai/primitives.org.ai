/**
 * Publish a verified service. Check lifecycle and ADR-0006 drift before
 * writing either the runtime unit or the listing.
 *
 * @packageDocumentation
 */

import { deriveAll } from '../shapes/derive-all.js'
import {
  getMarketplaceRepo,
  getRuntimeUnitRepo,
  type MarketplaceListing,
  type MarketplaceRepo,
  type MarketplaceVisibility,
  type RuntimeUnit,
} from '../marketplace/index.js'
import type { ServiceInstance } from '../service.js'
import type { Audience, ServiceRef } from '../types.js'

import { emitAction } from './emit-action.js'
import {
  beginPublication,
  beginRecovery,
  ServiceLifecycle,
  ServicePublishError,
} from './lifecycle.js'
import { snapshot } from './reverify-policy.js'
import type { VerificationReport } from './verify.js'

// ============================================================================
// Public option type
// ============================================================================

/**
 * Options accepted by `service.publish()` per v3 §11.
 *
 * `visibility` defaults to `'public'`; `tenantRef` is required when
 * `visibility === 'tenant'`. `force` overrides the ADR-0006 re-verify gate
 * only for behavioral edits. It still requires a verified service.
 *
 * `publishedBy` identifies the actor (a `digital-objects` ThingRef-shaped
 * id, e.g. `'role:service-operator'` or `'user:alice'`) that becomes the
 * `subject` of the SVO `publish` Action emitted on success. Defaults to
 * `'role:service-operator'` when omitted.
 */
export interface PublishOpts {
  visibility?: MarketplaceVisibility
  tenantRef?: string
  force?: boolean
  publishedBy?: string
}

// ============================================================================
// Publication identity
// ============================================================================

/**
 * A verification report can be published once. Deriving both record IDs from
 * it makes a retry replace the same pair, even if an earlier write succeeded
 * without being acknowledged.
 */
function publicationIds(report: VerificationReport) {
  const id = report.$id.replace(/^vrep:/, '')
  return { listingId: `lst:${id}`, runtimeUnitId: `rtu:${id}` }
}

// ============================================================================
// Builders
// ============================================================================

/**
 * Build a {@link RuntimeUnit} from a Service + the verification report. The
 * unit's `runtimeContract.syntheticInvocationRef` points back at the report
 * id (today the report is also the synthetic invocation marker; round 5
 * will split them).
 */
function buildRuntimeUnit(
  svc: ServiceInstance<unknown, unknown>,
  report: VerificationReport,
  listing: MarketplaceListing,
  publishedBy: string
): RuntimeUnit {
  return {
    $id: listing.runtimeUnitRef,
    $type: 'RuntimeUnit',
    serviceRef: svc.$id,
    ...(listing.tenantRef !== undefined && { tenantRef: listing.tenantRef }),
    versionVector: { ...report.versionVector },
    commitment: {
      schema: svc.schema,
      binding: svc.binding,
    },
    fulfillment: {
      ...(svc.evaluators !== undefined && { evaluators: svc.evaluators }),
      ...(svc.outcomeContract !== undefined && { outcomeContract: svc.outcomeContract }),
      ...(svc.oversight !== undefined && { oversight: svc.oversight }),
    },
    demand: {
      ...(svc.pricing !== undefined && { pricing: svc.pricing }),
      ...(svc.refundContract !== undefined && { refundContract: svc.refundContract }),
      ...(svc.authorityBoundary !== undefined && { authorityBoundary: svc.authorityBoundary }),
    },
    marketplace: { listingRef: listing.$id, publication: { listing, publishedBy } },
    runtimeContract: {
      syntheticInvocationRef: report.$id,
      passingFixtures: [...(report.passingFixtures ?? [])],
    },
    emittedAt: new Date().toISOString(),
  }
}

/**
 * Pick the single denormalized {@link Audience} for a listing from a Service's
 * `audience` field (which may be a single value or an array). Per round-14 we
 * keep the listing's `audience` column scalar for filter-shape simplicity;
 * when the Service serves multiple audiences we denormalize the FIRST entry.
 *
 * Round-15+ extends the filter axis to honour all declared audiences (today
 * the `rendered` shapes still encode the full multi-audience surface).
 */
function pickPrimaryAudience(audience: Audience | Audience[]): Audience {
  return Array.isArray(audience) ? audience[0] ?? 'human' : audience
}

/**
 * Build a {@link MarketplaceListing} from svc + the runtime unit + the
 * pre-derived UI shapes. Calls {@link deriveAll} for the rendered block.
 *
 * Round-14 denormalizes `name` / `promise` / `description` / `audience` from
 * `svc` onto the listing for catalog filter + free-text-search performance
 * (per ADR-0005). Multi-audience Services collapse to the first declared
 * audience for the scalar filter column — see {@link pickPrimaryAudience}.
 */
function buildListing(
  svc: ServiceInstance<unknown, unknown>,
  reportId: string,
  runtimeUnitId: string,
  listingId: string,
  visibility: MarketplaceVisibility,
  tenantRef: string | undefined
): MarketplaceListing {
  const rendered = deriveAll(svc)

  return {
    $id: listingId,
    $type: 'MarketplaceListing',
    serviceRef: svc.$id,
    name: svc.name,
    promise: svc.promise,
    ...(svc.description !== undefined && { description: svc.description }),
    audience: pickPrimaryAudience(svc.audience),
    archetype: svc.archetype,
    visibility: snapshot(visibility),
    ...(tenantRef !== undefined && { tenantRef }),
    publishedAt: new Date().toISOString(),
    rendered,
    provenance: {
      ...(svc.lineage !== undefined && { lineage: svc.lineage }),
      verificationReportRef: reportId,
    },
    runtimeUnitRef: runtimeUnitId,
  }
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Run `service.publish()` per v3 §11.
 *
 * Throws {@link ServicePublishError} with `code: 'UNVERIFIED'` if no report
 * exists, or if the spec has drifted on a behavioral field per ADR-0006
 * (overridable with `opts.force`).
 *
 * If a repository write fails, call this again to retry with the same record
 * IDs. After a crash, use {@link recoverPublication}.
 */
export async function publishService<TIn, TOut>(
  svc: ServiceInstance<TIn, TOut>,
  opts?: PublishOpts
): Promise<MarketplaceListing> {
  // Check and persist the same revision, even when option getters or callers
  // edit their service copy while publication is in progress.
  const service = snapshot(svc) as ServiceInstance<unknown, unknown>
  const {
    visibility = 'public',
    tenantRef,
    force,
    publishedBy = 'role:service-operator',
  } = opts ?? {}
  const repo = getMarketplaceRepo()
  const { report, release } = beginPublication(service, force)
  let listing: MarketplaceListing
  try {
    if (visibility === 'tenant' && (typeof tenantRef !== 'string' || !tenantRef.trim())) {
      throw new TypeError('Service.publish requires a non-blank tenantRef for tenant visibility.')
    }

    const { listingId, runtimeUnitId } = publicationIds(report)
    listing = buildListing(service, report.$id, runtimeUnitId, listingId, visibility, tenantRef)

    // Persist the unit first so readers can resolve a listing as soon as it appears.
    // The unit carries the listing, so recoverPublication can finish the second write.
    await getRuntimeUnitRepo().put(
      snapshot(buildRuntimeUnit(service, report, listing, publishedBy))
    )
    await repo.put(snapshot(listing))
  } finally {
    release()
  }
  ServiceLifecycle.markPublished(listing.serviceRef, listing)

  await logPublication(repo, listing, publishedBy)
  return snapshot(listing)
}

async function logPublication(
  repo: MarketplaceRepo,
  listing: MarketplaceListing,
  publishedBy: string
): Promise<void> {
  await emitAction(repo, {
    actor: publishedBy,
    action: 'publish',
    object: listing.serviceRef,
    objectData: { listingRef: listing.$id, recipient: listing.$id },
    meta: { archetype: listing.archetype, visibility: snapshot(listing.visibility) },
  })
}

/**
 * Finish the latest publication of a service after a crash or a failed write,
 * from any process. Returns its listing, writing it only when it is missing or
 * older than the runtime unit. Safe to repeat.
 *
 * Throws {@link ServicePublishError} with `code: 'NOT_FOUND'` when nothing was
 * published, or when an earlier version left a unit without its listing. In
 * both cases, verify and publish the service again.
 */
export async function recoverPublication(serviceRef: ServiceRef): Promise<MarketplaceListing> {
  const repo = getMarketplaceRepo()
  const release = beginRecovery(serviceRef)
  let listing: MarketplaceListing | undefined
  let recoveredBy: string | undefined
  try {
    const unit = await getRuntimeUnitRepo().byService(serviceRef)
    if (unit) {
      const { listingRef, publication } = unit.marketplace
      listing = await repo.get(listingRef)
      if (publication && (!listing || listing.publishedAt < publication.listing.publishedAt)) {
        listing = publication.listing
        recoveredBy = publication.publishedBy
        await repo.put(snapshot(listing))
      }
    }
  } finally {
    release()
  }
  if (!listing) {
    throw new ServicePublishError({
      code: 'NOT_FOUND',
      serviceId: serviceRef,
      message: `No recoverable publication (${serviceRef}).`,
    })
  }

  const report = ServiceLifecycle.getVerificationReport(serviceRef)
  if (
    ServiceLifecycle.canPublish(serviceRef) &&
    report?.$id === listing.provenance.verificationReportRef
  ) {
    ServiceLifecycle.markPublished(serviceRef, snapshot(listing))
  }
  if (recoveredBy !== undefined) await logPublication(repo, listing, recoveredBy)
  return listing
}
