/**
 * One spend ledger and response cache for every model call: embedding, judge
 * and generation.
 *
 * - {@link createSpendLedger}: a run's ceiling and its report. A call is
 *   reserved before it is made; one whose estimate would pass the ceiling is
 *   refused with {@link SpendLedgerExceeded}, the ledger marks itself stopped,
 *   and the report says what was spent, refused and cached, per kind and per
 *   model. In replay mode only cached answers may be used: every miss is
 *   counted with its estimate and refused with {@link ReplayMiss}, so the cost
 *   of a rerun is known before anything is paid.
 * - {@link cachedCall}: the engine every wrapper shares (judge, embedder,
 *   generateObject): cache first (free), then replay refusal, then the
 *   ceiling, then the call, then the record and the cache write. A cache entry
 *   may record the upstream inputs it rests on; {@link staleEntries} lists the
 *   entries whose recorded upstream no longer matches.
 * - Stores: {@link MemoryResponseCache}, and {@link JsonlResponseCache} (one
 *   line per answer, appended as it arrives; Node only, loaded lazily so the
 *   module stays importable in Workers). {@link jsonlSpendLog} appends one
 *   line per ledger entry.
 *
 * Dependency-free, so ai-functions (generateObject) and ai-database (the
 * embedding cache and the adjudicator) share it.
 *
 * @packageDocumentation
 */

// =============================================================================
// Ledger
// =============================================================================

/** What a call was for. Free-form beyond the three the packages make. */
export type SpendKind = 'embedding' | 'judge' | 'generate' | (string & {})

/** Tokens and cost of one call, as recorded. */
export interface SpendUsage {
  inputTokens: number
  outputTokens: number
  costUsd: number
}

/** One ledger line: a paid call, or a cached answer (`cached: true`, free). */
export interface SpendEntry extends SpendUsage {
  kind: SpendKind
  model: string
  cached?: boolean
  /** What the call was about (a proposal, a record id, a step name). */
  label?: string
  /** The cache key it was stored or found under. */
  key?: string
  /** ISO time it was recorded. */
  at?: string
}

/** Totals for one kind, one model, or the whole run. */
export interface SpendTotals {
  calls: number
  cachedAnswers: number
  refused: number
  inputTokens: number
  outputTokens: number
  usd: number
}

export interface SpendReport extends SpendTotals {
  maxUsd: number
  /** A call was refused for the ceiling: the run stopped spending. */
  stopped: boolean
  replay: boolean
  /** Replay mode: requests with no cached answer, and what they would have cost. */
  misses: number
  missEstimateUsd: number
  byKind: Record<string, SpendTotals>
  byModel: Record<string, SpendTotals>
}

/** Raised before a call that would take the run past its ceiling. */
export class SpendLedgerExceeded extends Error {
  constructor(
    readonly kind: SpendKind,
    readonly model: string,
    readonly estimateUsd: number,
    readonly spentUsd: number,
    readonly maxUsd: number
  ) {
    super(
      `spend ceiling: a ${kind} call to ${model} (~$${estimateUsd.toFixed(4)}) would pass ` +
        `$${maxUsd.toFixed(4)} (spent $${spentUsd.toFixed(4)})`
    )
    this.name = 'SpendLedgerExceeded'
  }
}

/** Raised in replay mode for a request with no cached answer. Nothing was called. */
export class ReplayMiss extends Error {
  constructor(readonly kind: SpendKind, readonly model: string, readonly estimateUsd: number) {
    super(`replay: no cached ${kind} answer from ${model} (~$${estimateUsd.toFixed(4)} to fetch)`)
    this.name = 'ReplayMiss'
  }
}

/** The ledger every wrapper charges. Satisfied by shape; {@link createSpendLedger} builds one. */
export interface SpendLedger {
  readonly maxUsd: number
  /** Replay mode: only cached answers may be used. */
  readonly replay: boolean
  /** Spent so far (USD). */
  spentUsd(): number
  /** Would a call estimated at `estimateUsd` stay within the ceiling? */
  allows(estimateUsd: number): boolean
  /** Throw {@link SpendLedgerExceeded} (and count the refusal) unless the call fits. */
  reserve(kind: SpendKind, model: string, estimateUsd: number): void
  /** Count a replay miss and throw {@link ReplayMiss}. */
  miss(kind: SpendKind, model: string, estimateUsd: number): never
  /** Record a paid call or a cached answer. */
  record(entry: SpendEntry): void
  report(): SpendReport
  /** The report as a few readable lines. */
  formatReport(): string
}

export interface SpendLedgerOptions {
  /** The run's ceiling in USD (default: no ceiling). */
  maxUsd?: number
  /** Replay mode: refuse every request that is not cached. */
  replay?: boolean
  /** Called with every entry as it is recorded (a spend log). */
  log?: (entry: SpendEntry) => void
  now?: () => string
}

const zero = (): SpendTotals => ({
  calls: 0,
  cachedAnswers: 0,
  refused: 0,
  inputTokens: 0,
  outputTokens: 0,
  usd: 0,
})

/** Create a run's spend ledger. */
export function createSpendLedger(options: SpendLedgerOptions = {}): SpendLedger {
  const maxUsd = options.maxUsd ?? Infinity
  const replay = options.replay ?? false
  const now = options.now ?? (() => new Date().toISOString())
  const total = zero()
  const byKind: Record<string, SpendTotals> = {}
  const byModel: Record<string, SpendTotals> = {}
  let stopped = false
  let misses = 0
  let missEstimateUsd = 0
  const each = (kind: string, model: string, f: (t: SpendTotals) => void) => {
    f(total)
    f((byKind[kind] ??= zero()))
    f((byModel[model] ??= zero()))
  }
  const allows = (usd: number) => total.usd + usd <= maxUsd + 1e-12

  const ledger: SpendLedger = {
    maxUsd,
    replay,
    spentUsd: () => total.usd,
    allows,
    reserve(kind, model, estimateUsd) {
      if (allows(estimateUsd)) return
      stopped = true
      each(kind, model, (t) => t.refused++)
      throw new SpendLedgerExceeded(kind, model, estimateUsd, total.usd, maxUsd)
    },
    miss(kind, model, estimateUsd) {
      misses++
      missEstimateUsd += estimateUsd
      throw new ReplayMiss(kind, model, estimateUsd)
    },
    record(entry) {
      const line: SpendEntry = { ...entry, at: entry.at ?? now() }
      each(entry.kind, entry.model, (t) => {
        if (entry.cached) {
          t.cachedAnswers++
          return
        }
        t.calls++
        t.inputTokens += entry.inputTokens
        t.outputTokens += entry.outputTokens
        t.usd += entry.costUsd
      })
      options.log?.(line)
    },
    report: () => ({
      ...total,
      maxUsd,
      stopped,
      replay,
      misses,
      missEstimateUsd,
      byKind: structuredClone(byKind),
      byModel: structuredClone(byModel),
    }),
    formatReport() {
      const r = ledger.report()
      const row = (name: string, t: SpendTotals) =>
        `${name}: ${t.calls} calls, ${t.cachedAnswers} cached, ${t.refused} refused, ` +
        `${t.inputTokens} in / ${t.outputTokens} out tokens, $${t.usd.toFixed(4)}`
      const lines = [
        `${row('total', r)} of $${Number.isFinite(maxUsd) ? maxUsd.toFixed(4) : 'unlimited'}` +
          (r.stopped ? ' (stopped at the ceiling)' : ''),
        ...Object.entries(r.byKind).map(([k, t]) => `  ${row(k, t)}`),
        ...Object.entries(r.byModel).map(([m, t]) => `  ${row(m, t)}`),
      ]
      if (r.replay) {
        lines.push(`  replay: ${r.misses} not cached, ~$${r.missEstimateUsd.toFixed(4)} to fetch`)
      }
      return lines.join('\n')
    },
  }
  return ledger
}

// =============================================================================
// Response cache
// =============================================================================

/** Inputs an answer rests on beyond its request (`{ verbs: <hash of verbs.tsv> }`). */
export type Upstream = Record<string, string>

/** One stored answer with what it rests on. */
export interface ResponseCacheEntry<T> {
  key: string
  value: T
  upstream?: Upstream
}

/** Where answers live (a Map in tests, a JSONL file in scripts, a KV in Workers). */
export interface ResponseCacheStore<T> {
  get(key: string): Promise<T | undefined> | T | undefined
  set(key: string, value: T, meta?: { upstream?: Upstream }): Promise<void> | void
  /** Every entry (optional; needed by {@link staleEntries}). */
  entries?(): Promise<Iterable<ResponseCacheEntry<T>>> | Iterable<ResponseCacheEntry<T>>
}

/** An in-memory {@link ResponseCacheStore}. */
export class MemoryResponseCache<T> implements ResponseCacheStore<T> {
  private readonly map = new Map<string, ResponseCacheEntry<T>>()
  get(key: string): T | undefined {
    return this.map.get(key)?.value
  }
  set(key: string, value: T, meta?: { upstream?: Upstream }): void {
    this.map.set(key, { key, value, ...(meta?.upstream ? { upstream: meta.upstream } : {}) })
  }
  entries(): Iterable<ResponseCacheEntry<T>> {
    return this.map.values()
  }
  get size(): number {
    return this.map.size
  }
}

/**
 * A file-backed {@link ResponseCacheStore}: one `{"key","value","upstream"}`
 * line per answer, appended as it arrives, so a killed run loses nothing it
 * paid for. A torn last line is skipped on load. Node only (loaded lazily).
 */
export class JsonlResponseCache<T> implements ResponseCacheStore<T> {
  private map: Map<string, ResponseCacheEntry<T>> | null = null
  private loading: Promise<Map<string, ResponseCacheEntry<T>>> | null = null
  private writes: Promise<void> = Promise.resolve()

  constructor(readonly path: string) {}

  private load(): Promise<Map<string, ResponseCacheEntry<T>>> {
    if (this.map) return Promise.resolve(this.map)
    this.loading ??= (async () => {
      const fs = await import('node:fs/promises')
      const map = new Map<string, ResponseCacheEntry<T>>()
      let text = ''
      try {
        text = await fs.readFile(this.path, 'utf8')
      } catch (err) {
        if ((err as { code?: string }).code !== 'ENOENT') throw err
      }
      for (const line of text.split('\n')) {
        if (!line.trim()) continue
        try {
          const row = JSON.parse(line) as ResponseCacheEntry<T>
          if (typeof row.key === 'string') map.set(row.key, row)
        } catch {
          // a torn line from an interrupted append: that answer is fetched again
        }
      }
      this.map = map
      return map
    })()
    return this.loading
  }

  async get(key: string): Promise<T | undefined> {
    return (await this.load()).get(key)?.value
  }

  async set(key: string, value: T, meta?: { upstream?: Upstream }): Promise<void> {
    const map = await this.load()
    const entry: ResponseCacheEntry<T> = {
      key,
      value,
      ...(meta?.upstream ? { upstream: meta.upstream } : {}),
    }
    map.set(key, entry)
    const line = JSON.stringify(entry) + '\n'
    this.writes = this.writes.then(async () => {
      const fs = await import('node:fs/promises')
      const path = await import('node:path')
      await fs.mkdir(path.dirname(this.path), { recursive: true })
      await fs.appendFile(this.path, line, 'utf8')
    })
    await this.writes
  }

  async entries(): Promise<Iterable<ResponseCacheEntry<T>>> {
    return (await this.load()).values()
  }

  async size(): Promise<number> {
    return (await this.load()).size
  }
}

/**
 * Entries whose recorded upstream differs from `current` on any key they
 * recorded: the answers a rerun can no longer trust. Entries that recorded no
 * upstream, or none of these keys, are not listed.
 */
export async function staleEntries<T>(
  store: ResponseCacheStore<T>,
  current: Upstream
): Promise<Array<{ key: string; changed: Record<string, { recorded: string; current: string }> }>> {
  if (!store.entries) throw new Error('staleEntries: the store cannot list its entries')
  const out: Array<{
    key: string
    changed: Record<string, { recorded: string; current: string }>
  }> = []
  for (const entry of await store.entries()) {
    const changed: Record<string, { recorded: string; current: string }> = {}
    for (const [name, recorded] of Object.entries(entry.upstream ?? {})) {
      if (name in current && current[name] !== recorded) {
        changed[name] = { recorded, current: current[name]! }
      }
    }
    if (Object.keys(changed).length) out.push({ key: entry.key, changed })
  }
  return out
}

// =============================================================================
// Keys
// =============================================================================

/** A stable 106-bit hash as hex (two cyrb53 lanes); not cryptographic. */
export function stableHash(text: string): string {
  const lane = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed
    let h2 = 0x41c6ce57 ^ seed
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i)
      h1 = Math.imul(h1 ^ ch, 2654435761)
      h2 = Math.imul(h2 ^ ch, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
  }
  return lane(1) + lane(2)
}

/** JSON with object keys sorted, so key order never changes a cache key. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0
          )
        )
      : v
  )
}

/** The cache key for a request: a namespace (model, version) and the request, key order ignored. */
export function responseCacheKey(namespace: string, request: unknown): string {
  return stableHash(`${namespace}\n${canonicalJson(request)}`)
}

// =============================================================================
// The shared engine
// =============================================================================

export interface CachedCallOptions<T> {
  ledger?: SpendLedger
  cache?: ResponseCacheStore<T>
  kind: SpendKind
  model: string
  key: string
  /** Upper estimate of the call's cost, checked against the ceiling (default 0). */
  estimateUsd?: number
  /** Inputs the answer rests on, recorded beside it. */
  upstream?: Upstream
  label?: string
  /** Make the call; return the value and what it cost. */
  call: () => Promise<{ value: T; usage: SpendUsage }>
}

/**
 * Cache, then replay refusal, then ceiling, then the call; record what it
 * cost and store the answer. A cached answer is free and never refused.
 */
export async function cachedCall<T>(
  o: CachedCallOptions<T>
): Promise<{ value: T; cached: boolean }> {
  const hit = o.cache ? await o.cache.get(o.key) : undefined
  if (hit !== undefined) {
    o.ledger?.record({
      kind: o.kind,
      model: o.model,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      cached: true,
      key: o.key,
      ...(o.label ? { label: o.label } : {}),
    })
    return { value: hit, cached: true }
  }
  const estimate = o.estimateUsd ?? 0
  if (o.ledger?.replay) o.ledger.miss(o.kind, o.model, estimate)
  o.ledger?.reserve(o.kind, o.model, estimate)
  const { value, usage } = await o.call()
  o.ledger?.record({
    kind: o.kind,
    model: o.model,
    ...usage,
    key: o.key,
    ...(o.label ? { label: o.label } : {}),
  })
  if (o.cache) await o.cache.set(o.key, value, o.upstream ? { upstream: o.upstream } : undefined)
  return { value, cached: false }
}

// =============================================================================
// Spend log
// =============================================================================

/** Append one JSON line per ledger entry to `path` (Node only). Pass `append` as the ledger's `log`. */
export function jsonlSpendLog(path: string): {
  append: (e: SpendEntry) => void
  flush: () => Promise<void>
} {
  let writes: Promise<void> = Promise.resolve()
  return {
    append(entry) {
      const line = JSON.stringify(entry) + '\n'
      writes = writes.then(async () => {
        const fs = await import('node:fs/promises')
        const p = await import('node:path')
        await fs.mkdir(p.dirname(path), { recursive: true })
        await fs.appendFile(path, line, 'utf8')
      })
    },
    flush: () => writes,
  }
}

/** Tokens of a text, approximately (4 characters a token). */
export function approxTokenCount(text: string): number {
  return Math.ceil(text.length / 4)
}

/** USD for tokens at per-million rates. */
export function priceTokens(
  tokens: { inputTokens: number; outputTokens?: number },
  rates: { inputPerM: number; outputPerM?: number }
): number {
  return (
    (tokens.inputTokens * rates.inputPerM + (tokens.outputTokens ?? 0) * (rates.outputPerM ?? 0)) /
    1e6
  )
}
