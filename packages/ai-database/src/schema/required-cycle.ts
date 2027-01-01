import { ValidationError } from '../errors.js'
import type { ParsedSchema } from '../types.js'

/** The fields that a new record of `type` needs another new record for, with the type of that one */
function requiredReferences(
  type: string,
  schema: ParsedSchema,
  given: Record<string, unknown>
): Array<[name: string, relatedType: string]> {
  return [...(schema.entities.get(type)?.fields ?? [])].flatMap(([name, field]) => {
    const required =
      field.operator === '->' &&
      field.direction === 'forward' &&
      !field.isArray &&
      !field.isOptional
    return required && field.relatedType && given[name] == null ? [[name, field.relatedType]] : []
  })
}

/**
 * How many records have to be generated for one of `type`, itself included. Without a cycle, which
 * {@link refuseRequiredCycle} refuses.
 */
export function countRequired(
  type: string,
  schema: ParsedSchema,
  supplied: Record<string, unknown> = {}
): number {
  const counts = new Map<string, number>()
  const count = (current: string, given: Record<string, unknown>): number =>
    requiredReferences(current, schema, given).reduce((sum, [, related]) => {
      if (!counts.has(related)) counts.set(related, count(related, {}))
      return sum + counts.get(related)!
    }, 1)
  return count(type, supplied)
}

/**
 * Refuse to generate a record of `type` if its required `->` references lead back to a type on the
 * way. Each record would need another one, without end. An optional or a list reference ends the
 * way, because neither has to be generated.
 *
 * @param supplied - The fields that the caller gave for the first record
 */
export function refuseRequiredCycle(
  type: string,
  schema: ParsedSchema,
  supplied: Record<string, unknown> = {}
): void {
  const path: Array<{ type: string; field: string }> = []
  const checked = new Set<string>()

  const follow = (current: string, given: Record<string, unknown>) => {
    const start = path.findIndex((step) => step.type === current)
    if (start >= 0) {
      const cycle = path.slice(start)
      const names = [...cycle.map((step) => `${step.type}.${step.field}`), current].join(' -> ')
      throw new ValidationError(
        `the required references ${names} form a cycle, so a record would need another one ` +
          `without end. Pass an existing record, or make one of the references optional`,
        cycle[0]!.type,
        cycle[0]!.field
      )
    }
    if (checked.has(current)) return
    for (const [name, relatedType] of requiredReferences(current, schema, given)) {
      path.push({ type: current, field: name })
      follow(relatedType, {})
      path.pop()
    }
    checked.add(current)
  }
  follow(type, supplied)
}
