/**
 * What a provider charges above the list price: for a faster tier, and for work in one region.
 *
 * @see https://platform.claude.com/docs/en/about-claude/pricing#fast-mode-pricing
 * @see https://platform.claude.com/docs/en/about-claude/pricing#data-residency-pricing
 * @see https://developers.openai.com/api/docs/pricing
 * @packageDocumentation
 */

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
  if (model.includes('claude-')) return 2
  // Lower for some models until March 2027
  if (tier === 'ultrafast') return 6
  if (/^gpt-(6|5-[12346](?!\d))/.test(model)) return 2
  if (/^gpt-4-1(?!\d)/.test(model)) return 1.75
  if (/^gpt-4o/.test(model)) return 1.7
  // That of gpt-5.5, the highest in the list, for models without a price there too
  return 2.5
}

/** By how much to multiply the list price of a model */
export function surcharge(model: string, { serviceTier, isRegional }: Surcharged): number {
  const name = model
    .trim()
    .toLowerCase()
    .replace(/\./g, '-')
    .replace(/^openai[/:]/, '')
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

/**
 * From a result of the AI SDK. Its model for Chat Completions of OpenAI leaves out the tier of the answer, so then
 * that of the request counts.
 */
export function surchargedResult(
  { usage, providerMetadata }: { usage?: unknown; providerMetadata?: unknown },
  request?: unknown
): Surcharged {
  type ByProvider = Record<string, Record<string, unknown> | undefined> | null | undefined
  const metadata = providerMetadata as ByProvider
  const asked = (request as { providerOptions?: ByProvider } | undefined)?.providerOptions
  return {
    ...surchargedUsage((usage as { raw?: unknown } | null | undefined)?.raw),
    ...surchargedUsage(metadata?.['anthropic']?.['usage']),
    ...fasterTier(metadata?.['openai']?.['serviceTier'] ?? asked?.['openai']?.['serviceTier']),
    ...(metadata?.['ai-providers']?.['isRegional'] === true && { isRegional: true }),
  }
}
