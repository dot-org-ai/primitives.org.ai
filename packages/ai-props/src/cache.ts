/**
 * Props caching for ai-props
 *
 * Provides in-memory caching for generated props to avoid
 * redundant AI calls with the same context.
 *
 * @packageDocumentation
 */

import { stableText } from 'ai-functions/stable-text'
import type { GeneratePropsOptions, PropsCache, PropsCacheEntry } from './types.js'

/**
 * Default cache TTL (5 minutes)
 */
export const DEFAULT_CACHE_TTL = 5 * 60 * 1000

/**
 * The model without another one in the options or in the configuration. The full ID, to avoid alias
 * resolution issues in bundled environments.
 */
export const DEFAULT_MODEL = 'anthropic/claude-sonnet-4.5'

/** What else changes the answer of the model, apart from the schema and the context */
export type PropsCacheKeyOptions = {
  [K in 'model' | 'system' | 'prompt']?: GeneratePropsOptions[K] | undefined
}

/**
 * Create a cache key from the schema, the context, and what else goes to the model
 *
 * It has the whole content, because a short hash can be the same for two users. A function or a Zod schema in
 * it is only equal to itself, so make it once, not for each call.
 *
 * Does not know of `configureAIProps()`: pass a model or a system prompt from there as well.
 */
export function createCacheKey(
  schema: unknown,
  context?: Record<string, unknown>,
  { model = DEFAULT_MODEL, system, prompt }: PropsCacheKeyOptions = {}
): string {
  return stableText([schema, context, model, system, prompt || undefined])
}

/** How many props a cache in memory keeps by default */
const DEFAULT_MAX_SIZE = 1000

/**
 * In-memory props cache implementation. A new entry removes those that expired, and the oldest one if there
 * are more than `maxSize`.
 */
export class MemoryPropsCache implements PropsCache {
  private cache = new Map<string, PropsCacheEntry>()
  private ttl: number
  private maxSize: number

  constructor(ttl: number = DEFAULT_CACHE_TTL, maxSize: number = DEFAULT_MAX_SIZE) {
    this.ttl = ttl
    this.maxSize = maxSize
  }

  /** Change how long it keeps props, also those that it has already */
  setTTL(ttl: number): void {
    this.ttl = ttl
  }

  get<T>(key: string): PropsCacheEntry<T> | undefined {
    const entry = this.cache.get(key)
    if (!entry) return undefined

    // Check if expired
    if (Date.now() - entry.timestamp > this.ttl) {
      this.cache.delete(key)
      return undefined
    }

    return entry as PropsCacheEntry<T>
  }

  set<T>(key: string, props: T): void {
    const now = Date.now()
    // At the end, so that the entries stay in the order of their time
    this.cache.delete(key)
    this.cache.set(key, { props, timestamp: now, key })
    for (const [oldest, { timestamp }] of this.cache) {
      if (now - timestamp <= this.ttl && this.cache.size <= this.maxSize) break
      this.cache.delete(oldest)
    }
  }

  delete(key: string): boolean {
    return this.cache.delete(key)
  }

  clear(): void {
    this.cache.clear()
  }

  get size(): number {
    return this.cache.size
  }

  /**
   * Remove expired entries
   */
  cleanup(): number {
    const now = Date.now()
    let removed = 0

    for (const [key, entry] of this.cache) {
      if (now - entry.timestamp > this.ttl) {
        this.cache.delete(key)
        removed++
      }
    }

    return removed
  }

  /**
   * Get all entries (for debugging)
   */
  entries(): IterableIterator<[string, PropsCacheEntry]> {
    return this.cache.entries()
  }
}

/**
 * Global default cache instance
 */
let defaultCache: MemoryPropsCache | null = null

/**
 * Get or create the default cache
 */
export function getDefaultCache(): MemoryPropsCache {
  if (!defaultCache) {
    defaultCache = new MemoryPropsCache()
  }
  return defaultCache
}

/**
 * Configure the default cache. This starts a new, empty one.
 *
 * `configureAIProps({ cacheTTL })` sets the same time as `ttl`: the last call counts.
 *
 * @param maxSize - How many props it keeps, 1000 by default
 */
export function configureCache(ttl: number, maxSize?: number): void {
  defaultCache = new MemoryPropsCache(ttl, maxSize)
}

/**
 * Clear the default cache
 */
export function clearCache(): void {
  if (defaultCache) {
    defaultCache.clear()
  }
}

/**
 * LRU (Least Recently Used) cache implementation
 * For scenarios where memory usage needs to be bounded
 */
export class LRUPropsCache implements PropsCache {
  private cache = new Map<string, PropsCacheEntry>()
  private maxSize: number
  private ttl: number

  constructor(maxSize: number = 100, ttl: number = DEFAULT_CACHE_TTL) {
    this.maxSize = maxSize
    this.ttl = ttl
  }

  get<T>(key: string): PropsCacheEntry<T> | undefined {
    const entry = this.cache.get(key)
    if (!entry) return undefined

    // Check if expired
    if (Date.now() - entry.timestamp > this.ttl) {
      this.cache.delete(key)
      return undefined
    }

    // Move to end (most recently used)
    this.cache.delete(key)
    this.cache.set(key, entry)

    return entry as PropsCacheEntry<T>
  }

  set<T>(key: string, props: T): void {
    // Remove oldest entries if at capacity
    while (this.cache.size >= this.maxSize) {
      const oldest = this.cache.keys().next().value
      if (oldest) {
        this.cache.delete(oldest)
      } else {
        break
      }
    }

    this.cache.set(key, {
      props,
      timestamp: Date.now(),
      key,
    })
  }

  delete(key: string): boolean {
    return this.cache.delete(key)
  }

  clear(): void {
    this.cache.clear()
  }

  get size(): number {
    return this.cache.size
  }
}
