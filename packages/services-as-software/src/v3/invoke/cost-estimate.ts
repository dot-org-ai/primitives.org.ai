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
 * Prices come from the `language-models` catalog, by full id
 * (`'anthropic/claude-opus-4.5'`) or by alias (`'opus'`). A name that the
 * catalog lacks gets the default price of the {@link BudgetTracker}, which
 * knows some older provider ids. Any other name gets Sonnet rates and one
 * `console.warn`. The tracker's own `'default'` rate is lower, and an estimate
 * should rather be too high.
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
 * Returns USD as a `number` — sub-cent precision is preserved by the caller
 * via `usdToMicroCents` when settling into a {@link Money} amount. The
 * signature is unchanged from the round-7/8 surface so callers in
 * `cascade-walker.ts` and `evaluator-panel.ts` need no churn.
 *
 * @packageDocumentation
 */

import { BudgetTracker, type ModelPricing } from 'ai-functions'
import { ALIASES, list } from 'language-models'

// ============================================================================
// Pricing
// ============================================================================

/** The rate for a model whose price is unknown. */
const SONNET_PRICING: ModelPricing = {
  inputPricePerMillion: 3,
  outputPricePerMillion: 15,
}

/** Catalog prices by model id. The catalog has dollars per token, as strings. */
const CATALOG_PRICING = new Map<string, ModelPricing>()
for (const { id, pricing } of list()) {
  const prompt = Number(pricing.prompt)
  const completion = Number(pricing.completion)
  // A router has the price -1, because its price depends on the model it picks
  if (!(prompt >= 0 && completion >= 0)) continue
  CATALOG_PRICING.set(id, {
    inputPricePerMillion: prompt * 1_000_000,
    outputPricePerMillion: completion * 1_000_000,
  })
}

/**
 * Models the BudgetTracker default pricing table already knows about
 * (verbatim from `ai-functions/src/budget.ts` DEFAULT_MODEL_PRICING). We
 * use this as a recognised-set so `estimateCostFromUsage` doesn't warn for
 * a perfectly valid full-id model that ships out of the box.
 */
const BUDGET_TRACKER_KNOWN_MODELS: ReadonlySet<string> = new Set([
  'gpt-4o',
  'gpt-4o-mini',
  'gpt-4-turbo',
  'gpt-4',
  'gpt-3.5-turbo',
  'o1',
  'o1-mini',
  'o1-preview',
  'o3-mini',
  'claude-opus-4-20250514',
  'claude-sonnet-4-20250514',
  'claude-3-5-sonnet-latest',
  'claude-3-5-haiku-latest',
  'claude-3-opus-20240229',
  'claude-3-sonnet-20240229',
  'claude-3-haiku-20240307',
  'gemini-2.0-flash',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
])

/**
 * Set of model names we have already warned about. Prevents log spam when
 * the cascade fires the same unknown model dozens of times in one process.
 */
const _warnedUnknownModels: Set<string> = new Set()

/** The price of `model`, or undefined when the BudgetTracker has it. */
function pricingFor(model: string): ModelPricing | undefined {
  const found = CATALOG_PRICING.get(model) ?? CATALOG_PRICING.get(ALIASES[model] ?? '')
  if (found || BUDGET_TRACKER_KNOWN_MODELS.has(model)) return found
  warnUnknownModelOnce(model)
  return SONNET_PRICING
}

/**
 * Emit a one-time `console.warn` for an unrecognised model. Subsequent calls
 * with the same name are silent.
 */
function warnUnknownModelOnce(model: string): void {
  if (_warnedUnknownModels.has(model)) return
  _warnedUnknownModels.add(model)
  console.warn(
    `[services-as-software/cost-estimate] Unknown model '${model}' — falling back to ` +
      `Sonnet pricing ($3/M input, $15/M output).`
  )
}

// ============================================================================
// Public surface
// ============================================================================

/**
 * Estimate the USD cost of a single LLM call, given the AI SDK's `usage`
 * shape and the model name.
 *
 *   - Known model (`language-models` id or alias, or a BudgetTracker default)
 *     → its price.
 *   - Unknown model → Sonnet rates ($3/M input, $15/M output) with a one-time
 *     `console.warn` per name.
 *   - Missing/zero token counts → flat $0.001 placeholder (preserves the
 *     legacy round-7/8 behaviour for tool-only Code-step or smoke-test
 *     mocks that never round-tripped to a model).
 *
 * Returns USD as a `number`. The caller (`cascade-walker.ts`,
 * `evaluator-panel.ts`) converts to a `Money` micro-cents bigint via
 * `usdToMicroCents` at emission time.
 *
 * Synchronous by design — runs inside the cascade walker's hot loop and
 * inside `evaluator-panel.run`'s `Promise.all`. A fresh `BudgetTracker` is
 * instantiated per call (cheap; a few field initialisations).
 */
export function estimateCostFromUsage(usage: unknown, model?: string): number {
  if (!usage || typeof usage !== 'object') {
    return 0.001
  }
  const u = usage as { inputTokens?: number; outputTokens?: number }
  const inT = typeof u.inputTokens === 'number' ? u.inputTokens : 0
  const outT = typeof u.outputTokens === 'number' ? u.outputTokens : 0
  if (inT === 0 && outT === 0) {
    return 0.001
  }

  const modelName = model ?? 'sonnet'
  const pricing = pricingFor(modelName)
  const tracker = new BudgetTracker(pricing ? { customPricing: { [modelName]: pricing } } : {})
  tracker.recordUsage({ inputTokens: inT, outputTokens: outT, model: modelName })
  return tracker.getTotalCost()
}
