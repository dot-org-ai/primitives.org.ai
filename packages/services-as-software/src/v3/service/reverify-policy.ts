/**
 * ADR-0006 classifies the fields that affect execution. Both the public
 * classifier and the publish gate compare the same projection. Copy, pricing,
 * presentation hints and lineage stay outside it.
 *
 * @packageDocumentation
 */

import type { ServiceInstance } from '../service.js'

export const BEHAVIORAL_FIELDS: readonly string[] = Object.freeze([
  'binding.cascade',
  'binding.toolPermissions',
  'schema.input',
  'schema.output',
  'outputContract.input.schema',
  'outputContract.output.schema',
  'evaluators.personas',
  'outcomeContract.predicate',
])

function behavioralFields(service: ServiceInstance<unknown, unknown>): unknown[] {
  return BEHAVIORAL_FIELDS.map((path) => {
    let value: unknown = service
    for (const part of path.split('.')) {
      if (value === null || typeof value !== 'object') return undefined
      value = (value as Record<string, unknown>)[part]
    }
    return value
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * Copy mutable data, including each cascade step's oversight. Executable
 * handlers and class-based validators are opaque and compared by identity.
 * Preserve aliases, e.g. a fixture that repeats the contract's predicate.
 */
export function snapshot<T>(value: T): T {
  const seen = new WeakMap<object, unknown>()
  function copy(item: unknown): unknown {
    if (!Array.isArray(item) && !isRecord(item)) return item
    if (seen.has(item)) return seen.get(item)
    if (Array.isArray(item)) {
      const result: unknown[] = []
      seen.set(item, result)
      for (const element of item) result.push(copy(element))
      return result
    }
    const result = { ...item }
    seen.set(item, result)
    for (const key of Object.keys(result)) result[key] = copy(result[key])
    return result
  }
  return copy(value) as T
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]))
  }
  if (!isRecord(a) || !isRecord(b)) return false

  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
  )
}

/** Capture the behavioral fields before invoking any user code. */
export function snapshotBehavior(service: ServiceInstance<unknown, unknown>): readonly unknown[] {
  return snapshot(behavioralFields(service))
}

export function behaviorChanged(
  verified: readonly unknown[],
  current: ServiceInstance<unknown, unknown>
): boolean {
  return !deepEqual(verified, behavioralFields(current))
}

/** Return true when a change invalidates the prior verification under ADR-0006. */
export function requiresReverify(
  prevVerifiedSpec: ServiceInstance<unknown, unknown>,
  currentSpec: ServiceInstance<unknown, unknown>
): boolean {
  return behaviorChanged(behavioralFields(prevVerifiedSpec), currentSpec)
}
