/**
 * Make the caller's selected database available as $.db. Resolution, grants and
 * the lifetime of the instance stay with the caller. No provider is installed.
 */
export function databaseContext<DB extends object>(db: DB) {
  if (!db || (typeof db !== 'object' && typeof db !== 'function')) {
    throw new TypeError('databaseContext requires a database instance')
  }
  return { id: 'ai-database', members: { db } } as const
}
