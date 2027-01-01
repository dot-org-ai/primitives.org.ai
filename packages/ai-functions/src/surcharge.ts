/**
 * What a provider charges above the list price: for a faster tier, and for work in one region.
 *
 * @see https://platform.claude.com/docs/en/about-claude/pricing#fast-mode-pricing
 * @see https://platform.claude.com/docs/en/about-claude/pricing#data-residency-pricing
 * @see https://developers.openai.com/api/docs/pricing
 * @packageDocumentation
 */

import { ALIASES, get } from 'language-models'

/** How an answer was made, if that costs more than the list price */
export interface Surcharged {
  /** The faster tier, by the name that the provider gives it: `fast`, `priority` or `ultrafast` */
  serviceTier?: string | undefined
  /** Whether the provider did the work in one region only, for which it can charge more */
  isRegional?: boolean | undefined
}

/** OpenAI has renamed `priority` to `fast`, and older models still answer with the old name */
const FASTER = new Set(['fast', 'priority', 'ultrafast'])

/** OpenAI charges 10% more in a region for models from March 5, 2026 on. These are older. */
const BEFORE_REGIONS =
  /^(gpt-[34]|gpt-oss|gpt-audio|chatgpt-|codex-|o\d|gpt-5(?!-([4-9]|\d\d)(?!\d)))/

function tierFactor(model: string, tier: string | undefined): number {
  if (!tier || !FASTER.has(tier)) return 1
  if (/claude|opus|sonnet|haiku|fable|mythos/.test(model)) return tier === 'fast' ? 2 : 1
  // Lower for some models until March 2027
  if (tier === 'ultrafast') return 6
  if (/^gpt-(6|5-[12346](?!\d))/.test(model)) return 2
  if (/^gpt-4-1(?!\d)/.test(model)) return 1.75
  if (/^gpt-4o/.test(model)) return 1.7
  // That of gpt-5.5, the highest in the list, for models without a price there too
  return 2.5
}

/**
 * By how much to multiply the list price of a model, for a budget of your own. `BudgetTracker` does it itself.
 *
 * @example
 * ```ts
 * const cost = listCost * surcharge('gpt-5.4', cacheTokens(step))
 * ```
 */
export function surcharge(model: string, { serviceTier, isRegional }: Surcharged): number {
  const given = model.trim().toLowerCase()
  const bare = given.replace(/^openai[/:]/, '')
  // `o3` is an alias of a newer model, and has its price. `openai:o3` is the old model itself.
  const isAlias = Object.hasOwn(ALIASES, bare) && (bare === given || !get(`openai/${bare}`))
  const name = (isAlias ? ALIASES[bare]! : bare).replace(/\./g, '-').replace(/^openai[/:]/, '')
  return tierFactor(name, serviceTier) * (isRegional && !BEFORE_REGIONS.test(name) ? 1.1 : 1)
}

const fasterTier = (tier: unknown): Surcharged =>
  typeof tier === 'string' && FASTER.has(tier) ? { serviceTier: tier } : {}

/** From the usage in the JSON of Anthropic. Its `service_tier` is for capacity that is paid for in advance. */
export function surchargedUsage(usage: unknown): Surcharged {
  const { speed, inference_geo: geo } = (usage ?? {}) as Record<string, unknown>
  return { ...fasterTier(speed), ...(geo === 'us' && { isRegional: true }) }
}

/** From the JSON of OpenAI, which has the tier next to the usage */
export const surchargedAnswer = (body: unknown): Surcharged =>
  fasterTier(((body ?? {}) as Record<string, unknown>)['service_tier'])

/** What the AI SDK gives a model, and the name of its provider */
export interface AskedRequest {
  provider?: unknown
  providerOptions?: unknown
}

type ByProvider = Record<string, Record<string, unknown> | null | undefined> | null | undefined

/** The tier and the region that a request asks for. Only the packages that read these options count. */
export function surchargedRequest({ provider, providerOptions }: AskedRequest): Surcharged {
  const name = typeof provider === 'string' ? provider : ''
  const options = providerOptions as ByProvider
  if (name.includes('bedrock')) return {}
  if (name.includes('anthropic')) {
    const { speed, inferenceGeo } = options?.['anthropic'] ?? {}
    return surchargedUsage({ speed, inference_geo: inferenceGeo })
  }
  // createOpenAI({ name: 'x' }) makes `x.chat` and `x.responses`
  if (!/^(openai|azure)|\.(chat|responses|completion)$/.test(name)) return {}
  return fasterTier((options?.['openai'] ?? options?.['azure'])?.['serviceTier'])
}

/**
 * The tier in the answer of a model of OpenAI, which is under the name of its provider: `openai`, `azure`, or
 * that of `createOpenAI({ name })`. The ID of the answer next to it tells it from a field of another package.
 */
function openaiTier(metadata: ByProvider): unknown {
  for (const [name, fields] of Object.entries(metadata ?? {})) {
    if (typeof fields?.['serviceTier'] !== 'string') continue
    if (/^(openai|azure)$/.test(name)) return fields['serviceTier']
    if (!OTHER_PACKAGES.has(name) && typeof fields['responseId'] === 'string')
      return fields['serviceTier']
  }
  return undefined
}

/** The names under which other packages of the AI SDK answer */
const OTHER_PACKAGES = new Set([
  'anthropic',
  'bedrock',
  'gateway',
  'google',
  'groq',
  'openrouter',
  'vertex',
  'xai',
])

/**
 * From a result of the AI SDK. Its model for Chat Completions of OpenAI leaves out the tier of the answer, so then
 * that of the request counts.
 */
export function surchargedResult(
  { usage, providerMetadata }: { usage?: unknown; providerMetadata?: unknown },
  request: AskedRequest = {}
): Surcharged {
  const metadata = providerMetadata as ByProvider
  const raw = metadata?.['anthropic']?.['usage'] ?? (usage as { raw?: unknown } | null)?.raw
  const tier = openaiTier(metadata)
  // The answer says what was done, which can be less than what the request asked for
  const isTold = tier !== undefined || !!metadata?.['anthropic']?.['usage']
  return {
    ...(!isTold && surchargedRequest(request)),
    ...surchargedUsage(raw),
    ...fasterTier(tier),
    ...(metadata?.['ai-providers']?.['isRegional'] === true && { isRegional: true }),
  }
}
