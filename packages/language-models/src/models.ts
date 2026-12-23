/**
 * Model listing and resolution
 */

import models from '../data/models.js'
import { ALIASES } from './aliases.js'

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
}

export interface ModelInfo {
  id: string
  name: string
  description?: string
  context_length: number
  pricing: {
    prompt: string
    completion: string
    /** Dollars per request, on top of the tokens */
    request?: string
    /** Other prices for some requests, such as those with a prompt of at least `min_prompt_tokens` */
    overrides?: PriceOverride[]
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

/** A model that nobody means by a part of its name: a variant, a restricted one, or one for images or audio */
const isSpecial = (model: ModelInfo): boolean =>
  isVariant(model) ||
  RESTRICTED.test(model.id) ||
  (model.architecture?.output_modalities ?? []).some((kind) => kind !== 'text')

/** `gpt-6.2-astra-pro` is an edition of `gpt-6.2-astra`, but `muse-ember-1.1` is a newer `muse-ember` */
const isEditionOf = (model: ModelInfo, base: ModelInfo): boolean =>
  model.id.startsWith(`${base.id}-`) && !/^v?\d/.test(model.id.slice(base.id.length + 1))

/**
 * Resolve a model alias or partial name to a full model ID
 *
 * Resolution order:
 * 1. Check aliases (e.g., 'opus' -> 'anthropic/claude-opus-4.5')
 * 2. Check if it's already a full ID (contains '/')
 * 3. Search for the newest matching model without `added`, so that a name keeps its model when the
 *    list gets newer ones
 * 4. Search the other models: first for the whole name, then for the newest one that is not special,
 *    and rather `gpt-6.2-astra` than `gpt-6.2-astra-pro`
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
  const newest = matches.find((m) => !isSpecial(m))
  const firstMatch =
    matches.find((m) => !m.added) ??
    matches.find((m) => m.id.slice(m.id.indexOf('/') + 1).toLowerCase() === normalized) ??
    (newest && matches.find((m) => isEditionOf(newest, m))) ??
    newest ??
    matches[0]
  if (firstMatch) {
    return firstMatch.id
  }

  // Return as-is if nothing found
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
