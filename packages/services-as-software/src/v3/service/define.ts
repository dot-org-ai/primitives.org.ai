/**
 * `Service.define()` — the primary mint factory (v3 §5).
 *
 * @packageDocumentation
 */

import type { FunctionRef, HumanFunctionRef } from 'digital-tools'

import { validateTriggers } from '../binding.js'
import { reviewWindow } from '../invoke/dispute.js'
import { createInvocationHandle } from '../invoke/runtime.js'
import type { ServiceSpec } from '../service-spec.js'
import type { ServiceInstance } from '../service.js'
import { archetypes } from '../archetype/registry.js'
import type { ServiceArchetype } from '../archetype/registry.js'

import { ServiceLifecycle, ServicePublishError } from './lifecycle.js'
import { mintServiceId } from './mint-id.js'
import { expandDoSugar, type ServiceSpecWithDoSugar } from './expand-do-sugar.js'
import { verifyService } from './verify.js'
import { publishService } from './publish.js'

// ============================================================================
// Validation helpers
// ============================================================================

/**
 * Allowed FunctionRef discriminator values. Mirrors `digital-tools`'
 * `FunctionKind` union without re-importing it (avoid layer churn here).
 */
const VALID_FUNCTION_KINDS = new Set(['code', 'generative', 'agentic', 'human'])

function isHumanFunctionRef(fn: FunctionRef): fn is HumanFunctionRef {
  return fn.kind === 'human'
}

/**
 * Validate the cascade: every {@link FunctionRef} must declare a recognised
 * `kind`, and every {@link HumanFunctionRef} must declare both
 * `rationale` and `expirationPolicy` (book ch.6 enforcement at runtime; the
 * compile-time enforcement already exists via the discriminated union).
 *
 * Throws `Error` with an actionable message on the first failure.
 */
function validateCascade(cascade: FunctionRef[], serviceName: string): void {
  if (cascade.length === 0) {
    throw new Error(
      `Service.define(${JSON.stringify(serviceName)}): binding.cascade is empty. ` +
        `At least one FunctionRef is required.`
    )
  }

  for (let i = 0; i < cascade.length; i++) {
    const fn = cascade[i]
    if (!fn) {
      throw new Error(
        `Service.define(${JSON.stringify(serviceName)}): binding.cascade[${i}] is undefined.`
      )
    }
    if (!VALID_FUNCTION_KINDS.has(fn.kind)) {
      throw new Error(
        `Service.define(${JSON.stringify(serviceName)}): binding.cascade[${i}] has invalid kind ` +
          `${JSON.stringify(fn.kind)}; expected one of ${[...VALID_FUNCTION_KINDS].join(', ')}.`
      )
    }
    if (isHumanFunctionRef(fn)) {
      if (!fn.rationale) {
        throw new Error(
          `Service.define(${JSON.stringify(serviceName)}): Human FunctionRef ` +
            `${JSON.stringify(fn.name)} must declare a 'rationale' (book ch.6 enforcement).`
        )
      }
      if (!fn.expirationPolicy) {
        throw new Error(
          `Service.define(${JSON.stringify(serviceName)}): Human FunctionRef ` +
            `${JSON.stringify(fn.name)} must declare an 'expirationPolicy' (book ch.6 enforcement).`
        )
      }
    }
  }
}

// ============================================================================
// Archetype default merging
// ============================================================================

/**
 * Merge archetype defaults into a spec. Defaults LOSE to anything explicitly
 * set on the spec. Today the merge is shallow on the small handful of fields
 * archetypes contribute (oversight defaults, evaluator persona hints, cost
 * estimate). Deep merging on UI shape overrides lands when the UI shapes
 * agent ships its types.
 */
function applyArchetypeDefaults<TIn, TOut>(
  spec: ServiceSpec<TIn, TOut>,
  archetype: ServiceArchetype | undefined
): ServiceSpec<TIn, TOut> {
  if (!archetype) return spec

  // Only apply oversight default if not already set on spec.
  // (UI shape, evaluator, and cost defaults wire through round 5+ when the
  // UI shapes agent + EvaluatorPanel runtime land — the spec's archetype
  // ref is the durable carrier; these are presentation-time defaults.)
  if (spec.oversight !== undefined) return spec

  return {
    ...spec,
    oversight: {
      mode: archetype.defaultOversight.defaultMode,
    },
  }
}

// ============================================================================
// Build the readonly ServiceInstance value
// ============================================================================

/**
 * Bind invocation to this revision even when another listing for the same
 * service is loaded. Only the current registration may change lifecycle state.
 */
export function buildServiceInstance<TIn, TOut>(
  spec: ServiceSpec<TIn, TOut>,
  id: string
): ServiceInstance<TIn, TOut> {
  // Object literal carries `exactOptionalPropertyTypes` semantics — only set
  // optional fields that are actually present on the spec, never `undefined`.
  const instance: ServiceInstance<TIn, TOut> = {
    $id: id,
    $type: 'Service' as const,
    name: spec.name,
    promise: spec.promise,
    ...(spec.description !== undefined && { description: spec.description }),
    audience: spec.audience,
    archetype: spec.archetype,
    schema: spec.schema,
    binding: spec.binding,
    ...(spec.outputContract !== undefined && { outputContract: spec.outputContract }),
    ...(spec.evaluators !== undefined && { evaluators: spec.evaluators }),
    ...(spec.outcomeContract !== undefined && { outcomeContract: spec.outcomeContract }),
    ...(spec.pricing !== undefined && { pricing: spec.pricing }),
    ...(spec.refundContract !== undefined && { refundContract: spec.refundContract }),
    ...(spec.authorityBoundary !== undefined && { authorityBoundary: spec.authorityBoundary }),
    ...(spec.costModel !== undefined && { costModel: spec.costModel }),
    ...(spec.reward !== undefined && { reward: spec.reward }),
    ...(spec.oversight !== undefined && { oversight: spec.oversight }),
    ...(spec.lineage !== undefined && { lineage: spec.lineage }),
    ...(spec.catalog !== undefined && { catalog: spec.catalog }),
    ...(spec.order !== undefined && { order: spec.order }),
    ...(spec.onboarding !== undefined && { onboarding: spec.onboarding }),
    ...(spec.delivery !== undefined && { delivery: spec.delivery }),
    ...(spec.portal !== undefined && { portal: spec.portal }),
    invoke(input, opts) {
      return createInvocationHandle(instance, input, opts)
    },
    verify(opts) {
      return verifyService(instance, opts)
    },
    publish(opts) {
      return publishService(instance, opts)
    },
    async retire(reason) {
      if (ServiceLifecycle.getService(id) !== instance) {
        throw new ServicePublishError({ code: 'NOT_FOUND', serviceId: id })
      }
      ServiceLifecycle.markRetired(id, reason)
    },
  }

  return Object.freeze(instance)
}

// ============================================================================
// Public API: define
// ============================================================================

/**
 * Mint a {@link ServiceInstance} from a {@link ServiceSpec}.
 *
 * Pipeline:
 *   1. {@link expandDoSugar} — lower Tier-0 `do:` to canonical schema + binding
 *   2. validate the cascade (kinds + Human rationale/expirationPolicy)
 *   3. resolve archetype + merge defaults (defaults lose to explicit fields)
 *   4. {@link mintServiceId} — derive deterministic `$id`
 *   5. construct the readonly {@link ServiceInstance} with bound methods
 *   6. {@link ServiceLifecycle.draft} — register in mint FSM
 */
export function define<TIn, TOut>(
  spec: ServiceSpecWithDoSugar<TIn, TOut> | ServiceSpec<TIn, TOut>
): ServiceInstance<TIn, TOut> {
  // 1. Lower Tier-0 sugar (no-op if `do:` is absent).
  const expanded = expandDoSugar<TIn, TOut>(spec as ServiceSpecWithDoSugar<TIn, TOut>)

  // 2. Validate cascade kinds + Human FunctionRef constraints.
  validateCascade(expanded.binding.cascade, expanded.name)

  // 2b. Validate `binding.triggers[].target` against in-cascade Function names
  //     plus the well-known out-of-cascade handoffs (csm-handoff,
  //     collections-handoff, human-agent, sdr-review, etc.). Triggers with
  //     `action !== 'route-to'` skip the target check.
  validateTriggers(expanded.binding.cascade, expanded.binding.triggers, expanded.name)

  // 2c. Reject a dispute review window outside the ADR-0008 limits.
  reviewWindow(expanded.oversight?.maxDwell?.ESCALATED_TO_HUMAN_REVIEW)

  // 3. Resolve archetype + merge defaults.
  const archetype = archetypes.get(expanded.archetype)
  const merged = applyArchetypeDefaults<TIn, TOut>(expanded, archetype)

  // 4. Mint stable `$id`. If the spec already has one (rare; explicit
  //    override path), respect it.
  const id = merged.$id ?? mintServiceId(merged as ServiceSpec<unknown, unknown>)

  // 5. Build the readonly ServiceInstance.
  const instance = buildServiceInstance<TIn, TOut>(merged, id)

  // 6. Register in the lifecycle FSM.
  ServiceLifecycle.draft(instance as ServiceInstance<unknown, unknown>)

  return instance
}
