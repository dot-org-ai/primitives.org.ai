/**
 * Simple eval runner for AI Functions
 *
 * Runs evals across multiple models and collects results.
 * Does not depend on evalite - uses our own infrastructure.
 */

import { generateObject, generateText } from '../generate.js'
import { schema } from '../schema.js'
import { createModelVariants, getModelPricing, type EvalModel, type ModelTier } from './models.js'
import { getLogger } from '../logger.js'

/**
 * Output function type for eval progress reporting
 */
export type EvalOutputFn = (message: string) => void

/**
 * Default output function uses logger.info
 */
const defaultOutput: EvalOutputFn = (message: string) => getLogger().info(message)

export interface EvalCase<TInput = unknown, TExpected = unknown> {
  name: string
  input: TInput
  expected?: TExpected
}

export interface EvalScore {
  name: string
  /** From 0 to 1, or null if the scorer failed. Averages leave such a score out. */
  score: number | null
  description?: string
  /** Why the scorer failed */
  error?: string
  metadata?: unknown
}

export interface EvalResult<TOutput = unknown> {
  model: EvalModel
  case: EvalCase
  /** The output from the task. Will be null if an error occurred. */
  output: TOutput | null
  scores: EvalScore[]
  latencyMs: number
  cost: number
  error?: string
}

export interface EvalSummary {
  name: string
  results: EvalResult[]
  /** Null if there is no score */
  avgScore: number | null
  byModel: Record<string, { avgScore: number | null; count: number }>
  /** How often a scorer failed. The averages leave these out. */
  failedScorers: number
  totalCost: number
  totalTime: number
}

export interface RunEvalOptions<TInput, TOutput, TExpected> {
  name: string
  cases: EvalCase<TInput, TExpected>[]
  task: (input: TInput, model: EvalModel) => Promise<TOutput>
  scorers: Array<{
    name: string
    description?: string
    scorer: (args: {
      input: TInput
      output: TOutput
      expected?: TExpected
    }) => number | Promise<number>
  }>
  models?: EvalModel[]
  tiers?: ModelTier[]
  providers?: string[]
  concurrency?: number
  /** Custom output function for progress reporting (defaults to logger.info) */
  output?: EvalOutputFn
  /** Whether to suppress progress output (defaults to false). Failed scorers are still told. */
  quiet?: boolean
}

/** The average, without the scorers that failed */
function averageOf(scores: Array<number | null>): number | null {
  const known = scores.filter((score) => score !== null)
  return known.length > 0 ? known.reduce((sum, score) => sum + score, 0) / known.length : null
}

const countFailed = (scores: EvalScore[]): number =>
  scores.filter(({ score }) => score === null).length

/** A score from 0 to 1 for people */
export const formatScore = (score: number | null, digits = 1): string =>
  score === null ? 'no score' : `${(score * 100).toFixed(digits)}%`

/**
 * Run an eval suite across models. A case whose task fails has the score 0. A scorer that fails says
 * nothing about the model, so it gives no score.
 */
export async function runEval<TInput, TOutput, TExpected>(
  options: RunEvalOptions<TInput, TOutput, TExpected>
): Promise<EvalSummary> {
  const { name, cases, task, scorers, concurrency = 3, quiet = false } = options
  const output = options.output ?? defaultOutput
  const log = quiet ? () => {} : output

  // Get models to test
  const variantOptions: { tiers?: ModelTier[]; providers?: string[] } = {}
  if (options.tiers !== undefined) variantOptions.tiers = options.tiers
  if (options.providers !== undefined) variantOptions.providers = options.providers
  const models = options.models ?? createModelVariants(variantOptions).map((v) => v.input)

  const results: EvalResult<TOutput>[] = []
  const startTime = Date.now()

  log(`\nRunning eval: ${name}`)
  log(`   Models: ${models.map((m) => m.name).join(', ')}`)
  log(`   Cases: ${cases.length}`)
  log('')

  // Run all model/case combinations
  const jobs: Array<{ model: EvalModel; case: EvalCase<TInput, TExpected> }> = []
  for (const model of models) {
    for (const evalCase of cases) {
      jobs.push({ model, case: evalCase })
    }
  }

  // Process in batches with concurrency limit
  for (let i = 0; i < jobs.length; i += concurrency) {
    const batch = jobs.slice(i, i + concurrency)

    const batchResults = await Promise.all(
      batch.map(async (job) => {
        const caseStart = Date.now()

        try {
          // Run the task
          const taskOutput = await task(job.case.input, job.model)
          const latencyMs = Date.now() - caseStart

          // Run scorers
          const scores: EvalScore[] = []
          for (const s of scorers) {
            try {
              const score = await s.scorer({
                input: job.case.input,
                output: taskOutput,
                ...(job.case.expected !== undefined && { expected: job.case.expected }),
              })
              if (typeof score !== 'number' || Number.isNaN(score)) {
                throw new TypeError(`The score is not a number: ${String(score)}`)
              }
              scores.push({
                name: s.name,
                score: Math.max(0, Math.min(1, score)),
                ...(s.description && { description: s.description }),
              })
            } catch (err) {
              log(`   ERROR ${job.model.name} | ${job.case.name} | Scorer ${s.name}: ${err}`)
              scores.push({
                name: s.name,
                score: null,
                ...(s.description && { description: s.description }),
                error: String(err),
              })
            }
          }

          // Calculate cost
          const pricing = getModelPricing(job.model.id)
          // Estimate tokens - rough approximation
          const estimatedPromptTokens = 100
          const estimatedCompletionTokens = 200
          const cost = pricing
            ? (estimatedPromptTokens * pricing.prompt +
                estimatedCompletionTokens * pricing.completion) /
              1_000_000
            : 0

          const avgScore = averageOf(scores.map((each) => each.score))
          const failed = countFailed(scores)
          const symbol =
            avgScore === null
              ? 'NONE'
              : avgScore >= 0.8 && failed === 0
              ? 'PASS'
              : avgScore >= 0.5
              ? 'WARN'
              : 'FAIL'
          const score =
            formatScore(avgScore, 0) +
            (failed > 0 ? ` (${failed} of ${scores.length} scorers failed)` : '')
          log(`   ${symbol} ${job.model.name} | ${job.case.name} | ${score} | ${latencyMs}ms`)

          return {
            model: job.model,
            case: job.case,
            output: taskOutput,
            scores,
            latencyMs,
            cost,
          }
        } catch (err) {
          log(`   FAIL ${job.model.name} | ${job.case.name} | ERROR: ${err}`)

          return {
            model: job.model,
            case: job.case,
            output: null,
            scores: scorers.map((s) => ({ name: s.name, score: 0 })),
            latencyMs: Date.now() - caseStart,
            cost: 0,
            error: String(err),
          }
        }
      })
    )

    results.push(...batchResults)
  }

  // Calculate summary
  const totalTime = Date.now() - startTime
  const totalCost = results.reduce((sum, r) => sum + r.cost, 0)
  const avgScore = averageOf(results.flatMap((r) => r.scores.map((each) => each.score)))

  const failedScorers = countFailed(results.flatMap((r) => r.scores))

  // Group by model. Each case counts the same.
  const byModel: EvalSummary['byModel'] = {}
  for (const id of new Set(results.map((r) => r.model.id))) {
    const averages = results
      .filter((r) => r.model.id === id)
      .map((r) => averageOf(r.scores.map((each) => each.score)))
    byModel[id] = { avgScore: averageOf(averages), count: averages.length }
  }

  log('')
  log(`Results:`)
  log(`   Overall: ${formatScore(avgScore)}`)
  if (failedScorers > 0) {
    // The averages can look good without them
    output(`   ${quiet ? `${name}: ` : ''}Failed scorers: ${failedScorers}, not in the averages`)
  }
  log(`   Time: ${(totalTime / 1000).toFixed(1)}s`)
  log(`   Cost: $${totalCost.toFixed(4)}`)
  log('')
  log('   By Model:')
  for (const [modelId, stats] of Object.entries(byModel)) {
    log(`   - ${modelId}: ${formatScore(stats.avgScore)}`)
  }

  return {
    name,
    results,
    avgScore,
    byModel,
    failedScorers,
    totalCost,
    totalTime,
  }
}

// Re-export helpers
export { generateObject, generateText, schema }
