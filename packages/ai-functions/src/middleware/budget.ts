/**
 * budgetMiddleware — record token usage + cost into a {@link BudgetTracker}
 *
 * Replaces the post-hoc duck-typing in
 * `services-as-software/src/v3/invoke/cost-estimate.ts` with a single
 * AI-SDK-6 middleware: on `doGenerate` / `doStream` completion, read the
 * `LanguageModelV3Usage` shape directly off the result and call
 * `tracker.recordUsage(...)`. The pricing overlay is supplied via
 * `customPricing` on the {@link BudgetTracker} (or we hand the tracker the
 * pricing at construction time when the caller wants per-call isolation).
 *
 * Key V3 → BudgetTracker mapping detail: AI SDK 6 reports
 * `usage.inputTokens.total` / `usage.outputTokens.total` as
 * `number | undefined`. We coerce undefined → 0 so partial-streaming results
 * (where the upstream provider didn't emit token counts) don't blow up the
 * tracker. The `inputTokens.cacheRead` / `inputTokens.cacheWrite` breakdown
 * is *not* propagated yet — round 13+ work to add prompt-cache awareness to
 * BudgetTracker.
 *
 * The amount that OpenRouter reports in `providerMetadata` counts instead of the price list.
 *
 * `withBudget()` counts the calls of this package without this middleware. With both, a call counts once.
 *
 * Composition note: install **after** cache (so a cache hit still records
 * the cost — the wrapped result is the same regardless of which layer
 * served it) and **before** trace (so the trace event sees the final
 * computed cost via the tracker).
 *
 * @packageDocumentation
 */

import type {
  LanguageModelV3GenerateResult,
  LanguageModelV3Middleware,
  LanguageModelV3StreamPart,
  LanguageModelV3StreamResult,
  LanguageModelV3Usage,
} from '@ai-sdk/provider'
import type { BudgetTracker, ModelPricing } from '../budget.js'
import { currentCall, recordAnswer, type BudgetCall } from '../budget-context.js'
import { countOf } from '../budget-calls.js'
import { cacheTokens } from '../cache-tokens.js'
import type { AskedRequest } from '../surcharge.js'
import { reportedCost } from '../reported-cost.js'
import { unreadUsage } from '../unread-answer.js'

// ============================================================================
// Types
// ============================================================================

/**
 * Pricing overlay supplied to the middleware. Mirrors the
 * `BudgetConfig.customPricing` shape — keyed on model id, value is the
 * per-million USD rate. Sourced (in services-as-software) from the
 * `language-models/data/models.js` catalog so Llama / DeepSeek / Mistral /
 * Qwen / Grok / Perplexity Sonar all get their real per-token rate.
 */
export type PricingOverlay = Record<string, ModelPricing>

/** Options for {@link budgetMiddleware}. */
export interface BudgetMiddlewareOptions {
  /**
   * The {@link BudgetTracker} to record usage into. Required — the
   * middleware never constructs its own tracker (the tracker holds budget
   * limits + alert callbacks, which the caller owns). Use one middleware for each
   * tracker: two with the same tracker count each answer twice.
   */
  tracker: BudgetTracker
  /**
   * Pricing overlay (per-model rates). When supplied, takes precedence over
   * the BudgetTracker's `customPricing` and the known prices for any matching
   * model id. Extends pricing without mutating the tracker. While a stream runs,
   * `withBudget()` counts it with its own prices, and with these from its end on.
   */
  pricing?: PricingOverlay
  /**
   * Optional override for the model id reported to the tracker. Defaults to
   * `model.modelId` (the wrapped model's underlying id). Pass an alias
   * (`'sonnet'`, `'opus'`) to bridge to the alias-based pricing tables.
   */
  modelIdOverride?: string
}

// ============================================================================
// Helpers
// ============================================================================

function coerceUsage(usage: LanguageModelV3Usage | undefined): {
  inputTokens: number
  outputTokens: number
} {
  if (!usage) return { inputTokens: 0, outputTokens: 0 }
  return {
    inputTokens: countOf(usage.inputTokens) ?? 0,
    outputTokens: countOf(usage.outputTokens) ?? 0,
  }
}

const priceIn = (pricing: PricingOverlay | undefined, model: string): ModelPricing | undefined =>
  pricing && Object.hasOwn(pricing, model) ? pricing[model] : undefined

function record(
  tracker: BudgetTracker,
  pricing: PricingOverlay | undefined,
  modelId: string,
  usage: LanguageModelV3Usage | undefined,
  providerMetadata: unknown,
  around: BudgetCall | undefined,
  request: AskedRequest,
  provider: string | undefined
): void {
  const { inputTokens, outputTokens } = coerceUsage(usage)
  const charged = reportedCost(providerMetadata)
  if (inputTokens === 0 && outputTokens === 0 && charged === undefined) return
  const recorded = {
    inputTokens,
    ...cacheTokens({ usage, providerMetadata }, request),
    outputTokens,
    model: modelId,
    provider,
    reportedCost: charged,
    pricing: priceIn(pricing, modelId),
  }
  recordAnswer({ around, answer: usage }, () => tracker.recordUsage(recorded))
}

// ============================================================================
// Middleware
// ============================================================================

/**
 * Build a budget middleware for `wrapLanguageModel`. Records
 * {@link LanguageModelV3Usage} into the supplied {@link BudgetTracker} on
 * every successful `doGenerate` / `doStream` completion. Errors from the
 * downstream model propagate unchanged. An error counts only if it has an
 * answer with its usage, such as a refusal of OpenAI.
 *
 * For streaming calls, we accumulate the final `usage` from the `'finish'`
 * stream part (per the V3 spec, the final `'finish'` event carries the
 * authoritative usage shape) and record once on stream end.
 *
 * @example
 * ```ts
 * import { wrapLanguageModel } from 'ai'
 * import { BudgetTracker, budgetMiddleware } from 'ai-functions'
 *
 * const tracker = new BudgetTracker({ maxCost: 1.0 })
 * const model = wrapLanguageModel({
 *   model: openai('gpt-4o'),
 *   middleware: budgetMiddleware({ tracker }),
 * })
 * ```
 */
export function budgetMiddleware(options: BudgetMiddlewareOptions): LanguageModelV3Middleware {
  const { tracker, pricing, modelIdOverride } = options
  return {
    specificationVersion: 'v3',
    async wrapGenerate({ doGenerate, model, params }) {
      const around = currentCall()
      const modelId = modelIdOverride ?? model.modelId
      let result: LanguageModelV3GenerateResult
      try {
        result = await doGenerate()
      } catch (error) {
        const usage = unreadUsage(error)
        if (usage) {
          const provider = modelIdOverride ? undefined : model?.provider
          const recorded = {
            ...usage,
            model: modelId,
            provider,
            pricing: priceIn(pricing, modelId),
          }
          recordAnswer({ around, answer: error }, () => tracker.recordUsage(recorded))
        }
        throw error
      }
      const request = { provider: model?.provider, providerOptions: params?.providerOptions }
      // An override can be an alias
      const provider = modelIdOverride ? undefined : model?.provider
      const { usage, providerMetadata } = result
      record(tracker, pricing, modelId, usage, providerMetadata, around, request, provider)
      return result
    },
    async wrapStream({ doStream, model, params }) {
      const around = currentCall()
      const result = await doStream()
      const modelId = modelIdOverride ?? model.modelId
      let finalUsage: LanguageModelV3Usage | undefined
      let finalMetadata: unknown
      const transformedStream = result.stream.pipeThrough(
        new TransformStream<LanguageModelV3StreamPart, LanguageModelV3StreamPart>({
          transform(chunk, controller) {
            if (chunk.type === 'finish') {
              finalUsage = chunk.usage
              finalMetadata = chunk.providerMetadata
            }
            controller.enqueue(chunk)
          },
          flush() {
            const request = { provider: model?.provider, providerOptions: params?.providerOptions }
            const provider = modelIdOverride ? undefined : model?.provider
            record(tracker, pricing, modelId, finalUsage, finalMetadata, around, request, provider)
          },
        })
      )
      const wrapped: LanguageModelV3StreamResult = {
        ...result,
        stream: transformedStream,
      }
      return wrapped
    },
  }
}

// Re-export to make the result type available to consumers writing custom
// middleware chains.
export type { LanguageModelV3GenerateResult }
