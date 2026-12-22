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
 * (`'anthropic/claude-opus-4.5'`) or by alias (`'opus'`). Case, `provider:`
 * instead of `provider/`, a missing provider, dashes for dots and a release
 * date at the end (`'claude-opus-4-5-20251101'`) do not matter. A name that the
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

/** One spelling for all forms of a model name: `Anthropic:claude-opus-4.5` -> `anthropic/claude-opus-4-5` */
function normalize(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replace(/^([^/:]+):/, '$1/')
    .replace(/[.@]/g, '-')
}

/** `anthropic/claude-opus-4-5` -> `claude-opus-4-5` */
const withoutProvider = (name: string): string => name.slice(name.indexOf('/') + 1)

/** Catalog prices by normalized id, with and without the provider. */
const CATALOG_PRICING = new Map<string, ModelPricing>()
for (const { id, pricing } of list()) {
  const prompt = Number(pricing.prompt)
  const completion = Number(pricing.completion)
  // A router has the price -1, because its price depends on the model it picks
  if (!(prompt >= 0 && completion >= 0)) continue
  // The catalog has dollars per token
  const price = {
    inputPricePerMillion: prompt * 1_000_000,
    outputPricePerMillion: completion * 1_000_000,
  }
  const name = normalize(id)
  CATALOG_PRICING.set(name, price)
  if (!CATALOG_PRICING.has(withoutProvider(name))) CATALOG_PRICING.set(withoutProvider(name), price)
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

/**
 * The catalog price of a normalized name: an id, or an alias of a model of the same provider. Without
 * a provider the alias comes first: `sonar` is Sonar Pro, not `perplexity/sonar`.
 */
function catalogPricing(name: string): ModelPricing | undefined {
  const bare = withoutProvider(name)
  const alias = Object.hasOwn(ALIASES, bare) ? normalize(ALIASES[bare]!) : undefined
  if (bare === name) return CATALOG_PRICING.get(alias ?? name)
  return (
    CATALOG_PRICING.get(name) ??
    CATALOG_PRICING.get(bare) ??
    (alias?.startsWith(name.slice(0, -bare.length)) ? CATALOG_PRICING.get(alias) : undefined)
  )
}

/** The name to record usage under, and its price unless the BudgetTracker has it. */
function pricingFor(model: string): { name: string; pricing?: ModelPricing } {
  const name = normalize(model)
  const found = catalogPricing(name)
  if (found) return { name, pricing: found }

  const tracked = withoutProvider(model.trim().toLowerCase().replace(':', '/'))
  if (BUDGET_TRACKER_KNOWN_MODELS.has(tracked)) return { name: tracked }

  const dateless = catalogPricing(name.replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, ''))
  if (dateless) return { name, pricing: dateless }

  warnUnknownModelOnce(model)
  return { name, pricing: SONNET_PRICING }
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

  const { name, pricing } = pricingFor(model ?? 'sonnet')
  const tracker = new BudgetTracker(pricing ? { customPricing: { [name]: pricing } } : {})
  tracker.recordUsage({ inputTokens: inT, outputTokens: outT, model: name })
  return tracker.getTotalCost()
}
