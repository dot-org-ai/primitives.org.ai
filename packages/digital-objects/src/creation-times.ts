/**
 * Gives a record another creation time than the last deleted record with the same key.
 *
 * Undo of a create() deletes a record only if its creation time is still the one that create()
 * returned. Without this, a delete and a create in one millisecond would leave that time unchanged,
 * and undo would delete the record of the other caller. Use one instance for each store.
 */
export class CreationTimes {
  readonly #deleted = new Map<string, number>()
  /** The latest time in the map. Once the clock has passed it, no entry matters. */
  #latest = 0

  /** Milliseconds since the epoch: now, or just after the deleted record */
  next(key: string): number {
    const now = this.#now()
    return Math.max(now, (this.#deleted.get(key) ?? 0) + 1)
  }

  /** Call this when the record with `key`, created at `createdAt`, is deleted */
  deleted(key: string, createdAt: Date | string | number): void {
    const now = this.#now()
    const time = new Date(createdAt).getTime()
    if (!(time >= now)) return
    this.#deleted.set(key, time)
    this.#latest = Math.max(this.#latest, time)
  }

  #now(): number {
    const now = Date.now()
    if (now > this.#latest) this.#deleted.clear()
    return now
  }
}

/**
 * Give a store a clock whose dates never repeat, so that sorting records by their creation
 * time restores the order in which they were made. Use one clock for each store.
 */
export function ascendingDates(): () => Date {
  let last = 0
  return () => new Date((last = Math.max(Date.now(), last + 1)))
}
