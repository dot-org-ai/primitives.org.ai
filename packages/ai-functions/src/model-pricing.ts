/**
 * The price of a model by name, for everything here that counts costs.
 *
 * @packageDocumentation
 */

import { ALIASES, list } from 'language-models'
import type { ModelPricing } from './budget.js'

/** Models that the `language-models` catalog may lack, by the name their provider gave them */
const OTHER_PRICING: Record<string, ModelPricing> = {
  // OpenAI models
  'gpt-4o': { inputPricePerMillion: 2.5, outputPricePerMillion: 10 },
  'gpt-4o-mini': { inputPricePerMillion: 0.15, outputPricePerMillion: 0.6 },
  'gpt-4-turbo': { inputPricePerMillion: 10, outputPricePerMillion: 30 },
  'gpt-4': { inputPricePerMillion: 30, outputPricePerMillion: 60 },
  'gpt-3.5-turbo': { inputPricePerMillion: 0.5, outputPricePerMillion: 1.5 },
  o1: { inputPricePerMillion: 15, outputPricePerMillion: 60 },
  'o1-mini': { inputPricePerMillion: 3, outputPricePerMillion: 12 },
  'o1-preview': { inputPricePerMillion: 15, outputPricePerMillion: 60 },
  'o3-mini': { inputPricePerMillion: 1.1, outputPricePerMillion: 4.4 },

  // Anthropic models
  'claude-opus-4-20250514': { inputPricePerMillion: 15, outputPricePerMillion: 75 },
  'claude-sonnet-4-20250514': { inputPricePerMillion: 3, outputPricePerMillion: 15 },
  'claude-3-5-sonnet-latest': { inputPricePerMillion: 3, outputPricePerMillion: 15 },
  'claude-3-5-haiku-latest': { inputPricePerMillion: 0.25, outputPricePerMillion: 1.25 },
  'claude-3-opus-20240229': { inputPricePerMillion: 15, outputPricePerMillion: 75 },
  'claude-3-sonnet-20240229': { inputPricePerMillion: 3, outputPricePerMillion: 15 },
  'claude-3-haiku-20240307': { inputPricePerMillion: 0.25, outputPricePerMillion: 1.25 },

  // Google models
  'gemini-2.0-flash': { inputPricePerMillion: 0.1, outputPricePerMillion: 0.4 },
  'gemini-1.5-pro': { inputPricePerMillion: 1.25, outputPricePerMillion: 5 },
  'gemini-1.5-flash': { inputPricePerMillion: 0.075, outputPricePerMillion: 0.3 },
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
let catalog: Map<string, ModelPricing> | undefined

function readCatalog(): Map<string, ModelPricing> {
  const prices = new Map<string, ModelPricing>()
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
    prices.set(name, price)
    if (!prices.has(withoutProvider(name))) prices.set(withoutProvider(name), price)
  }
  return prices
}

/**
 * The catalog price of a normalized name: an id, or an alias of a model of the same provider. Without
 * a provider the alias comes first: `sonar` is Sonar Pro, not `perplexity/sonar`.
 */
function catalogPricing(name: string): ModelPricing | undefined {
  catalog ??= readCatalog()
  const bare = withoutProvider(name)
  const alias = Object.hasOwn(ALIASES, bare) ? normalize(ALIASES[bare]!) : undefined
  if (bare === name) return catalog.get(alias ?? name)
  return (
    catalog.get(name) ??
    catalog.get(bare) ??
    (alias?.startsWith(name.slice(0, -bare.length)) ? catalog.get(alias) : undefined)
  )
}

/**
 * The list price of a model, or `undefined` if it is unknown.
 *
 * Prices come from the `language-models` catalog, by full id (`'anthropic/claude-opus-4.5'`) or by
 * alias (`'opus'`). Case, `provider:` instead of `provider/`, a missing provider, dashes for dots
 * and a release date at the end (`'claude-opus-4-5-20251101'`) do not matter. A few older models
 * outside the catalog are known too.
 */
export function findModelPricing(model: string): ModelPricing | undefined {
  const name = normalize(model)
  const found = catalogPricing(name)
  if (found) return found

  const other = withoutProvider(model.trim().toLowerCase().replace(':', '/'))
  if (Object.hasOwn(OTHER_PRICING, other)) return OTHER_PRICING[other]

  return catalogPricing(name.replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, ''))
}
