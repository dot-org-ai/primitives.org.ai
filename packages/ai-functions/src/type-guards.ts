/**
 * Type Guards for AI Functions
 *
 * Shared type guard utilities used across AI packages.
 *
 * @packageDocumentation
 */

import { z, type ZodTypeAny } from 'zod'

/**
 * Check if value is a Zod schema
 *
 * Uses instanceof check against Zod's ZodType base class for type-safe detection.
 * Falls back to duck-typing for cross-realm compatibility.
 *
 * @example
 * ```ts
 * import { isZodSchema } from 'ai-functions'
 * import { z } from 'zod'
 *
 * const schema = z.object({ name: z.string() })
 * if (isZodSchema(schema)) {
 *   // TypeScript knows schema is ZodTypeAny
 *   schema.parse({ name: 'test' })
 * }
 * ```
 */
export function isZodSchema(value: unknown): value is ZodTypeAny {
  // Primary check: use instanceof for type-safe detection
  if (value instanceof z.ZodType) {
    return true
  }
  // Fallback for cross-realm compatibility: check for required Zod schema methods
  return (
    value !== null &&
    typeof value === 'object' &&
    'parse' in value &&
    typeof (value as Record<string, unknown>)['parse'] === 'function' &&
    'safeParse' in value &&
    typeof (value as Record<string, unknown>)['safeParse'] === 'function'
  )
}

/**
 * Exhaustive switch checking helper
 *
 * Use this function in the default case of switch statements on union types
 * to ensure compile-time exhaustiveness. If a new union member is added,
 * TypeScript will report an error at the assertNever call.
 *
 * @param x - Value that should be of type `never` if all cases are handled
 * @throws Error if called at runtime (indicates unhandled case)
 *
 * @example
 * ```ts
 * type Status = 'pending' | 'active' | 'completed'
 *
 * function handleStatus(status: Status): string {
 *   switch (status) {
 *     case 'pending':
 *       return 'Waiting...'
 *     case 'active':
 *       return 'In progress'
 *     case 'completed':
 *       return 'Done!'
 *     default:
 *       // TypeScript error if a case is missing
 *       return assertNever(status)
 *   }
 * }
 * ```
 */
export function assertNever(x: never): never {
  throw new Error(`Unexpected value: ${x}`)
}
