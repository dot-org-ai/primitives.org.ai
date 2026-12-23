/** The error of a request for a record that the service does not have */
export class NotFoundError extends Error {}

/** Reads a record, or `null` if the service does not have it. Every other error goes on. */
export async function orNull<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch (error) {
    if (error instanceof NotFoundError) return null
    throw error
  }
}

/** Changes a record: `true`, or `false` if the service does not have it. Every other error goes on. */
export async function ifFound(change: () => Promise<unknown>): Promise<boolean> {
  const done = await orNull(async () => {
    await change()
    return true
  })
  return done ?? false
}
