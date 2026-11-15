/**
 * observation.ts — the append-only Action ledger (stack-q9g.8.2 convergence).
 *
 * This module realizes the convergence between the two previously-unreconciled
 * event abstractions:
 *
 *   - `digital-objects.Action` — the SVO/graph-edge/audit record (mutable,
 *     status-bearing) that the agentic-economy ledger is built on. UNCHANGED.
 *   - `@org.ai/types.Event`   — the served 5W+H projection.
 *
 * The bridge is realized in two pieces, both purely additive:
 *
 *   1. `actionToEvent()` — projects a stored `Action` observation into the
 *      canonical served `Event` (Action is the stored record, Event is its
 *      projection — the exact relationship the events.do facade realizes over
 *      the epcis.dev spine).
 *
 *   2. `MemoryObservationLog` — a reference APPEND-ONLY writer over the
 *      `ObservationLog` port: immutable, tenant-keyed (`ns` required), two-clock
 *      (`eventTime` vs `recordTime`), typed payload (`Observation<T>`), and a
 *      RESOLVED, graded `who` (via an injected `WhoResolver` port). It has no
 *      update / delete / status-mutation path.
 *
 * The `WhoResolver` port itself lives in `@org.ai/types` (the canonical
 * vocabulary home). `assertedWhoResolver` is the default impl reachable today:
 * a null actor grades `anonymous`, any asserted actor grades `claimed`. The
 * `attested`/`hardware-attested` grades become reachable when the id.org.ai
 * resolver integration lands (stack-l7h.4) — swap in that resolver, no surface
 * change.
 */

import type { Event, ResolvedWho, WhoResolver } from '@org.ai/types'
import type {
  Action,
  Observation,
  ObservationInput,
  ObservationLog,
  ObservationQuery,
} from './types.js'
import { ActionStatus } from './types.js'

function generateId(): string {
  return crypto.randomUUID()
}

/**
 * The default WhoResolver reachable today (stack-l7h.4 not yet landed):
 * a null/undefined actor grades `anonymous`; any asserted actor grades
 * `claimed`. Never promotes to `attested` — that requires the id.org.ai port.
 */
export const assertedWhoResolver: WhoResolver = {
  async resolve(actor: string | undefined): Promise<ResolvedWho> {
    if (!actor) return { id: '', grade: 'anonymous' }
    return { id: actor, grade: 'claimed' }
  },
}

/**
 * Project a stored `Action` observation into the canonical served
 * `@org.ai/types.Event`. Total and lossless for the 5W+H fields; the two-clock
 * `eventTime`/`recordTime` map onto `when.eventTime`/`when.recordedAt`, and the
 * resolved `who` (grade + warrantor) is carried onto `EventWho`.
 *
 * `who` on an Action may be absent (a classic `perform()` Action never resolved
 * one); in that case the projection falls back to the raw `subject` ref graded
 * `claimed`, or `anonymous` when there is no actor at all — matching the
 * events.do grading law.
 */
export function actionToEvent<T = Record<string, unknown>>(
  action: Action<T>,
  $type = 'https://schema.org.ai/Event'
): Event {
  const resolved: ResolvedWho =
    action.who ??
    (action.subject
      ? { id: action.subject, grade: 'claimed' }
      : { id: '', grade: 'anonymous' })

  const eventTime = action.eventTime ?? action.createdAt
  const recordedAt = action.recordTime ?? action.createdAt

  const event: Event = {
    $id: action.id,
    $type,
    what: {
      action: action.verb,
      verb: action.verb,
      ...(action.subject !== undefined ? { subject: action.subject } : {}),
      ...(action.object !== undefined ? { object: action.object } : {}),
    },
    who: {
      id: resolved.id,
      // The stored ledger does not distinguish user/system/agent/service; the
      // served projection defaults to `system` and carries the real signal —
      // the attestation grade — alongside it.
      type: 'system',
      grade: resolved.grade,
      ...(resolved.warrantedBy !== undefined ? { warrantedBy: resolved.warrantedBy } : {}),
    },
    when: {
      timestamp: eventTime,
      eventTime,
      recordedAt,
    },
  }

  const ns = action.where?.ns ?? action.ns
  if (ns !== undefined || action.where?.url !== undefined || action.where?.location !== undefined) {
    event.where = {
      ...(ns !== undefined ? { ns } : {}),
      ...(action.where?.url !== undefined ? { url: action.where.url } : {}),
      ...(action.where?.location !== undefined ? { location: action.where.location } : {}),
    }
  }

  const cause = action.why?.cause ?? (action.roles?.cause as string | undefined)
  if (action.why?.reason !== undefined || cause !== undefined || action.why?.trigger !== undefined) {
    event.why = {
      ...(action.why?.reason !== undefined ? { reason: action.why.reason } : {}),
      ...(action.why?.trigger !== undefined ? { trigger: action.why.trigger } : {}),
      ...(cause !== undefined ? { parent: cause } : {}),
    }
  }

  if (action.how !== undefined) {
    event.how = {
      ...(action.how.method !== undefined ? { method: action.how.method } : {}),
      ...(action.how.tool !== undefined ? { tool: action.how.tool } : {}),
      ...(action.how.details !== undefined ? { details: action.how.details } : {}),
    }
  }

  return event
}

/**
 * Raised when an `append` would overwrite an existing observation id with
 * different content. Append-only logs never overwrite.
 */
export class ObservationConflictError extends Error {
  constructor(public readonly id: string) {
    super(`Observation ${id} already exists with different content (append-only)`)
    this.name = 'ObservationConflictError'
  }
}

function contentKey(o: Observation): string {
  // Cheap structural identity over the stamped record minus the id, used to
  // make same-id re-append a benign no-op but reject genuine collisions.
  return JSON.stringify({
    verb: o.verb,
    ns: o.ns,
    subject: o.subject ?? null,
    object: o.object ?? null,
    eventTime: o.eventTime.getTime(),
    who: o.who,
    data: o.data ?? null,
  })
}

/**
 * MemoryObservationLog — reference APPEND-ONLY implementation of the
 * `ObservationLog` port. Immutable, tenant-keyed, two-clock, resolved-who. No
 * update / delete / status-mutation member exists on this surface.
 */
export class MemoryObservationLog implements ObservationLog {
  private readonly store = new Map<string, Observation>()
  private readonly keys = new Map<string, string>()
  private readonly resolver: WhoResolver

  constructor(resolver: WhoResolver = assertedWhoResolver) {
    this.resolver = resolver
  }

  async append<T = Record<string, unknown>>(input: ObservationInput<T>): Promise<Observation<T>> {
    if (!input.ns) {
      throw new Error('ObservationLog.append: `ns` is required (nothing lands tenant-less)')
    }

    const recordTime = new Date()
    const eventTime = input.eventTime ?? recordTime
    const who = await this.resolver.resolve(input.who)
    const id = generateId()

    const where =
      input.where ?? (input.ns ? ({ ns: input.ns } as const) : undefined)

    const observation: Observation<T> = {
      id,
      verb: input.verb,
      ns: input.ns,
      status: ActionStatus.COMPLETED,
      // Two clocks. `createdAt` is kept equal to `recordTime` so classic Action
      // consumers (which read `createdAt`) see the record time.
      createdAt: recordTime,
      completedAt: recordTime,
      eventTime,
      recordTime,
      who,
      ...(input.subject !== undefined ? { subject: input.subject } : {}),
      ...(input.object !== undefined ? { object: input.object } : {}),
      ...(input.roles !== undefined ? { roles: input.roles } : {}),
      ...(input.data !== undefined ? { data: input.data } : {}),
      ...(where !== undefined ? { where } : {}),
      ...(input.why !== undefined ? { why: input.why } : {}),
      ...(input.how !== undefined ? { how: input.how } : {}),
    }

    this.store.set(id, observation as Observation)
    this.keys.set(id, contentKey(observation as Observation))
    return observation
  }

  async getObservation<T = Record<string, unknown>>(id: string): Promise<Observation<T> | null> {
    return (this.store.get(id) as Observation<T>) ?? null
  }

  async listObservations<T = Record<string, unknown>>(
    query: ObservationQuery
  ): Promise<Observation<T>[]> {
    if (!query.ns) {
      throw new Error('ObservationLog.listObservations: `ns` is required')
    }
    let results = Array.from(this.store.values()).filter((o) => o.ns === query.ns)
    if (query.verb) results = results.filter((o) => o.verb === query.verb)
    if (query.subject) results = results.filter((o) => o.subject === query.subject)
    if (query.object) results = results.filter((o) => o.object === query.object)
    if (query.since) results = results.filter((o) => o.eventTime >= query.since!)
    if (query.until) results = results.filter((o) => o.eventTime <= query.until!)
    results.sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime())
    if (query.limit !== undefined) results = results.slice(0, query.limit)
    return results as Observation<T>[]
  }

  /**
   * Idempotent re-append of an ALREADY-STAMPED observation (e.g. a replay). A
   * same-id same-content call is a benign no-op; a same-id different-content
   * call throws. This is the append-only invariant the events.do `EventStore`
   * port mandates. NOT part of the caller-facing `ObservationLog` port.
   */
  reappend(observation: Observation): void {
    const existingKey = this.keys.get(observation.id)
    const key = contentKey(observation)
    if (existingKey !== undefined) {
      if (existingKey !== key) throw new ObservationConflictError(observation.id)
      return
    }
    this.store.set(observation.id, observation)
    this.keys.set(observation.id, key)
  }

  /** Test/inspection helper: total appended count. */
  get size(): number {
    return this.store.size
  }
}
