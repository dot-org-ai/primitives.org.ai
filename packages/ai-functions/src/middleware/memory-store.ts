/** The store in memory of the cache middlewares */

/** How many answers a store in memory keeps by default */
const DEFAULT_MAX_ENTRIES = 1000

/** A new entry removes those that expired, and the oldest one if there are more than `maxEntries` */
export class MemoryStore<T extends { createdAt: number }> {
  private readonly map: Map<string, T> = new Map()

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number = DEFAULT_MAX_ENTRIES
  ) {}

  get(key: string): T | undefined {
    return this.map.get(key)
  }

  set(key: string, value: T): void {
    // At the end, so that the entries stay in the order of their time
    this.map.delete(key)
    this.map.set(key, value)
    for (const [oldest, { createdAt }] of this.map) {
      if (Date.now() - createdAt <= this.ttlMs && this.map.size <= this.maxEntries) break
      this.map.delete(oldest)
    }
  }

  delete(key: string): void {
    this.map.delete(key)
  }
}
