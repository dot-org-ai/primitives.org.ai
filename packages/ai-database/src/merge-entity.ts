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

/** The data of a new record of a batch. An import can say when its records were made. */
export function stampEntity(data: Record<string, unknown>, now: string): Record<string, unknown> {
  return { ...data, createdAt: data['createdAt'] ?? now, updatedAt: data['updatedAt'] ?? now }
}

/**
 * As mergeEntity, with the timestamps in the record: createdAt stays and updatedAt moves on. A
 * record without createdAt takes it from the changes.
 */
export function updateEntity(
  existing: Record<string, unknown>,
  changes: Record<string, unknown>,
  now = new Date()
): Record<string, unknown> {
  const createdAt = existing['createdAt'] ?? changes['createdAt']
  return {
    ...mergeEntity(existing, { ...changes, createdAt }),
    updatedAt: now.toISOString(),
  }
}
