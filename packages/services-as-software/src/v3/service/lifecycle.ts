/**
 * Service registration and publication lifecycle (v3 §10).
 *
 * The registry tracks drafts, verification, publication, retirement and
 * discard within one process. Repository adapters persist the runtime unit
 * and listing. A publication reserves its verified entry across both writes.
 * Other processes cannot see that reservation. They recover an interrupted
 * publication from the runtime unit (see `recoverPublication`).
 *
 * @packageDocumentation
 */

import type {
  ServiceInstance,
  MarketplaceListing,
  VerificationReport,
  VerifyOpts,
} from '../service.js'
import { behaviorChanged, snapshot, snapshotBehavior } from './reverify-policy.js'

// ============================================================================
// State enum
// ============================================================================

/**
 * The five states a Service may occupy on the mint side. See module-level
 * doc for the transition diagram.
 */
export type ServiceLifecycleState = 'draft' | 'verified' | 'published' | 'retired' | 'discarded'

// ============================================================================
// Errors
// ============================================================================

/**
 * Error class for invalid lifecycle transitions on the publish path.
 *
 * - `code: 'NOT_FOUND'`  — the serviceId is not registered in the lifecycle
 *                          (the service was never `Service.define()`d, or its
 *                          registry entry was evicted).
 * - `code: 'UNVERIFIED'` — `Service.publish()` was called before
 *                          `Service.verify()` produced a VerificationReport
 *                          (per v3 §11 re-verify policy).
 */
export class ServicePublishError extends Error {
  readonly code: 'UNVERIFIED' | 'NOT_FOUND'

  constructor(opts: { code: 'UNVERIFIED' | 'NOT_FOUND'; serviceId: string; message?: string }) {
    super(opts.message ?? `ServicePublishError(${opts.code}): ${opts.serviceId}`)
    this.name = 'ServicePublishError'
    this.code = opts.code
  }
}

// ============================================================================
// Internal registry entry
// ============================================================================

/**
 * Per-service registry entry. Holds the current state, the materialised
 * `ServiceInstance`, and (when relevant) the latest `VerificationReport` and
 * `MarketplaceListing`.
 */
interface ServiceLifecycleEntry {
  state: ServiceLifecycleState
  service: ServiceInstance<unknown, unknown>
  verificationReport?: VerificationReport
  verifiedBehavior?: readonly unknown[]
  publishing?: boolean
  marketplaceListing?: MarketplaceListing
  retiredAt?: string
  retiredReason?: string
  discardedAt?: string
  discardedReason?: string
}

const registry = new Map<string, ServiceLifecycleEntry>()

// Every lifecycle writer uses this guard, including re-registration on load.
function mutableEntry(serviceId: string): ServiceLifecycleEntry | undefined {
  const entry = registry.get(serviceId)
  if (entry?.publishing) {
    throw new ServicePublishError({
      code: 'UNVERIFIED',
      serviceId,
      message: `Service is already publishing (${serviceId}).`,
    })
  }
  return entry
}

// Each registration binds fresh methods. A copy with edited listing text
// retains those methods, while an older revision with the same ID does not.
function registeredEntry(service: Pick<ServiceInstance<unknown, unknown>, '$id' | 'verify'>) {
  const { $id, verify } = service
  const entry = mutableEntry($id)
  if (!entry || entry.service.verify !== verify) {
    throw new ServicePublishError({ code: 'NOT_FOUND', serviceId: $id })
  }
  return entry
}

/**
 * Revoke any previous success before running a fixture. Only the latest
 * attempt on this registration may certify it. A late result cannot revive
 * a retired service or supersede a newer failed attempt.
 */
export function beginVerification<TIn, TOut>(
  service: ServiceInstance<TIn, TOut>,
  options?: VerifyOpts
) {
  const entry = registeredEntry(service)
  const serviceId = entry.service.$id
  if (entry.state !== 'draft' && entry.state !== 'verified') {
    throw new ServicePublishError({
      code: 'UNVERIFIED',
      serviceId,
      message: `Cannot verify a ${entry.state} service (${serviceId}).`,
    })
  }
  // Reserve a fresh draft before a fixture getter can throw or start a newer
  // attempt. Keep the original registration even when verifying an edited copy.
  const draft: ServiceLifecycleEntry = { state: 'draft', service: entry.service }
  registry.set(serviceId, draft)

  // Copy both together so shared predicates still run only once.
  const attempt = snapshot({ service, options })
  const behavior = snapshotBehavior(attempt.service as ServiceInstance<unknown, unknown>)

  const finishVerification = (report: VerificationReport) => {
    if (registry.get(serviceId) !== draft || draft.state !== 'draft') return
    draft.verifiedBehavior = behavior
    draft.verificationReport = snapshot(report)
    ServiceLifecycle.markVerified(serviceId, report)
  }
  return { ...attempt, finishVerification }
}

/** Rehydrate a matched listing and runtime unit without certifying a draft. */
export function restorePublished(
  service: ServiceInstance<unknown, unknown>,
  listing: MarketplaceListing,
  report: VerificationReport
): void {
  mutableEntry(service.$id)
  registry.set(service.$id, {
    state: 'published',
    service,
    marketplaceListing: snapshot(listing),
    verificationReport: snapshot(report),
  })
}

/**
 * Reserve the verified registration across both repository writes. Release
 * in a finally block so a failed write leaves the service eligible for retry.
 */
export function beginPublication(service: ServiceInstance<unknown, unknown>, force = false) {
  const serviceId = service.$id
  const entry = registeredEntry(service)
  if (entry.state !== 'verified' || !entry.verificationReport?.passed || !entry.verifiedBehavior) {
    throw new ServicePublishError({ code: 'UNVERIFIED', serviceId })
  }
  if (!force && behaviorChanged(entry.verifiedBehavior, service)) {
    throw new ServicePublishError({
      code: 'UNVERIFIED',
      serviceId,
      message: `Service behavior changed. Re-run Service.verify() (${serviceId}).`,
    })
  }
  entry.publishing = true
  return {
    report: entry.verificationReport,
    release() {
      delete entry.publishing
    },
  }
}

/**
 * Keep a local publication and a recovery of the same service apart. A service
 * published by another process has no local registration to reserve.
 */
export function beginRecovery(serviceId: string): () => void {
  const entry = mutableEntry(serviceId)
  if (entry) entry.publishing = true
  return () => {
    if (entry) delete entry.publishing
  }
}

// ============================================================================
// FSM API — `ServiceLifecycle` namespace
// ============================================================================

/**
 * Mint-side lifecycle FSM. Verification records belong to the attempt that
 * ran the fixtures. A loaded listing restores its own published registration.
 */
export const ServiceLifecycle = {
  /**
   * Register a freshly-defined Service in the `draft` state. Called by
   * `Service.define()` immediately after the spec is normalised.
   *
   * Re-registering the same `$id` is treated as an idempotent overwrite — the
   * common case is hot-reload during development. An active publication
   * blocks re-registration until its writes finish.
   */
  draft(svc: ServiceInstance<unknown, unknown>): void {
    mutableEntry(svc.$id)
    registry.set(svc.$id, { state: 'draft', service: svc })
  },

  /**
   * Confirm the report recorded by this registration's latest successful
   * verification. Repeating the call cannot replace the stored evidence.
   */
  markVerified(serviceId: string, report: VerificationReport): void {
    const entry = mutableEntry(serviceId)
    if (!entry) throw new ServicePublishError({ code: 'NOT_FOUND', serviceId })
    if (
      !report.passed ||
      report.serviceRef !== serviceId ||
      !entry.verificationReport?.passed ||
      entry.verificationReport.$id !== report.$id ||
      (entry.state !== 'draft' && entry.state !== 'verified')
    ) {
      throw new ServicePublishError({ code: 'UNVERIFIED', serviceId })
    }
    entry.state = 'verified'
  },

  /**
   * Mark a Service as `published`, attaching the resulting
   * {@link MarketplaceListing}. Throws `ServicePublishError({code:'UNVERIFIED'})`
   * unless the Service is currently in `verified` state — see
   * {@link canPublish}.
   */
  markPublished(serviceId: string, listing: MarketplaceListing): void {
    const entry = mutableEntry(serviceId)
    if (!entry) throw new ServicePublishError({ code: 'NOT_FOUND', serviceId })
    if (entry.state !== 'verified') {
      throw new ServicePublishError({ code: 'UNVERIFIED', serviceId })
    }
    entry.state = 'published'
    entry.marketplaceListing = listing
  },

  /**
   * Mark a Service as `retired`. Pending invocations drain per the existing
   * SLA; no new invocations are accepted.
   *
   * Calling `markRetired` on an unknown serviceId is a no-op — retirement is
   * eventually-consistent and the registry entry may already have been
   * evicted by other paths.
   */
  markRetired(serviceId: string, reason?: string): void {
    const entry = mutableEntry(serviceId)
    if (!entry) return
    entry.state = 'retired'
    entry.retiredAt = new Date().toISOString()
    if (reason !== undefined) entry.retiredReason = reason
  },

  /**
   * Mark a Service as `discarded` — terminal failure path. Distinct from
   * `retired` in that discarded Services were never published or were
   * explicitly dropped before any invocations occurred.
   */
  markDiscarded(serviceId: string, reason?: string): void {
    const entry = mutableEntry(serviceId)
    if (!entry) return
    entry.state = 'discarded'
    entry.discardedAt = new Date().toISOString()
    if (reason !== undefined) entry.discardedReason = reason
  },

  /**
   * Look up the current state of a Service. Returns `undefined` when the
   * Service is unknown to the registry (never registered, or evicted).
   */
  getState(serviceId: string): ServiceLifecycleState | undefined {
    return registry.get(serviceId)?.state
  },

  /**
   * Reports lifecycle eligibility. Publication also checks for behavioral drift.
   */
  canPublish(serviceId: string): boolean {
    const entry = registry.get(serviceId)
    return entry?.state === 'verified' && !entry.publishing
  },

  /**
   * Retrieve the latest {@link VerificationReport} for a Service, if one has
   * been produced.
   */
  getVerificationReport(serviceId: string): VerificationReport | undefined {
    return snapshot(registry.get(serviceId)?.verificationReport)
  },

  /**
   * Retrieve the latest {@link MarketplaceListing} for a Service, if one has
   * been produced.
   */
  getMarketplaceListing(serviceId: string): MarketplaceListing | undefined {
    return snapshot(registry.get(serviceId)?.marketplaceListing)
  },

  /**
   * Retrieve the registered ServiceInstance, or `undefined` for unknown IDs.
   */
  getService(serviceId: string): ServiceInstance<unknown, unknown> | undefined {
    return registry.get(serviceId)?.service
  },

  /**
   * Test seam: clear the in-process registry. Production code never calls
   * this; tests use it to isolate state between cases.
   */
  __resetForTests(): void {
    registry.clear()
  },
}
