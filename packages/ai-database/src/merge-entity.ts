/**
 * The merge that `DBProvider.update()` promises, for providers that do it in JavaScript.
 *
 * @packageDocumentation
 */

/** Merge `changes` into `existing`. A field set to `undefined` is removed; `null` is a value. */
export function mergeEntity(
  existing: Record<string, unknown>,
  changes: Record<string, unknown>
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries({ ...existing, ...changes }).filter(([, value]) => value !== undefined)
  )
}

/** As mergeEntity, with the timestamps in the record: createdAt stays and updatedAt moves on */
export function updateEntity(
  existing: Record<string, unknown>,
  { createdAt: _ignored, ...changes }: Record<string, unknown>,
  now = new Date()
): Record<string, unknown> {
  return { ...mergeEntity(existing, changes), updatedAt: now.toISOString() }
}
