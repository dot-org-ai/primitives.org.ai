/**
 * Model listing and resolution
 */

import models from '../data/models.js'
import { ALIASES } from './aliases.js'
import { workersAIName } from './workers-ai.js'

/**
 * Provider endpoint information for direct API access
 */
export interface ProviderEndpoint {
  /** Provider's API base URL (e.g., https://api.anthropic.com/v1) */
  baseUrl: string
  /** Provider's model ID (e.g., claude-opus-4-5-20251101) */
  modelId: string
}

/** The prices of a request that meets all conditions, in dollars per token as in `pricing` */
export interface PriceOverride {
  min_prompt_tokens?: number
  /** The days and hours of these prices, such as `['monday']`, and `100` for 01:00 */
  utc_days?: string[]
  utc_start?: number
  utc_end?: number
  prompt?: string
  completion?: string
  input_cache_read?: string
  input_cache_write?: string
}

export interface ModelInfo {
  id: string
  name: string
  description?: string
  context_length: number
  pricing: {
    prompt: string
    completion: string
    /** Dollars per input token that the provider reads from its cache */
    input_cache_read?: string
    /** Dollars per input token that the provider writes to its cache */
    input_cache_write?: string
    /** Dollars per request, on top of the tokens */
    request?: string
    /** Other prices for some requests, such as those with a prompt of at least `min_prompt_tokens` */
    overrides?: PriceOverride[]
  }
  /** What the main host of the model on OpenRouter allows. `null` if it does not say. */
  top_provider?: {
    context_length?: number | null
    /** The most tokens of one answer */
    max_completion_tokens?: number | null
    is_moderated?: boolean
  }
  architecture?: {
    modality: string
    input_modalities: string[]
    output_modalities: string[]
  }
  /** Provider slug (e.g., 'anthropic', 'openai', 'google') */
  provider?: string
  /** Provider's native model ID for direct API calls */
  provider_model_id?: string
  /** Provider endpoint info for direct routing */
  endpoint?: ProviderEndpoint
  /** The day on which the list first had this model. The oldest models of the list have none. */
  added?: string
  /** OpenRouter no longer has this model. Its price and details are the last known ones. */
  delisted?: boolean
}

/**
 * List all available models
 */
export function list(): ModelInfo[] {
  return models
}

/**
 * Get a model by exact ID
 */
export function get(id: string): ModelInfo | undefined {
  return models.find((m) => m.id === id)
}

/**
 * Search models by query string
 * Searches in id and name fields
 */
export function search(query: string): ModelInfo[] {
  const q = query.toLowerCase()
  return models.filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
}

/** `anthropic/claude-opus-4.5:batch` for a batch, or `~anthropic/claude-opus-latest` for the newest */
export const isVariant = ({ id }: ModelInfo): boolean => id.includes(':') || id.startsWith('~')

/** Models that only approved organizations may use */
const RESTRICTED = /\b(cyber|mythos)\b/

/** Whether it can give something other than text, such as images */
export const givesMedia = (model: ModelInfo): boolean =>
  (model.architecture?.output_modalities ?? []).some((kind) => kind !== 'text')

/** A model that nobody means by a part of its name: a variant, a restricted one, or one for images or audio */
const isSpecial = (model: ModelInfo): boolean =>
  isVariant(model) || RESTRICTED.test(model.id) || givesMedia(model)

/** Whether a word in the id or name of the model starts with this: `gpt-6` or `sol`, but not `ol` */
const startsWord = (text: string, { id, name }: ModelInfo): boolean =>
  [id, name].some((full) => {
    const lower = full.toLowerCase()
    for (let at = lower.indexOf(text); at >= 0; at = lower.indexOf(text, at + 1)) {
      if (at === 0 || !/[a-z0-9]/.test(lower[at - 1]!)) return true
    }
    return false
  })

/** The models that fit a short name best: normal ones, or else special ones */
function fitting(normalized: string): ModelInfo[] {
  const fits = search(normalized).filter((m) => startsWord(normalized, m))
  const normal = fits.filter((m) => !isSpecial(m))
  if (normal.length > 0) return normal
  const noVariants = fits.filter((m) => !isVariant(m))
  return noVariants.length > 0 ? noVariants : fits
}

/**
 * The models that a short name can mean: the one that `resolve()` finds, or all that fit if it finds
 * none, such as each `openai/gpt-6…` for `gpt-6`. Empty for a full ID, and for a text that no word in the
 * name of a model starts with.
 */
export function modelsFor(name: string): ModelInfo[] {
  const normalized = name.toLowerCase().trim()
  if (!normalized || normalized.includes('/')) return []
  const model = get(resolve(name))
  if (!model) return fitting(normalized)
  return Object.hasOwn(ALIASES, normalized) || startsWord(normalized, model) ? [model] : []
}

/**
 * Resolve a model alias or partial name to a full model ID
 *
 * Resolution order:
 * 1. Check aliases (e.g., 'opus' -> 'anthropic/claude-opus-4.5')
 * 2. Check if it's already a full ID (contains '/')
 * 3. Search for the newest matching model without `added`, so that a name keeps its model when the
 *    list gets newer ones
 * 4. Search the other models for the whole name, then for a part of it if only one normal model fits.
 *    `gpt-6` could be several, so it is returned as it is.
 *
 * @example
 * resolve('opus')           // 'anthropic/claude-opus-4.5'
 * resolve('gpt-4o')         // 'openai/gpt-4o'
 * resolve('claude-sonnet')  // 'anthropic/claude-sonnet-4.5'
 * resolve('llama-70b')      // 'meta-llama/llama-3.3-70b-instruct'
 */
export function resolve(input: string): string {
  const normalized = input.toLowerCase().trim()

  // Check aliases first
  if (Object.hasOwn(ALIASES, normalized)) {
    return ALIASES[normalized]!
  }

  // Already a full ID with provider prefix
  if (input.includes('/')) {
    // Verify it exists or return as-is
    const model = get(input)
    return model?.id || input
  }

  // Search for matching model
  const matches = search(normalized)
  const firstMatch =
    matches.find((m) => !m.added) ??
    matches.find((m) => m.id.slice(m.id.indexOf('/') + 1).toLowerCase() === normalized)
  if (firstMatch) {
    return firstMatch.id
  }

  const [only, ...others] = fitting(normalized)
  if (only && others.length === 0 && !isSpecial(only)) return only.id

  // Return as-is if nothing or no single model is found
  return input
}

/**
 * Providers that support direct SDK access (not via OpenRouter)
 * These providers have special capabilities like MCP, extended thinking, etc.
 */
export const DIRECT_PROVIDERS = ['openai', 'anthropic', 'google'] as const
export type DirectProvider = (typeof DIRECT_PROVIDERS)[number]

/**
 * Result of resolving a model with provider routing info
 */
export interface ResolvedModel {
  /** OpenRouter-style model ID (e.g., 'anthropic/claude-opus-4.5') */
  id: string
  /** Provider slug (e.g., 'anthropic', 'openai', 'google') */
  provider: string
  /** Provider's native model ID (e.g., 'claude-opus-4-5-20251101') */
  providerModelId?: string
  /** Whether this provider supports direct SDK routing */
  supportsDirectRouting: boolean
  /** Full model info if available */
  model?: ModelInfo
}

/**
 * Resolve a model alias and get full routing information
 *
 * The provider of a model on Workers AI, such as `@cf/meta/x` or `workers-ai/@cf/meta/x`, is
 * `cloudflare`. Throws for `workers-ai/` without `@cf/` or `@hf/`, because no such model exists, and
 * for a name on Workers AI that could change the address of a request. Before you put another name
 * in an address, check it with `checkModelName()` of `language-models/addresses`.
 *
 * @example
 * const info = resolveWithProvider('opus')
 * // {
 * //   id: 'anthropic/claude-opus-4.5',
 * //   provider: 'anthropic',
 * //   providerModelId: 'claude-opus-4-5-20251101',
 * //   supportsDirectRouting: true,
 * //   model: { ... }
 * // }
 */
export function resolveWithProvider(input: string): ResolvedModel {
  const onWorkersAI = workersAIName(input)
  if (onWorkersAI) {
    return {
      id: onWorkersAI,
      provider: 'cloudflare',
      providerModelId: onWorkersAI,
      supportsDirectRouting: false,
    }
  }

  const id = resolve(input)
  const model = get(id)

  // Extract provider from ID (e.g., 'anthropic' from 'anthropic/claude-opus-4.5')
  const slashIndex = id.indexOf('/')
  const provider = slashIndex > 0 ? id.substring(0, slashIndex) : 'unknown'

  const supportsDirectRouting = (DIRECT_PROVIDERS as readonly string[]).includes(provider)

  const result: ResolvedModel = { id, provider, supportsDirectRouting }
  if (model) result.model = model
  if (model?.provider_model_id) result.providerModelId = model.provider_model_id
  return result
}
