/** The JSON of stored records, for answers over HTTP and for backups */

import { ValidationError } from './errors.js'

/** JSON.stringify() for data on its way to a store, with a clear error if it needs too much stack */
export function toJSON(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch (error) {
    if (!(error instanceof RangeError) || !error.message.includes('call stack')) throw error
    const message = 'The data is nested too deeply to be written as JSON'
    throw new ValidationError(message, [{ field: 'data', message }])
  }
}

/**
 * The JSON of one record, however deeply its data is nested.
 *
 * JSON.stringify() of V8 has a fast way without a limit on the levels, and falls back to one that
 * needs more stack for each level. A Date is enough for that, and so is a key like '1', anywhere in
 * the value. So convert the dates of the record first, and use a call for each record: what is
 * stored was written in one call, and can then be read in one, whatever else the answer holds.
 */
export function recordJSON(record: object | null): string {
  if (record === null) return 'null'
  const entries = Object.entries(record).map(([key, value]) => [
    key,
    value instanceof Date ? value.toJSON() : value,
  ])
  return JSON.stringify(Object.fromEntries(entries))
}

export const recordsJSON = (records: object[]): string => `[${records.map(recordJSON).join(',')}]`
