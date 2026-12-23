/**
 * cost-estimate — shared LLM-cost heuristic used across the v3 invoke
 * machinery (cascade walker, evaluator panel).
 *
 * **Modern path (round 14+):** new code should prefer wrapping the model
 * with `wrapForV3({ budget: { tracker } })` from `ai-functions`. That uses
 * the AI SDK 6 `LanguageModelV3Middleware` `budgetMiddleware` to record
 * usage directly off the model result, without the post-hoc duck-typing
 * this module performs. This file is kept as the fallback path for
 * non-wrapped model calls (legacy callers, tools that bypass the wrap
 * chain). Round-15+ work will migrate `cascade-walker.ts` and
 * `evaluator-panel.ts` to `wrapForV3` directly; until then the surface
 * here stays unchanged.
 *
 * Prices come from `findModelPricing` in `ai-functions`, which the {@link BudgetTracker} uses too. A
 * name it does not know gets Sonnet rates and one `console.warn`. The tracker's own rate for such a
 * name is lower, and an estimate should rather be too high.
 *
 * The function stays **synchronous** (no `await`) because it is called from
 * the cascade walker's hot loop and from `evaluator-panel.run`'s persona
 * dispatch — both of which are already inside `await` blocks for the upstream
 * `generateObject`/`generateText` call. A fresh per-call `BudgetTracker` is
 * cheap (a few field initialisations); we don't share trackers across calls
 * because each call wants its own isolated cost number, and aggregate cost
 * tracking already happens at the {@link InvocationHandle} layer via
 * `cost-incurred` events.
 *
 * Returns USD as a `number`, which `cost-incurred` events have as `costUsd`. The
 * signature is unchanged from the round-7/8 surface so callers in
 * `cascade-walker.ts` and `evaluator-panel.ts` need no churn.
 *
 * @packageDocumentation
 */

import {
  BudgetTracker,
  cacheTokens,
  findModelPricing,
  reportedCost,
  type ModelPricing,
} from 'ai-functions'

// ============================================================================
// Pricing
// ============================================================================

/** The rate for a model whose price is unknown. */
const SONNET_PRICING: ModelPricing = {
  inputPricePerMillion: 3,
  outputPricePerMillion: 15,
}

/**
 * Set of model names we have already warned about. Prevents log spam when
 * the cascade fires the same unknown model dozens of times in one process.
 */
const _warnedUnknownModels: Set<string> = new Set()

/**
 * Emit a one-time `console.warn` for an unrecognised model. Subsequent calls
 * with the same name are silent.
 */
function warnUnknownModelOnce(model: string, assumed?: string): void {
  if (_warnedUnknownModels.has(model)) return
  _warnedUnknownModels.add(model)
  console.warn(
    `[services-as-software/cost-estimate] Unknown model '${model}' — ` +
      (assumed
        ? `assuming the price of ${assumed}.`
        : `falling back to Sonnet pricing ($3/M input, $15/M output).`)
  )
}

// ============================================================================
// Public surface
// ============================================================================

/**
 * Estimate the USD cost of a single LLM call, given the AI SDK's `usage`
 * shape and the model name.
 *
 *   - An amount in `providerMetadata` that the provider charged, as OpenRouter reports it → that amount.
 *   - Known model (see `findModelPricing` in `ai-functions`)
 *     → its price.
 *   - Tokens read from a cache or written to it → their own prices if the list has them, else that of the
 *     input. See `cacheTokens` in `ai-functions` for where they are known.
 *   - A part of a name, such as `gpt-6` → the price that `findModelPricing` assumes, with a one-time
 *     `console.warn` per name.
 *   - Unknown model → Sonnet rates ($3/M input, $15/M output) with a one-time
 *     `console.warn` per name.
 *   - Missing/zero token counts → flat $0.001 placeholder (preserves the
 *     legacy round-7/8 behaviour for tool-only Code-step or smoke-test
 *     mocks that never round-tripped to a model).
 *
 * Returns USD as a `number`.
 *
 * Synchronous by design — runs inside the cascade walker's hot loop and
 * inside `evaluator-panel.run`'s `Promise.all`. A fresh `BudgetTracker` is
 * instantiated per call (cheap; a few field initialisations).
 */
export function estimateCostFromUsage(
  usage: unknown,
  model?: string,
  providerMetadata?: unknown
): number {
  const charged = reportedCost(providerMetadata)
  if (charged !== undefined) return charged

  if (!usage || typeof usage !== 'object') {
    return 0.001
  }
  const u = usage as { inputTokens?: number; outputTokens?: number }
  const inT = typeof u.inputTokens === 'number' ? u.inputTokens : 0
  const outT = typeof u.outputTokens === 'number' ? u.outputTokens : 0
  if (inT === 0 && outT === 0) {
    return 0.001
  }

  const name = model ?? 'sonnet'
  const known = findModelPricing(name)
  let pricing = known
  if (!pricing) {
    warnUnknownModelOnce(name)
    pricing = SONNET_PRICING
  } else if (pricing.assumedModel) {
    warnUnknownModelOnce(name, pricing.assumedModel)
  }
  // The tracker finds the price of a known model itself, and adds what a faster tier or a region costs
  const isKnown = known && !known.assumedModel
  const tracker = new BudgetTracker(isKnown ? {} : { customPricing: { [name]: pricing } })
  tracker.recordUsage({
    inputTokens: inT,
    ...cacheTokens({ usage, providerMetadata }),
    outputTokens: outT,
    model: name,
  })
  return tracker.getTotalCost()
}

/**
 * Whether the provider reported neither what the call cost nor all of its usage, so that
 * {@link estimateCostFromUsage} can only guess.
 */
export function isEstimated(call: { usage?: unknown; providerMetadata?: unknown }): boolean {
  if (reportedCost(call.providerMetadata) !== undefined) return false
  const { inputTokens, outputTokens } = (call.usage ?? {}) as Record<string, unknown>
  // Every call sends a prompt, so 0 input tokens only means that nobody counted them
  return !inputTokens || typeof inputTokens !== 'number' || typeof outputTokens !== 'number'
}

/**
 * Estimate the USD cost of the model calls of a tool loop: the sum of {@link estimateCostFromUsage} of
 * each. A sum of their tokens would get the price for long prompts too early.
 */
export function estimateCostFromSteps(
  steps: ReadonlyArray<{ usage?: unknown; providerMetadata?: unknown }>,
  model?: string
): number {
  return steps.reduce(
    (sum, { usage, providerMetadata }) =>
      sum + estimateCostFromUsage(usage, model, providerMetadata),
    0
  )
}
