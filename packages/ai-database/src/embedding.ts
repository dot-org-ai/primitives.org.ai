/**
 * Embeddings: the provider seam, a content-addressed cache, and calibration.
 *
 * ai-database never picks an embedding model on its own. Similarity is
 * evidence for find-or-create only when an {@link EmbeddingProvider} is
 * configured; with none, matching is by exact key and normalised name, and
 * no network call is made.
 *
 * - {@link EmbeddingProvider}: anything with `embedTexts(texts)`. A real one
 *   names its `model` (part of every cache key) and may carry calibrated
 *   {@link MatchThresholds} for that model. `createGeminiEmbedder` in
 *   `ai-providers/gemini` is one.
 * - {@link withEmbeddingCache}: wraps a provider so each (model, normalised
 *   text) is embedded once, backed by an {@link EmbeddingStore}: in memory
 *   ({@link MemoryEmbeddingStore}) or a JSONL file ({@link JsonlEmbeddingStore}).
 * - {@link calibrateThreshold}: given scored pairs labelled same / different,
 *   the cut that best separates them and the uncertain band to escalate.
 *
 * @packageDocumentation
 */

import type { SpendLedger } from 'ai-functions'

// =============================================================================
// Provider seam
// =============================================================================

/**
 * Similarity thresholds for one embedding model.
 *
 * - `find`: a best match at or above this links to the existing record.
 * - `judgeFloor`: a best match in `[judgeFloor, find)` is uncertain and
 *   escalates (the schema path has no judge); below it, nothing is near and
 *   the proposal is created. Absent means `judgeFloor === find` (one cutoff).
 *
 * Thresholds are model-specific: a score of 0.8 means different things to
 * different models, so a provider carries its own calibrated defaults.
 */
export interface MatchThresholds {
  find: number
  judgeFloor?: number
}

/**
 * Matching thresholds set for a whole database, and per target type:
 * `DB(schema, { matching: { find: 0.8, judgeFloor: 0.7, types: { Noun: { find: 0.85 } } } })`.
 * A type's own `$fuzzyThreshold` / `$judgeFloor` win over these; these win
 * over the embedding provider's calibrated defaults.
 */
export interface MatchingConfig {
  find?: number
  judgeFloor?: number
  types?: Record<string, { find?: number; judgeFloor?: number }>
}

/**
 * A pluggable embedding source.
 *
 * Only `embedTexts` is required. `model` should name the model (and any
 * option that changes the vectors, such as a reduced dimension) so caches
 * never mix vectors from two models.
 */
export interface EmbeddingProvider {
  /** Embed texts, one vector per text, in input order. */
  embedTexts(texts: string[]): Promise<{ embeddings: number[][] }>
  /** Stable model id, part of every cache key (e.g. `gemini-embedding-2@1536`). */
  readonly model?: string
  /** Output dimensions, when known in advance. */
  readonly dimensions?: number
  /** Input price in USD per million tokens, for a spend ledger's estimate. */
  readonly usdPerMInputTokens?: number
  /**
   * Calibrated thresholds for this model; used when the schema sets none.
   * `null` declares the model uncalibrated: every fuzzy match then escalates
   * (exact key and name matches still link) until thresholds are set.
   */
  readonly thresholds?: MatchThresholds | null
  /** Find similar items based on query embedding */
  findSimilar?<T>(
    queryEmbedding: number[],
    embeddings: number[][],
    items: T[],
    options?: { topK?: number; minScore?: number }
  ): Array<{ item: T; score: number; index: number }>
  /** Calculate cosine similarity between two vectors */
  cosineSimilarity?(a: number[], b: number[]): number
}

/**
 * What a provider's similarity scores rest on.
 *
 * - `provider`: a configured embedding provider; scores are evidence.
 * - `mock`: the deterministic test embedding, explicitly requested; scores are
 *   treated as evidence so tests can drive the gate, but mean nothing.
 * - `none`: no embedder; similarity search returns nothing.
 */
export interface EmbeddingStatus {
  source: 'provider' | 'mock' | 'none'
  model?: string
  thresholds?: MatchThresholds | null
}

/** A provider that reports what its similarity scores rest on. */
export interface ReportsEmbeddingStatus {
  embeddingStatus(): EmbeddingStatus
}

/** Whether a provider reports its embedding status. */
export function reportsEmbeddingStatus(provider: unknown): provider is ReportsEmbeddingStatus {
  return (
    typeof provider === 'object' &&
    provider !== null &&
    typeof (provider as Partial<ReportsEmbeddingStatus>).embeddingStatus === 'function'
  )
}

// =============================================================================
// One-time warning
// =============================================================================

let warnedNoEmbedder = false

/**
 * Warn once per process that similarity is off. Printed with `console.warn`
 * (not the silent default logger) because it changes what find-or-create does.
 */
export function warnNoEmbedderOnce(): void {
  if (warnedNoEmbedder) return
  warnedNoEmbedder = true
  console.warn(
    'ai-database: no embedding provider is configured, so similarity search is off. ' +
      'Find-or-create matches by exact key and normalised name only, and creates or ' +
      'escalates everything else. Pass `embeddingProvider` (for example ' +
      "createGeminiEmbedder() from 'ai-providers/gemini') to match by meaning; tests " +
      'can opt into the deterministic mock with `mockEmbeddings: true`.'
  )
}

/** Reset the one-time warning (tests only). */
export function resetEmbeddingWarnings(): void {
  warnedNoEmbedder = false
}

// =============================================================================
// Cache
// =============================================================================

/** Normalise text before hashing and embedding: NFC, trimmed, whitespace collapsed. */
export function normalizeEmbeddingText(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ')
}

/** SHA-256 hex of a string (Web Crypto, so it runs in Node and Workers). */
async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** The cache key for a model and a text: `<model>:<sha256 of the normalised text>`. */
export async function embeddingCacheKey(model: string, text: string): Promise<string> {
  return `${model}:${await sha256Hex(normalizeEmbeddingText(text))}`
}

/** Backing store for {@link withEmbeddingCache}. */
export interface EmbeddingStore {
  get(key: string): Promise<number[] | undefined>
  set(key: string, vector: number[]): Promise<void>
}

/** An in-memory {@link EmbeddingStore}. */
export class MemoryEmbeddingStore implements EmbeddingStore {
  private readonly vectors = new Map<string, number[]>()

  async get(key: string): Promise<number[] | undefined> {
    return this.vectors.get(key)
  }

  async set(key: string, vector: number[]): Promise<void> {
    this.vectors.set(key, vector)
  }

  get size(): number {
    return this.vectors.size
  }
}

/**
 * A file-backed {@link EmbeddingStore}: one JSON object per line,
 * `{"key": "...", "vector": [...]}`. Loaded once on first use and appended to
 * on each new vector, so a rerun reads every earlier vector back. A truncated
 * last line (a crash mid-append) is skipped on load. Node only.
 */
export class JsonlEmbeddingStore implements EmbeddingStore {
  private vectors: Map<string, number[]> | null = null
  private loading: Promise<Map<string, number[]>> | null = null
  private writes: Promise<void> = Promise.resolve()

  constructor(readonly path: string) {}

  private async load(): Promise<Map<string, number[]>> {
    if (this.vectors) return this.vectors
    if (!this.loading) {
      this.loading = (async () => {
        const fs = await import('node:fs/promises')
        const map = new Map<string, number[]>()
        let text = ''
        try {
          text = await fs.readFile(this.path, 'utf8')
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        }
        for (const line of text.split('\n')) {
          if (!line.trim()) continue
          try {
            const row = JSON.parse(line) as { key?: unknown; vector?: unknown }
            if (typeof row.key === 'string' && Array.isArray(row.vector)) {
              map.set(row.key, row.vector as number[])
            }
          } catch {
            // A partial line from an interrupted append; the vector is re-embedded.
          }
        }
        this.vectors = map
        return map
      })()
    }
    return this.loading
  }

  async get(key: string): Promise<number[] | undefined> {
    return (await this.load()).get(key)
  }

  async set(key: string, vector: number[]): Promise<void> {
    const map = await this.load()
    if (map.has(key)) return
    map.set(key, vector)
    const line = JSON.stringify({ key, vector }) + '\n'
    this.writes = this.writes.then(async () => {
      const fs = await import('node:fs/promises')
      const path = await import('node:path')
      await fs.mkdir(path.dirname(this.path), { recursive: true })
      await fs.appendFile(this.path, line, 'utf8')
    })
    await this.writes
  }

  /** Number of vectors held (loads the file if needed). */
  async size(): Promise<number> {
    return (await this.load()).size
  }
}

/** Hit and miss counts for a cached provider. */
export interface EmbeddingCacheStats {
  hits: number
  misses: number
}

/** An {@link EmbeddingProvider} with a cache in front of it. */
export interface CachedEmbeddingProvider extends EmbeddingProvider {
  readonly model: string
  /** Hits and misses since creation (or the last reset). */
  stats(): EmbeddingCacheStats
  resetStats(): void
}

/**
 * Put a cache in front of an embedding provider.
 *
 * Texts are normalised ({@link normalizeEmbeddingText}) and the normalised
 * text is what gets embedded, so the cached vector is exactly the vector for
 * its key. Within one call, repeated texts are embedded once; across calls
 * and runs, the store answers. Only misses reach the provider, in one batch.
 *
 * @throws when neither the provider nor the options name a model: a cache
 *   that cannot tell models apart would hand back the wrong vectors.
 */
export function withEmbeddingCache(
  provider: EmbeddingProvider,
  options: {
    store?: EmbeddingStore
    model?: string
    /**
     * The run's shared spend ledger: the uncached texts of a call are
     * estimated (4 characters a token, at `usdPerMInputTokens`) and refused
     * before the provider is called if they would pass the ceiling, or, in
     * replay mode, at all; cached texts are recorded as free answers.
     */
    ledger?: SpendLedger
    /** Price override (default: the provider's `usdPerMInputTokens`, else 0). */
    usdPerMInputTokens?: number
  } = {}
): CachedEmbeddingProvider {
  const model = options.model ?? provider.model
  if (!model) {
    throw new Error('withEmbeddingCache: the provider has no `model`; pass `options.model`')
  }
  const store = options.store ?? new MemoryEmbeddingStore()
  const ledger = options.ledger
  const usdPerM = options.usdPerMInputTokens ?? provider.usdPerMInputTokens ?? 0
  let hits = 0
  let misses = 0

  const cached: CachedEmbeddingProvider = {
    model,
    async embedTexts(texts: string[]): Promise<{ embeddings: number[][] }> {
      const normalized = texts.map(normalizeEmbeddingText)
      const keys = await Promise.all(normalized.map((t) => embeddingCacheKey(model, t)))
      const result: (number[] | undefined)[] = new Array(texts.length)
      const pending = new Map<string, { text: string; indexes: number[] }>()

      for (let i = 0; i < keys.length; i++) {
        const key = keys[i]!
        const known = pending.get(key)
        if (known) {
          // Repeated within this call: embedded once, counted as a hit.
          known.indexes.push(i)
          hits++
          continue
        }
        const vector = await store.get(key)
        if (vector) {
          result[i] = vector
          hits++
        } else {
          pending.set(key, { text: normalized[i]!, indexes: [i] })
          misses++
        }
      }

      const hitCount = texts.length - pending.size
      for (let i = 0; ledger && i < hitCount; i++) {
        ledger.record({
          kind: 'embedding',
          model,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          cached: true,
        })
      }

      if (pending.size > 0) {
        const entries = [...pending.entries()]
        const chars = entries.reduce((sum, [, p]) => sum + p.text.length, 0)
        const inputTokens = Math.ceil(chars / 4)
        const costUsd = (inputTokens * usdPerM) / 1e6
        if (ledger?.replay) ledger.miss('embedding', model, costUsd)
        ledger?.reserve('embedding', model, costUsd)
        const { embeddings } = await provider.embedTexts(entries.map(([, p]) => p.text))
        ledger?.record({ kind: 'embedding', model, inputTokens, outputTokens: 0, costUsd })
        if (embeddings.length !== entries.length) {
          throw new Error(
            `embedding provider returned ${embeddings.length} vectors for ${entries.length} texts`
          )
        }
        for (let j = 0; j < entries.length; j++) {
          const [key, { indexes }] = entries[j]!
          const vector = embeddings[j]!
          await store.set(key, vector)
          for (const i of indexes) result[i] = vector
        }
      }

      return { embeddings: result as number[][] }
    },
    stats: () => ({ hits, misses }),
    resetStats: () => {
      hits = 0
      misses = 0
    },
  }
  if (provider.dimensions !== undefined)
    (cached as { dimensions?: number }).dimensions = provider.dimensions
  if (usdPerM) (cached as { usdPerMInputTokens?: number }).usdPerMInputTokens = usdPerM
  if (provider.thresholds !== undefined) {
    ;(cached as { thresholds?: MatchThresholds | null }).thresholds = provider.thresholds
  }
  if (provider.cosineSimilarity) cached.cosineSimilarity = provider.cosineSimilarity.bind(provider)
  return cached
}

// =============================================================================
// Calibration
// =============================================================================

/** One scored pair with its label. */
export interface LabelledScore {
  score: number
  /** True when the two texts name the same thing. */
  same: boolean
}

/** Summary of one score distribution. */
export interface ScoreSummary {
  n: number
  min: number
  p10: number
  median: number
  p90: number
  max: number
  mean: number
}

/** What {@link calibrateThreshold} reports. */
export interface Calibration {
  /** The single cut with the best balanced accuracy (mean of the two hit rates). */
  threshold: number
  balancedAccuracy: number
  /** Fraction of same pairs at or above `threshold`. */
  sameAbove: number
  /** Fraction of different pairs at or above `threshold`. */
  differentAbove: number
  /**
   * The band to configure: `find` is the lowest score above which at most
   * `maxFalseLink` of different pairs fall; `judgeFloor` the highest score
   * below which at most `maxMissedSame` of same pairs fall. Scores between
   * them are uncertain and should escalate.
   */
  band: { find: number; judgeFloor: number }
  same: ScoreSummary
  different: ScoreSummary
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return NaN
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo)
}

function summarize(scores: readonly number[]): ScoreSummary {
  const s = [...scores].sort((a, b) => a - b)
  const mean = s.reduce((sum, x) => sum + x, 0) / (s.length || 1)
  return {
    n: s.length,
    min: s[0] ?? NaN,
    p10: quantile(s, 0.1),
    median: quantile(s, 0.5),
    p90: quantile(s, 0.9),
    max: s[s.length - 1] ?? NaN,
    mean,
  }
}

const round4 = (x: number): number => Math.round(x * 10000) / 10000

/**
 * Find the threshold that best separates same pairs from different pairs.
 *
 * Offline and pure: score the pairs with a real embedder first (see
 * {@link scorePairs}), then hand the scores here. Candidate cuts are the
 * midpoints between neighbouring scores; the reported `threshold` maximises
 * balanced accuracy, so a pool with many more different pairs than same pairs
 * does not pull the cut upward. `band` widens the cut into the escalation band
 * (defaults: at most 1% of different pairs auto-link; at most 5% of same pairs
 * fall below the floor).
 *
 * @throws when either class is empty
 */
export function calibrateThreshold(
  pairs: readonly LabelledScore[],
  options: { maxFalseLink?: number; maxMissedSame?: number } = {}
): Calibration {
  const same = pairs.filter((p) => p.same).map((p) => p.score)
  const different = pairs.filter((p) => !p.same).map((p) => p.score)
  if (same.length === 0 || different.length === 0) {
    throw new Error('calibrateThreshold needs at least one same pair and one different pair')
  }
  const maxFalseLink = options.maxFalseLink ?? 0.01
  const maxMissedSame = options.maxMissedSame ?? 0.05

  const all = [...new Set(pairs.map((p) => p.score))].sort((a, b) => a - b)
  const cuts = [all[0]! - 1e-6]
  for (let i = 1; i < all.length; i++) cuts.push((all[i - 1]! + all[i]!) / 2)
  cuts.push(all[all.length - 1]! + 1e-6)

  const fracAtOrAbove = (scores: readonly number[], t: number): number =>
    scores.filter((s) => s >= t).length / scores.length

  let best = { t: cuts[0]!, acc: -1, sameAbove: 0, differentAbove: 0 }
  for (const t of cuts) {
    const sameAbove = fracAtOrAbove(same, t)
    const differentAbove = fracAtOrAbove(different, t)
    const acc = (sameAbove + (1 - differentAbove)) / 2
    if (acc > best.acc) best = { t, acc, sameAbove, differentAbove }
  }

  // find: the lowest cut at which few enough different pairs would auto-link.
  let find = cuts[cuts.length - 1]!
  for (const t of cuts) {
    if (fracAtOrAbove(different, t) <= maxFalseLink) {
      find = t
      break
    }
  }
  // judgeFloor: the highest cut below which few enough same pairs would be created.
  let judgeFloor = cuts[0]!
  for (const t of cuts) {
    if (1 - fracAtOrAbove(same, t) <= maxMissedSame) judgeFloor = t
    else break
  }
  judgeFloor = Math.min(judgeFloor, find)

  return {
    threshold: round4(best.t),
    balancedAccuracy: round4(best.acc),
    sameAbove: round4(best.sameAbove),
    differentAbove: round4(best.differentAbove),
    band: { find: round4(find), judgeFloor: round4(judgeFloor) },
    same: summarize(same),
    different: summarize(different),
  }
}

/** Cosine similarity of two vectors (0 when either is all zeros). */
export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    dot += a[i]! * b[i]!
    na += a[i]! * a[i]!
    nb += b[i]! * b[i]!
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb)
  return denom === 0 ? 0 : dot / denom
}

/**
 * Score labelled text pairs with an embedder, ready for
 * {@link calibrateThreshold}. All distinct texts go to the provider in one
 * call, so wrap it in {@link withEmbeddingCache} to pay for each text once.
 */
export async function scorePairs(
  provider: EmbeddingProvider,
  pairs: ReadonlyArray<{ a: string; b: string; same: boolean }>
): Promise<LabelledScore[]> {
  const texts = [...new Set(pairs.flatMap((p) => [p.a, p.b]))]
  const { embeddings } = await provider.embedTexts(texts)
  const byText = new Map(texts.map((t, i) => [t, embeddings[i]!]))
  return pairs.map((p) => ({ score: cosine(byText.get(p.a)!, byText.get(p.b)!), same: p.same }))
}
