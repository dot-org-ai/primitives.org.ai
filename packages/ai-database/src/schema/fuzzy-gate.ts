/**
 * The `~>` find-or-create gate, shared by direct create and cascade.
 *
 * Every `~>` resolution runs the find ladder (exact name or key, then semantic
 * search) and hands the evidence to the committed decision core (`decide`, via
 * {@link routeFuzzyRef}). The caller then honours the verdict:
 *
 * - `link` — point the field at the existing record; mint nothing
 * - `mint` — persist the generated candidate
 * - `quarantine` — mint nothing, leave the field unresolved, and record an
 *   {@link Escalation} a caller can list
 *
 * Thresholds ({@link matchBand}). The find threshold (`autoLink`), first set wins:
 *
 * 1. the field's own `(0.8)`, else the referencing type's `$fuzzyThreshold`
 * 2. the target type's `$fuzzyThreshold`
 * 3. `DB(schema, { matching: { types: { Target: { find } } } })`
 * 4. `DB(schema, { matching: { find } })`
 * 5. the embedding provider's calibrated `thresholds.find` (model-specific);
 *    a provider that declares `thresholds: null` is uncalibrated, and with
 *    nothing above set every fuzzy match escalates
 * 6. 0.75, the historical default (tuned to nothing in particular)
 *
 * The judge floor, first set wins: the target type's `$judgeFloor`, then
 * `matching.types[Target].judgeFloor`, then `matching.judgeFloor`, then the
 * provider's `thresholds.judgeFloor`; with none, the band collapses to a single
 * cutoff (`score >= find` links, anything else mints). A best match in
 * `[judgeFloor, find)` escalates, because the schema path has no ratifier: the
 * gate never auto-mints on uncertainty.
 *
 * With no embedder ({@link similarityStatus} `none`) there is no semantic tier:
 * the ladder is the exact key, then the normalised name (for hints too), and
 * anything else is created or escalated by the gate's rules.
 *
 * @packageDocumentation
 */

import type { ParsedSchema } from '../types.js'
import type { DBProvider } from './provider.js'
import { hasSemanticSearch } from './provider.js'
import { reportsEmbeddingStatus } from '../embedding.js'
import { keyedId, keySlug } from '../natural-key.js'
import type { EmbeddingStatus, MatchingConfig } from '../embedding.js'
import { normalizeKey, routeFuzzyRef } from '../find-or-create.js'
import type { FindPorts, GateCandidate, ThresholdBand, Verdict } from '../find-or-create.js'

/** The provider type escalation records are stored under. */
export const ESCALATION_TYPE = 'Escalation'

/** A ranked candidate for a `~>` field, with the type it was found in. */
export interface FuzzyCandidate {
  id: string
  type: string
  score: number
  exact?: boolean
}

/** The gate's decision for one `~>` resolution, plus the evidence it saw. */
export interface FuzzyResolution {
  verdict: Verdict
  /** The linked candidate when `verdict.kind === 'link'`. */
  match: FuzzyCandidate | null
  /** Every candidate the ladder returned, best first. */
  candidates: FuzzyCandidate[]
}

/** One quarantined proposal: the field was left unresolved and nothing was minted. */
export interface Escalation {
  $id: string
  $type: string
  /** The type the proposal would have been found in or minted as. */
  noun: string
  operator: '~>' | '<~'
  /** The record whose field was left unresolved. */
  fromType: string
  fromId: string
  field: string
  /** The text the find ladder searched with (the proposal's name, or the hint). */
  text: string
  /** The generated candidate that was not minted, when there was one. */
  proposal?: Record<string, unknown>
  /** Up to three nearest candidates, best first. */
  candidates: FuzzyCandidate[]
  mechanism: string
  reason: string
  confidence: number
  status: 'open' | 'resolved'
}

/** Read the primary text of a record: name, then title, then code. */
export function primaryText(data: Record<string, unknown>): string | undefined {
  const primary = data['name'] ?? data['title'] ?? data['code']
  return typeof primary === 'string' && primary.trim() ? primary : undefined
}

/** The find threshold used when nothing else sets one. */
export const DEFAULT_FIND_THRESHOLD = 0.75

/**
 * What a provider's similarity rests on. A provider that reports it (the
 * memory and TSV providers) is asked; another provider with `semanticSearch`
 * embeds by its own configuration and is trusted; one without has none.
 */
export function similarityStatus(provider: DBProvider): EmbeddingStatus {
  if (reportsEmbeddingStatus(provider)) return provider.embeddingStatus()
  return hasSemanticSearch(provider) ? { source: 'provider' } : { source: 'none' }
}

/** The matching config attached to a parsed schema by `DB(schema, { matching })`. */
function matchingOf(schema: ParsedSchema): MatchingConfig | undefined {
  return (schema as ParsedSchema & { matching?: MatchingConfig }).matching
}

/**
 * The threshold band for a resolution against `typesToSearch` (see the module
 * comment for precedence). `threshold` is the field-level or referencing-type
 * value, when there is one.
 *
 * Returns null (uncalibrated: every fuzzy match escalates) when the embedder
 * declares `thresholds: null` and neither the schema nor `matching` sets a
 * find threshold.
 */
export function matchBand(
  schema: ParsedSchema,
  typesToSearch: readonly string[],
  threshold?: number,
  status?: EmbeddingStatus
): ThresholdBand | null {
  const matching = matchingOf(schema)
  const lowest = (pick: (type: string) => unknown): number | undefined => {
    let found: number | undefined
    for (const type of typesToSearch) {
      const v = pick(type)
      if (typeof v === 'number') found = found === undefined ? v : Math.min(found, v)
    }
    return found
  }
  const configured =
    threshold ??
    lowest((t) => schema.entities.get(t)?.schema?.['$fuzzyThreshold']) ??
    lowest((t) => matching?.types?.[t]?.find) ??
    matching?.find
  if (configured === undefined && status?.thresholds === null) return null
  const find = configured ?? status?.thresholds?.find ?? DEFAULT_FIND_THRESHOLD
  const floor =
    lowest((t) => schema.entities.get(t)?.schema?.['$judgeFloor']) ??
    lowest((t) => matching?.types?.[t]?.judgeFloor) ??
    matching?.judgeFloor ??
    status?.thresholds?.judgeFloor
  return { autoLink: find, judgeFloor: Math.min(floor ?? find, find) }
}

/** The marginal band for a `~>` field (kept for callers of the earlier API). */
export function fuzzyBand(
  schema: ParsedSchema,
  typesToSearch: readonly string[],
  threshold: number
): ThresholdBand {
  return matchBand(schema, typesToSearch, threshold)!
}

/**
 * Run the find ladder for one `~>` value and return the gate's verdict.
 *
 * @param exactIds - optional per-type ids to probe first (a declared natural key)
 * @param exactName - also treat a normalized name/title/code match as exact. Set for a
 *   generated proposal (its name is an identity claim); left off for a `fieldHint`,
 *   which is a description and stays subject to the similarity threshold.
 */
export async function resolveFuzzyTarget(args: {
  provider: DBProvider
  schema: ParsedSchema
  typesToSearch: readonly string[]
  text: string
  /** The field-level or referencing-type threshold, when one is declared. */
  threshold?: number
  exactIds?: ReadonlyMap<string, string>
  exactName?: boolean
}): Promise<FuzzyResolution> {
  const { provider, schema, typesToSearch, text } = args
  const status = similarityStatus(provider)
  const band = matchBand(schema, typesToSearch, args.threshold, status)
  // With no embedder, the normalised name is the only evidence beyond the key,
  // so it applies to hints as well as generated proposals.
  const exactName = args.exactName || status.source === 'none'

  // Exact tier: a declared natural key, then the normalized name/title/code.
  let exact: FuzzyCandidate | null = null
  for (const type of typesToSearch) {
    const keyedId = args.exactIds?.get(type)
    if (keyedId && (await provider.get(type, keyedId))) {
      exact = { id: keyedId, type, score: 1, exact: true }
      break
    }
  }
  const key = normalizeKey(text)
  if (!exact && key && exactName) {
    for (const type of typesToSearch) {
      const rows = await provider.list(type)
      const hit = rows.find((r) => {
        const p = primaryText(r)
        return p !== undefined && normalizeKey(p) === key
      })
      if (hit) {
        exact = { id: hit['$id'] as string, type, score: 1, exact: true }
        break
      }
    }
  }

  // Semantic tier: everything at or above the judge floor, best first.
  const semantic: FuzzyCandidate[] = []
  if (!exact && status.source !== 'none' && hasSemanticSearch(provider)) {
    for (const type of typesToSearch) {
      const matches = await provider.semanticSearch(type, text, {
        minScore: band?.judgeFloor ?? 0,
        limit: 3,
      })
      for (const m of matches) semantic.push({ id: m.$id, type, score: m.$score })
    }
    semantic.sort((a, b) => b.score - a.score)
  }

  const candidates = exact ? [exact] : semantic
  const ports: FindPorts = {
    async exact() {
      return exact ? { id: exact.id, score: 1, exact: true } : null
    },
    async lexical() {
      return []
    },
    async vector(): Promise<readonly GateCandidate[]> {
      return semantic.map((c) => ({ id: c.id, score: c.score, exact: false }))
    },
    thresholds() {
      return band
    },
  }
  const verdict = await routeFuzzyRef({ text, noun: typesToSearch[0]!, operator: '~>' }, ports)
  const match =
    verdict.kind === 'link' ? candidates.find((c) => c.id === verdict.canonical) ?? null : null
  return { verdict, match, candidates }
}

/**
 * The id of an escalation: the record, field and proposal text it is about, so
 * a rerun that escalates the same thing finds the existing queue row.
 */
export function escalationId(
  fromType: string,
  fromId: string,
  field: string,
  text: string
): string {
  return keyedId(ESCALATION_TYPE, [fromType, fromId, field, keySlug(text).slice(0, 60) || 'blank'])
}

/**
 * Record a quarantined `~>` proposal so a caller can list it. Idempotent: the
 * same record, field and proposal text escalate once, and an existing row
 * (perhaps already decided) is left as it is.
 */
export async function recordEscalation(
  provider: DBProvider,
  entry: Omit<Escalation, '$id' | '$type' | 'status' | 'mechanism' | 'reason' | 'confidence'> & {
    verdict: Extract<Verdict, { kind: 'quarantine' }>
  }
): Promise<void> {
  const { verdict, ...rest } = entry
  const id = escalationId(rest.fromType, rest.fromId, rest.field, rest.text)
  if (await provider.get(ESCALATION_TYPE, id).catch(() => null)) return
  await provider.create(ESCALATION_TYPE, id, {
    ...rest,
    candidates: rest.candidates.slice(0, 3),
    mechanism: verdict.mechanism,
    reason: verdict.reason,
    confidence: verdict.confidence,
    status: 'open',
  })
}

/** The list API for escalations, exposed on the `DB()` result. */
export interface EscalationsAPI {
  /** List recorded escalations, optionally filtered by target type, field or status. */
  list(filter?: {
    noun?: string
    field?: string
    status?: Escalation['status']
  }): Promise<Escalation[]>
}

/** Create the escalations API over a provider resolver. */
export function createEscalationsAPI(resolveProvider: () => Promise<DBProvider>): EscalationsAPI {
  return {
    async list(filter) {
      const provider = await resolveProvider()
      const rows = (await provider.list(ESCALATION_TYPE)) as unknown as Escalation[]
      return rows.filter(
        (r) =>
          (filter?.noun === undefined || r.noun === filter.noun) &&
          (filter?.field === undefined || r.field === filter.field) &&
          (filter?.status === undefined || r.status === filter.status)
      )
    },
  }
}
