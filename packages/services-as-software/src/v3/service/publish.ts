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
  type MarketplaceVisibility,
  type RuntimeUnit,
} from '../marketplace/index.js'
import type { ServiceInstance } from '../service.js'
import type { Audience, Schema } from '../types.js'

import { beginPublication, ServiceLifecycle } from './lifecycle.js'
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
// ID minting
// ============================================================================

function mintListingId(): string {
  const t = Date.now().toString(36)
  const r = Math.floor(Math.random() * 0xffffff).toString(36)
  return `lst:${t}-${r}`
}

function mintRuntimeUnitId(): string {
  const t = Date.now().toString(36)
  const r = Math.floor(Math.random() * 0xffffff).toString(36)
  return `rtu:${t}-${r}`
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
  listingId: string,
  tenantRef: string | undefined
): RuntimeUnit {
  return {
    $id: mintRuntimeUnitId(),
    $type: 'RuntimeUnit',
    serviceRef: svc.$id,
    ...(tenantRef !== undefined && { tenantRef }),
    versionVector: report.versionVector,
    commitment: {
      schema: svc.schema as { input: Schema<unknown>; output: Schema<unknown> },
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
    marketplace: { listingRef: listingId },
    runtimeContract: {
      syntheticInvocationRef: report.$id,
      passingFixtures: report.passingFixtures ?? [],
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
    visibility,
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
// SVO Action emission (round-9 follow-up: emit `publish` Action on success)
// ============================================================================

/**
 * Default publisher identity when `PublishOpts.publishedBy` is omitted.
 * `role:`-prefixed id is the `digital-objects` ThingRef convention for an
 * unattributed actor acting in a named role.
 */
const DEFAULT_PUBLISHER = 'role:service-operator'

/**
 * Best-effort SVO Action emission for `Service.publish` per CONTEXT.md.
 * Shape: `{ verb: 'publish', subject: <publisher>, object: <serviceRef>,
 * recipient: <listingId> }`.
 *
 * When the configured `MarketplaceRepo` is the `ai-database`-backed adapter
 * we route through the repo's `db.actions.create` surface; for the in-memory
 * default we skip emission (no Action store today — round-11+ wires a
 * standalone in-memory Action sink).
 *
 * Failure to emit MUST NOT fail the publish — the listing is the source of
 * truth and the Action log is observability. Emission errors are swallowed
 * with a `console.warn` so callers see them in dev without breaking prod.
 */
async function emitPublishAction(
  svc: ServiceInstance<unknown, unknown>,
  listing: MarketplaceListing,
  publishedBy: string
): Promise<void> {
  const repo = getMarketplaceRepo()
  // Duck-type check: ai-database adapter exposes a `db` field with an
  // `actions.create` API. The in-memory adapter does not — skip silently.
  const dbHolder = repo as unknown as {
    db?: { actions?: { create(opts: unknown): Promise<unknown> } }
  }
  const create = dbHolder.db?.actions?.create
  if (typeof create !== 'function') return

  try {
    await create.call(dbHolder.db!.actions, {
      actor: publishedBy,
      action: 'publish',
      object: svc.$id,
      objectData: { listingRef: listing.$id, recipient: listing.$id },
      meta: { archetype: svc.archetype, visibility: listing.visibility },
    })
  } catch (err) {
    // Observability surface — do not fail publish on Action-log error.
    console.warn(
      `[Service.publish] SVO Action emission failed for ${svc.$id} → ${listing.$id}:`,
      err
    )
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
 */
export async function publishService<TIn, TOut>(
  svc: ServiceInstance<TIn, TOut>,
  opts?: PublishOpts
): Promise<MarketplaceListing> {
  const service = svc as ServiceInstance<unknown, unknown>
  const { report, release } = beginPublication(service, opts?.force)
  let listing: MarketplaceListing
  try {
    const visibility = opts?.visibility ?? 'public'
    const tenantRef = opts?.tenantRef
    if (visibility === 'tenant' && (typeof tenantRef !== 'string' || !tenantRef.trim())) {
      throw new TypeError('Service.publish requires a non-blank tenantRef for tenant visibility.')
    }

    const listingId = mintListingId()
    const runtimeUnit = snapshot(buildRuntimeUnit(service, report, listingId, tenantRef))
    listing = snapshot(
      buildListing(service, report.$id, runtimeUnit.$id, listingId, visibility, tenantRef)
    )

    // Persist the unit first so readers can resolve a listing as soon as it appears.
    await getRuntimeUnitRepo().put(runtimeUnit)
    await getMarketplaceRepo().put(listing)
  } finally {
    release()
  }
  ServiceLifecycle.markPublished(service.$id, listing)

  await emitPublishAction(service, listing, opts?.publishedBy ?? DEFAULT_PUBLISHER)
  return snapshot(listing)
}
