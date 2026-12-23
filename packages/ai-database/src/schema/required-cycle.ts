import { ValidationError } from '../errors.js'
import type { ParsedSchema } from '../types.js'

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
    for (const [name, field] of schema.entities.get(current)?.fields ?? []) {
      const required =
        field.operator === '->' &&
        field.direction === 'forward' &&
        !field.isArray &&
        !field.isOptional
      if (!required || !field.relatedType || given[name] != null) continue
      path.push({ type: current, field: name })
      follow(field.relatedType, {})
      path.pop()
    }
    checked.add(current)
  }
  follow(type, supplied)
}
