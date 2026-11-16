/**
 * Offline stand-ins for dry runs and tests: no key, no network, no cost.
 *
 * - {@link createHashEmbedder}: a hashed bag of words. Texts sharing words get
 *   similar vectors, which is enough to exercise retrieval end to end; the
 *   scores mean nothing, so it declares itself uncalibrated.
 * - {@link createOfflineJudge}: a word-overlap judge that needs no decide
 *   function: the candidate whose name and definition share the most words
 *   with the proposal's, if the overlap is high enough; none if nothing is
 *   close; unsure in between. It exercises the gate's code path; it does not
 *   make decisions anyone should keep.
 *
 * @packageDocumentation
 */

import { createStubJudge, type Judge, type JudgeRequest, type JudgeSubject } from './judge.js'

/** The offline embedder: the shape ai-database expects of an embedding provider. */
export interface HashEmbedder {
  readonly model: string
  readonly dimensions: number
  readonly thresholds: null
  readonly usdPerMInputTokens: 0
  embedTexts(texts: string[]): Promise<{ embeddings: number[][] }>
}

/** A hashed bag-of-words embedder (FNV-1a per lowercase word into `dimensions` buckets). */
export function createHashEmbedder(options: { dimensions?: number } = {}): HashEmbedder {
  const dims = options.dimensions ?? 256
  if (!Number.isInteger(dims) || dims < 1)
    throw new RangeError(`dimensions must be a positive integer`)
  return {
    model: `stub-hash@${dims}`,
    dimensions: dims,
    thresholds: null,
    usdPerMInputTokens: 0,
    async embedTexts(texts) {
      return {
        embeddings: texts.map((t) => {
          const v = new Array<number>(dims).fill(0)
          for (const w of t
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter(Boolean)) {
            let h = 2166136261
            for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619) >>> 0
            v[h % dims]! += 1
          }
          return v
        }),
      }
    },
  }
}

const words = (s: string): Set<string> =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2)
  )

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return n / (a.size + b.size - n)
}

const textOf = (s: JudgeSubject) => `${s.name} ${s.definition ?? ''}`

export interface OfflineJudgeOptions {
  id?: string
  /** A flat cost per call, to exercise a ceiling (default 0). */
  costUsd?: number
  /** Overlap at or above which the best candidate is the same (default 0.5). */
  same?: number
  /** Overlap below which nothing is close: none (default 0.15). */
  none?: number
}

/** A word-overlap judge for dry runs: no decide function, no key, no network. */
export function createOfflineJudge(options: OfflineJudgeOptions = {}): Judge & {
  calls: JudgeRequest[]
} {
  const sameAt = options.same ?? 0.5
  const noneBelow = options.none ?? 0.15
  const judge = createStubJudge(
    (r) => {
      const p = words(textOf(r.proposal))
      const best = r.candidates
        .map((c) => ({ id: c.id, j: jaccard(p, words(textOf(c))) }))
        .sort((x, y) => y.j - x.j || (x.id < y.id ? -1 : 1))[0]
      const reason = best ? `word overlap ${best.j.toFixed(2)} with ${best.id}` : 'no candidates'
      if (best && best.j >= sameAt) {
        return { verdict: 'same', candidateId: best.id, probability: 0.85, reason }
      }
      if (!best || best.j < noneBelow) return { verdict: 'none', probability: 0.85, reason }
      return { verdict: 'unsure', probability: 0.5, reason }
    },
    {
      id: options.id ?? 'offline-overlap',
      ...(options.costUsd ? { costUsd: options.costUsd } : {}),
    }
  )
  return { ...judge, model: 'offline-overlap', version: 'offline-overlap-1' }
}
