/**
 * Calibration: does a judge's stated probability mean what it says?
 *
 * The audit found the probabilities poorly calibrated: decisions at 0.8-0.9
 * were wrong 9% of the time, at 0.5-0.6 41%. The only way to know is to
 * record what a later review said about each decision and count:
 *
 * - {@link recordReview} writes a review's verdict onto the decision record
 * - {@link reliabilityTable} bins reviewed decisions by stated probability,
 *   per judge and type, with the error rate in each bin
 * - {@link floorFor} reads the lowest probability at and above which the
 *   error rate stays under a target: the floor to set as `minProbability`
 *   for that type (the adjudicator exposes the floor in force through
 *   `settings(noun)`)
 *
 * @packageDocumentation
 */

import type { DBProvider } from './schema/provider.js'
import { DECISION_TYPE } from './adjudicate.js'
import type { DecisionRecord } from './adjudicate.js'

/** What a review found about one decision. */
export interface ReviewVerdict {
  decisionId: string
  /** The right outcome: the record it should be found as, or `new` (create), or `none` (escalate stays). */
  correctTarget: string
  by: string
  at?: string
}

/** Whether a decision matches what a review says is right. */
export function agreesWithReview(
  record: Pick<DecisionRecord, 'outcome' | 'targetId'>,
  correctTarget: string
): boolean {
  if (record.outcome === 'found') return record.targetId === correctTarget
  if (record.outcome === 'created')
    return correctTarget === 'new' || record.targetId === correctTarget
  return correctTarget === 'none'
}

/** Write a review's verdict onto the decision record (reviewOutcome, reviewTarget, reviewedBy, reviewedAt). */
export async function recordReview(
  provider: DBProvider,
  verdict: ReviewVerdict,
  options: { decisionType?: string; now?: () => string } = {}
): Promise<DecisionRecord> {
  const type = options.decisionType ?? DECISION_TYPE
  const record = (await provider.get(type, verdict.decisionId)) as unknown as DecisionRecord | null
  if (!record) throw new Error(`recordReview: no decision ${verdict.decisionId}`)
  const review = {
    reviewOutcome: agreesWithReview(record, verdict.correctTarget) ? 'agree' : 'disagree',
    reviewTarget: verdict.correctTarget,
    reviewedBy: verdict.by,
    reviewedAt: verdict.at ?? (options.now ?? (() => new Date().toISOString()))(),
  } as const
  await provider.update(type, verdict.decisionId, review)
  return { ...record, ...review }
}

/** One bin of a reliability table. */
export interface ReliabilityRow {
  judge: string
  noun: string
  /** `[lower, upper)` of stated probability (the last bin includes 1). */
  lower: number
  upper: number
  /** Automatic decisions (found or created by a judge) in the bin. */
  decisions: number
  reviewed: number
  wrong: number
  /** wrong / reviewed, or null with nothing reviewed. */
  errorRate: number | null
  meanProbability: number
}

/**
 * Bin judged decisions by stated probability, per judge (id@version) and
 * type, counting the reviewed ones and how many a review found wrong.
 */
export function reliabilityTable(
  records: readonly DecisionRecord[],
  options: { edges?: readonly number[] } = {}
): ReliabilityRow[] {
  const edges = options.edges ?? [0, 0.5, 0.6, 0.7, 0.8, 0.9, 1]
  const rows = new Map<string, ReliabilityRow & { sum: number }>()
  for (const r of records) {
    if (
      r.outcome === 'escalated' ||
      r.judgeProbability === undefined ||
      r.judgeProbability === null
    )
      continue
    if (r.tier !== 'judge' && r.tier !== 'choice') continue
    const p = Number(r.judgeProbability)
    // The bin whose upper edge is above p; the last bin also takes p = 1.
    let i = edges.length - 2
    for (let k = 0; k < edges.length - 1; k++) {
      if (p < edges[k + 1]!) {
        i = k
        break
      }
    }
    const judge = r.judgeVersion ?? 'unknown'
    const key = `${judge}\u0000${r.noun}\u0000${i}`
    const row =
      rows.get(key) ??
      ({
        judge,
        noun: r.noun,
        lower: edges[i]!,
        upper: edges[i + 1]!,
        decisions: 0,
        reviewed: 0,
        wrong: 0,
        errorRate: null,
        meanProbability: 0,
        sum: 0,
      } as ReliabilityRow & { sum: number })
    row.decisions++
    row.sum += p
    if (r.reviewOutcome) {
      row.reviewed++
      if (r.reviewOutcome === 'disagree') row.wrong++
    }
    rows.set(key, row)
  }
  return [...rows.values()]
    .map(({ sum, ...row }) => ({
      ...row,
      meanProbability: row.decisions ? sum / row.decisions : 0,
      errorRate: row.reviewed ? row.wrong / row.reviewed : null,
    }))
    .sort((a, b) =>
      a.judge !== b.judge
        ? a.judge < b.judge
          ? -1
          : 1
        : a.noun !== b.noun
        ? a.noun < b.noun
          ? -1
          : 1
        : a.lower - b.lower
    )
}

/**
 * The lowest stated probability at and above which every bin's error rate is
 * at most `maxErrorRate` (bins with fewer than `minReviewed` reviews do not
 * count either way). Null when no bin qualifies: keep escalating.
 */
export function floorFor(
  table: readonly ReliabilityRow[],
  options: { judge: string; noun: string; maxErrorRate: number; minReviewed?: number }
): number | null {
  const min = options.minReviewed ?? 10
  const bins = table
    .filter((r) => r.judge === options.judge && r.noun === options.noun && r.reviewed >= min)
    .sort((a, b) => b.lower - a.lower)
  let floor: number | null = null
  for (const bin of bins) {
    if ((bin.errorRate ?? 1) > options.maxErrorRate) break
    floor = bin.lower
  }
  return floor
}
