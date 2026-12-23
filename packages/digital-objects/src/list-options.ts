import { ValidationError } from './errors.js'
import { DEFAULT_LIMIT, MAX_LIMIT, type ListOptions } from './types.js'

/** Calculate effective limit with safety bounds */
export function effectiveLimit(requestedLimit?: number): number {
  return Math.min(requestedLimit ?? DEFAULT_LIMIT, MAX_LIMIT)
}

/** A plain name, which NS can put into SQL */
const FIELD_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/

/**
 * Every provider refuses the same, so that code tested in memory also runs with NS.
 *
 * @throws ValidationError for an `orderBy` that is no name of a field, or a `limit` or `offset` that
 * is no whole number of at least 0. An infinite limit stands for the highest.
 */
export function validateListOptions({ orderBy, limit, offset }: ListOptions = {}): void {
  if (orderBy && !FIELD_NAME.test(orderBy)) {
    throw new ValidationError(`Invalid orderBy field: ${orderBy}`, [
      { field: 'orderBy', message: 'Expected a field name' },
    ])
  }
  const isWhole = (value: number | undefined) =>
    value === undefined || (Number.isInteger(value) && value >= 0)
  const refuse = (field: string, value: unknown) => {
    throw new ValidationError(`Invalid ${field}: ${String(value)}`, [
      { field, message: 'Expected a whole number, zero or more' },
    ])
  }
  if (!isWhole(limit) && limit !== Infinity) refuse('limit', limit)
  if (!isWhole(offset)) refuse('offset', offset)
}
