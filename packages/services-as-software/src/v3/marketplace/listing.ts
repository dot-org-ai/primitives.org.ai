/**
 * MarketplaceListing — the typed record `Service.publish()` emits per v3 §11.
 *
 * One listing per (Service revision × tenant scope). Carries the rendered
 * UI shapes (per v3 §8) so a catalog frontend can serve the listing without
 * re-running the derive functions, plus provenance (lineage + verification
 * report ref) and a back-reference to the {@link RuntimeUnit} the runtime
 * dispatches against.
 *
 * Round-4 deliverable. Persisted in-memory via `./persistence.ts`; round 5+
 * wires `ai-database` Repo writes.
 *
 * @packageDocumentation
 */

import type { ServiceArchetypeRef } from '../archetype/registry.js'
import type { ServiceLineage } from '../lineage.js'
import type {
  CatalogShape,
  DeliveryShape,
  IntegrationsShape,
  OnboardingShape,
  OrderShape,
  PortalShape,
} from '../shapes/types.js'
import type { Audience } from '../types.js'

// ============================================================================
// Visibility
// ============================================================================

/**
 * Listing visibility. `'public'` lists in the catalog for everyone;
 * `'tenant'` requires `tenantRef` and limits access to that tenant; the
 * `string[]` form pins access to an explicit allow-list of tenant refs.
 */
export type MarketplaceVisibility = 'public' | 'tenant' | string[]

/** Explicit allow-lists match exactly the same set of tenant refs, in any order. */
export function matchesVisibility(
  visibility: MarketplaceVisibility,
  filter: MarketplaceVisibility | undefined
): boolean {
  if (filter === undefined || visibility === filter) return true
  if (!Array.isArray(visibility) || !Array.isArray(filter)) return false
  const tenants = new Set(visibility)
  return tenants.size === new Set(filter).size && filter.every((ref) => tenants.has(ref))
}

// ============================================================================
// Provenance
// ============================================================================

/**
 * Provenance block on a {@link MarketplaceListing}. Carries the lineage of
 * the originating Service (when present) plus the `$id` of the
 * `VerificationReport` that gated this publish (per ADR-0006).
 */
export interface MarketplaceListingProvenance {
  lineage?: ServiceLineage
  verificationReportRef: string
}

// ============================================================================
// Rendered shapes
// ============================================================================

/**
 * Pre-rendered UI shapes attached to the listing — what the catalog frontend
 * renders without re-deriving. Filled by {@link deriveAll} at publish time.
 */
export interface MarketplaceListingRendered {
  catalog: CatalogShape
  order: OrderShape
  onboarding: OnboardingShape
  delivery: DeliveryShape
  portal: PortalShape
  integrations: IntegrationsShape
}

// ============================================================================
// MarketplaceListing
// ============================================================================

/**
 * Typed marketplace listing. Persisted by `./persistence.ts`; one is emitted
 * per successful `Service.publish()` per v3 §11.
 *
 * `archetype` mirrors the originating Service's archetype ref so the catalog
 * read-path can filter listings by archetype without dereferencing the
 * Service. Always populated by `Service.publish()` from `service.archetype`.
 *
 * `name` / `promise` / `description` / `audience` are denormalized from the
 * originating Service at write-time (round-14, per ADR-0005). They power the
 * catalog read-path's filter + free-text search without re-deriving from
 * `rendered.catalog.hero` and without dereferencing the Service. The CH MV
 * exposes the same columns (per ADR-0005 §Decision); the in-memory adapter
 * filters on these fields directly.
 *
 * When the originating Service's `audience` is an array (e.g.
 * `['human', 'business']`), the FIRST element is denormalized into
 * `MarketplaceListing.audience` for filter-shape simplicity. Multi-audience
 * Services still match queries for ANY of their audiences via the rendered
 * shape; round-15+ extends the filter axis to multi-audience exact-match.
 */
export interface MarketplaceListing {
  readonly $id: string
  readonly $type: 'MarketplaceListing'
  readonly serviceRef: string

  // Denormalized at write-time (round-14) for catalog query/filter
  // performance; sourced from `service.{name,promise,description,audience}`.
  readonly name: string
  readonly promise: string
  readonly description?: string
  readonly audience: Audience

  readonly archetype: ServiceArchetypeRef
  readonly visibility: MarketplaceVisibility
  readonly tenantRef?: string
  readonly publishedAt: string
  readonly retiredAt?: string
  readonly rendered: MarketplaceListingRendered
  readonly provenance: MarketplaceListingProvenance
  readonly runtimeUnitRef: string
}
