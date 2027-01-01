/**
 * The price of a model by name, for everything here that counts costs.
 *
 * @packageDocumentation
 */

import { ALIASES, get, list, modelsFor, type ModelInfo } from 'language-models'
import type { LongPromptPricing, ModelPricing } from './budget.js'
import { WORKERS_AI_PRICES } from './workers-ai-pricing.js'

/**
 * Models that the `language-models` catalog may lack, by the name their provider gave them. The
 * catalog comes first.
 *
 * @internal
 */
export const OTHER_PRICING: Record<string, ModelPricing> = {
  // OpenAI models
  'gpt-4o': { inputPricePerMillion: 2.5, outputPricePerMillion: 10 },
  'gpt-4o-mini': { inputPricePerMillion: 0.15, outputPricePerMillion: 0.6 },
  'gpt-4-turbo': { inputPricePerMillion: 10, outputPricePerMillion: 30 },
  'gpt-4': { inputPricePerMillion: 30, outputPricePerMillion: 60 },
  'gpt-4-0613': { inputPricePerMillion: 30, outputPricePerMillion: 60 },
  'gpt-3.5-turbo': { inputPricePerMillion: 0.5, outputPricePerMillion: 1.5 },
  'o1-mini': { inputPricePerMillion: 3, outputPricePerMillion: 12 },
  'o1-preview': { inputPricePerMillion: 15, outputPricePerMillion: 60 },

  // Anthropic models
  'claude-opus-4-20250514': { inputPricePerMillion: 15, outputPricePerMillion: 75 },
  'claude-sonnet-4-20250514': { inputPricePerMillion: 3, outputPricePerMillion: 15 },
  'claude-3-opus-20240229': { inputPricePerMillion: 15, outputPricePerMillion: 75 },
  'claude-3-sonnet-20240229': { inputPricePerMillion: 3, outputPricePerMillion: 15 },
  'claude-3-haiku-20240307': { inputPricePerMillion: 0.25, outputPricePerMillion: 1.25 },

  // Google models
  'gemini-2.0-flash': { inputPricePerMillion: 0.1, outputPricePerMillion: 0.4 },
  'gemini-1.5-pro': { inputPricePerMillion: 1.25, outputPricePerMillion: 5 },
  'gemini-1.5-flash': { inputPricePerMillion: 0.075, outputPricePerMillion: 0.3 },
}

/**
 * Names that only one API has, that of the maker or of a host, and whose price in the catalog is that of a
 * cheaper host. They come before the catalog.
 */
const MAKER_PRICING = new Map<string, ModelPricing>([
  // The price at peak hours, twice the other: https://api-docs.deepseek.com/quick_start/pricing
  ['deepseek-flash', { inputPricePerMillion: 0.3, outputPricePerMillion: 1.2 }],
  ...WORKERS_AI_PRICES.map(([model, input, output, cached]): [string, ModelPricing] => [
    spell(model),
    {
      inputPricePerMillion: input,
      ...(cached !== undefined && { cachedInputPricePerMillion: cached }),
      outputPricePerMillion: output,
    },
  ]),
])

/** `Claude-Opus-4.5` -> `claude-opus-4-5` */
function spell(model: string): string {
  return model.trim().toLowerCase().replace(/[.@]/g, '-')
}

/** One spelling for all forms of a model name: `Anthropic:claude-opus-4.5` -> `anthropic/claude-opus-4-5` */
const normalize = (model: string): string => spell(model).replace(/^([^/:]+):/, '$1/')

/**
 * A Bedrock ID or ARN of a Claude or Nova model, such as `us.anthropic.claude-opus-4-5-20251101-v1:0`
 * or `amazon.nova-pro-v1:0:300k`. For other vendors, the catalog may have the price of another host.
 */
const BEDROCK =
  /^(?:arn:aws[\w-]*:bedrock:[^/]*:(?:foundation-model|inference-profile)\/|(?:amazon-)?bedrock[/:])?(?:([a-z-]+)\.)?(anthropic|amazon)\.([^:]+)(?::\w+)*$/

/**
 * An ID or ARN of another vendor on Bedrock, such as `us.mistral.pixtral-large-2502-v1:0`, without its
 * region. The prices differ outside of the US, and may differ in GovCloud.
 */
const OTHER_BEDROCK =
  /^(?:arn:aws:bedrock:us-(?!gov-)[^/]*:(?:foundation-model|inference-profile)\/|(?:amazon-)?bedrock[/:])?(?:(?:us|global)\.)?([a-z0-9]+\.[^/]+)$/

/** A model in GovCloud, where the prices differ from those in the US */
const GOV_CLOUD =
  /^arn:aws-us-gov:|^arn:[^:]*:bedrock:us-gov-|^(?:(?:amazon-)?bedrock[/:])?us-gov\./

/** The path or URL of a Claude model on Google Cloud, which has the region. Its bare ID has none. */
const GOOGLE_CLOUD =
  /^(?:.*\/)?locations\/([a-z0-9-]+)\/publishers\/anthropic\/models\/([^/:]+)(?::\w+)?$/

/** From Claude 4.5 on, Bedrock and Google Cloud cost 10% more outside their global endpoints */
function regionFactor(region: string | undefined, id: string): number {
  const [, major, minor] = /^claude-[a-z]+-(\d+)(?:[.-](\d{1,2})(?!\d))?/.exec(id) ?? []
  return region !== 'global' && Number(major) + Number(minor ?? 0) / 10 >= 4.5 ? 1.1 : 1
}

/** `anthropic/claude-opus-4-5` -> `claude-opus-4-5` */
const withoutProvider = (name: string): string => name.slice(name.indexOf('/') + 1)

/** Vendors whose list price is the catalog price of every model that they host */
const SOLE_HOSTS = new Set(['openai', 'anthropic'])

/** Catalog prices by normalized id and by the ID that the provider itself uses, with and without the provider. */
let catalog: Map<string, ModelPricing> | undefined

/** Prices of Bedrock in the US that the catalog has wrong: https://aws.amazon.com/bedrock/pricing/ */
const BEDROCK_PRICING: Array<[string, ModelPricing]> = [
  ['openai.gpt-oss-safeguard-20b', { inputPricePerMillion: 0.07, outputPricePerMillion: 0.2 }],
]

/** The prices of Bedrock itself, by the ID there without a region */
const bedrock = new Map(BEDROCK_PRICING)

/** Normalized: `gpt-5-6` -> `openai/gpt-5-6-sol` */
const aliases = new Map(Object.entries(ALIASES).map(([name, id]) => [spell(name), normalize(id)]))

/** The prices of models whose batches have a price for cached tokens in the catalog */
const cachedInBatch = new WeakSet<ModelPricing>()

/** The catalog has dollars per token */
const perMillion = (price: string): number => Number(price) * 1_000_000

/**
 * The prices of tokens from a cache and to it. The catalog has a 0 for a model whose input is not free, so a 0
 * does not count. A price for writing that is below that of the input is no price for the tokens: Gemini has
 * a fee for storage there.
 */
const cachePrices = (input: string, read: string | undefined, write: string | undefined) => ({
  ...(Number(read) > 0 && { cachedInputPricePerMillion: perMillion(read!) }),
  ...(Number(write) > 0 &&
    Number(write) >= Number(input) && { cacheWriteInputPricePerMillion: perMillion(write!) }),
})

/** Vendors whose higher price starts at the limit. That of the others starts above it. */
const FROM_LIMIT = /^~?x-ai\//

/** The prices for long prompts. Prices by the hour are left out, because this knows no time. */
function longPrompts({ id, pricing }: ModelInfo) {
  const { prompt, completion, overrides = [] } = pricing
  return overrides.flatMap((override): LongPromptPricing[] =>
    override.min_prompt_tokens === undefined ||
    override.utc_days !== undefined ||
    override.utc_start !== undefined
      ? []
      : [
          {
            aboveTokens: override.min_prompt_tokens - (FROM_LIMIT.test(id) ? 1 : 0),
            inputPricePerMillion: perMillion(override.prompt ?? prompt),
            ...cachePrices(
              override.prompt ?? prompt,
              override.input_cache_read ?? pricing.input_cache_read,
              override.input_cache_write ?? pricing.input_cache_write
            ),
            outputPricePerMillion: perMillion(override.completion ?? completion),
          },
        ]
  )
}

function readCatalog(): Map<string, ModelPricing> {
  const prices = new Map<string, ModelPricing>()
  const native = new Map<string, ModelPricing[]>()
  for (const model of list()) {
    const { id, pricing, provider, provider_model_id: nativeId } = model
    const prompt = Number(pricing.prompt)
    const completion = Number(pricing.completion)
    // A router has the price -1, because its price depends on the model it picks
    if (!(prompt >= 0 && completion >= 0)) continue
    // Not free: it has only a price per request, which is not counted here
    if (prompt === 0 && completion === 0 && Number(pricing.request ?? 0) > 0) continue
    const long = longPrompts(model)
    const price: ModelPricing = {
      inputPricePerMillion: perMillion(pricing.prompt),
      ...cachePrices(pricing.prompt, pricing.input_cache_read, pricing.input_cache_write),
      outputPricePerMillion: perMillion(pricing.completion),
      ...(long.length > 0 && { longPrompts: long }),
    }
    if (Number(get(`${id}:batch`)?.pricing.input_cache_read) > 0) cachedInBatch.add(price)
    const name = normalize(id)
    prices.set(name, price)
    if (!prices.has(withoutProvider(name))) prices.set(withoutProvider(name), price)

    if (nativeId && provider === 'amazon-bedrock') {
      const [, key] = OTHER_BEDROCK.exec(nativeId.toLowerCase()) ?? []
      if (key && !bedrock.has(key)) bedrock.set(key, price)
    }

    // The models of other vendors have several hosts, so this price may not be that of the vendor
    const vendor = id.slice(0, id.indexOf('/'))
    if (nativeId && SOLE_HOSTS.has(vendor) && provider?.split('/')[0] === vendor) {
      const key = `${vendor}/${spell(nativeId)}`
      native.set(key, [...(native.get(key) ?? []), price])
    }
  }
  for (const [name, [price, ...others]] of native) {
    // An ID that models with different prices share says nothing about the price
    if (others.some((other) => JSON.stringify(other) !== JSON.stringify(price))) continue
    for (const key of [name, withoutProvider(name)]) if (!prices.has(key)) prices.set(key, price!)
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
  const alias = aliases.get(bare)
  if (bare === name) return catalog.get(alias ?? name)
  return (
    catalog.get(name) ??
    catalog.get(bare) ??
    (alias?.startsWith(name.slice(0, -bare.length)) ? catalog.get(alias) : undefined)
  )
}

/**
 * The list price of a model, or `undefined` if it is unknown.
 * For a part of a name it is an assumption, with the model in `assumedModel`: `'claude-opus'` has the
 * price of the model that `resolve()` of `language-models` finds, and `'gpt-6'`, for which it finds none,
 * the highest input plus output price of the models that fit. A model is free only by its full id or with `:free`.
 *
 * Prices come from the `language-models` catalog, by full id (`'anthropic/claude-opus-4.5'`) or by
 * alias (`'opus'`). Case, `provider:` instead of `provider/`, a missing provider, dashes for dots
 * and a release date at the end (`'claude-opus-4-5-20251101'`) do not matter. The ID that OpenAI or
 * Anthropic itself uses and `-latest` or `-0` after a Claude version are known, and so are a few older models
 * outside the catalog. The Bedrock IDs and ARNs of Claude and Nova are known too, and in the US those of the
 * models of other vendors for which the catalog has the price of Bedrock. The ARN of an application
 * inference profile is not, because it does not name its model. Of Google Cloud, the path of a Claude
 * model with its location is known.
 */
export function findModelPricing(model: string): ModelPricing | undefined {
  const name = model.trim().toLowerCase()
  if (GOV_CLOUD.test(name)) return undefined
  const [, location, claude] = GOOGLE_CLOUD.exec(name) ?? []
  const [, region, vendor, id] = claude
    ? [undefined, location, 'anthropic', claude]
    : BEDROCK.exec(name) ?? []
  if (!vendor || !id) {
    const [, other] = OTHER_BEDROCK.exec(name) ?? []
    catalog ??= readCatalog()
    return (other && bedrock.get(other)) || listPrice(model)
  }

  const price = listPrice(
    `${vendor}/${vendor === 'anthropic' ? id.replace(/(\d)-v\d+$/, '$1') : id}`
  )
  return price && wholeTimesFactor(price, regionFactor(region, id))
}

/** The packages of the AI SDK for OpenAI and Azure. `createOpenAI({ name: 'x' })` makes `x.chat` and `x.responses`. */
const LIKE_OPENAI = /^azure|\.(chat|responses|completion)$/

/**
 * The name of a model object for its price: `openai/o1` for `{ modelId: 'o1', provider: 'openai.responses' }`. The
 * alias `o1` gives a newer model, but such an object asks for `o1` itself. A model that the catalog does not have
 * under its vendor keeps its name. For `recordUsage()`, give the `provider` next to the `model` instead: a name from
 * here would miss a price in `customPricing` for `o1`.
 *
 * @example
 * ```ts
 * const model = openai('o1')
 * const price = findModelPricing(catalogName(model.modelId, model.provider))
 * ```
 */
export function catalogName(modelId: string, provider?: string): string {
  if (!provider || modelId.includes('/')) return modelId
  const vendors = [provider.split('.')[0], ...(LIKE_OPENAI.test(provider) ? ['openai'] : [])]
  return vendors.map((vendor) => `${vendor}/${modelId}`).find((id) => get(id)) ?? modelId
}

/** With the prices for long prompts */
export const wholeTimesFactor = (price: ModelPricing, factor: number): ModelPricing => ({
  ...timesFactor(price, factor),
  ...(price.longPrompts && {
    longPrompts: price.longPrompts.map((long) => timesFactor(long, factor)),
  }),
})

/** The models that the API of a vendor has under its own names */
const OWN_MODELS = {
  anthropic: /^(anthropic[/:])?claude-/i,
  openai: /^(openai[/:])?(gpt-|chatgpt-|codex-|o\d)/i,
}

/**
 * The price of a model in the batches of its vendor, or `undefined` if none is documented: half of the list price.
 *
 * - Anthropic: for all usage, that of the cache too. https://platform.claude.com/docs/en/build-with-claude/batch-processing#pricing
 * - OpenAI: for input and output, and for the cache where the price list has it for batches. It has none for
 *   GPT-4o and GPT-4.1, so there cached tokens have the price of the input in a batch.
 *   https://developers.openai.com/api/docs/guides/batch and https://developers.openai.com/api/docs/pricing
 */
export function batchPricing(
  vendor: keyof typeof OWN_MODELS,
  model: string
): ModelPricing | undefined {
  // The catalog has the price of a batch under such a name
  if (/:batch$/i.test(model.trim())) return undefined
  // A batch asks for `o1` itself, not for the model of the alias
  const name = catalogName(model.trim(), vendor)
  const price = OWN_MODELS[vendor].test(name) ? findModelPricing(name) : undefined
  // The price of another model says nothing about this one
  if (!price || price.assumedModel) return undefined
  const half = wholeTimesFactor(price, 0.5)
  // The price list has $0.13, not half of $0.25
  if (price === findModelPricing('openai/gpt-5.4')) half.cachedInputPricePerMillion = 0.13
  if (vendor === 'anthropic' || cachedInBatch.has(price)) return half
  for (const each of [half, ...(half.longPrompts ?? [])]) delete each.cachedInputPricePerMillion
  return half
}

/** Every field of a price ends like this, so a new one cannot be forgotten here */
const timesFactor = <P extends ModelPricing | LongPromptPricing>(price: P, factor: number): P =>
  Object.fromEntries(
    Object.entries(price).map(([field, value]) => [
      field,
      field.endsWith('PricePerMillion') && typeof value === 'number' ? value * factor : value,
    ])
  ) as unknown as P

const isFree = (price: ModelPricing): boolean =>
  price.inputPricePerMillion === 0 && price.outputPricePerMillion === 0

/** Whether the name says itself that the model is free. A bare name can be the paid model of another host. */
function namesFreeModel(model: string): boolean {
  const name = normalize(model)
  return (
    model.trim().toLowerCase().endsWith(':free') ||
    [name, withoutProvider(name)].some((id) => id.includes('/') && catalog?.has(id))
  )
}

/** The highest input plus output price of the models that a short name can mean, and for a free one that of its paid twin */
function assumedPrice(model: string): ModelPricing | undefined {
  return modelsFor(model)
    .flatMap(({ id }) => {
      const paid = get(id.replace(/:free$/, ''))
      const price = paid && catalogPricing(normalize(paid.id))
      return price && !isFree(price) ? [{ ...price, assumedModel: paid.id }] : []
    })
    .reduce<ModelPricing | undefined>(
      (highest, price) => (highest && total(highest) >= total(price) ? highest : price),
      undefined
    )
}

const total = (price: ModelPricing): number =>
  price.inputPricePerMillion + price.outputPricePerMillion

function listPrice(model: string): ModelPricing | undefined {
  const price = namedPrice(model)
  return price && (!isFree(price) || namesFreeModel(model)) ? price : assumedPrice(model)
}

function namedPrice(model: string): ModelPricing | undefined {
  const name = normalize(model)
  const ofMaker = MAKER_PRICING.get(
    name.replace(/^(openrouter\/)?deepseek\/|^[a-z-]+\/(?=-cf\/)/, '')
  )
  if (ofMaker) return ofMaker

  // A colon can also start a variant without a provider, such as `gpt-4o:extended`
  const exact = catalogPricing(spell(model)) ?? catalogPricing(name)
  if (exact) return exact

  const isClaude = withoutProvider(name).startsWith('claude-')
  const undated = name.replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, '')
  const found = catalogPricing(
    // claude-opus-4-0 is claude-opus-4
    isClaude ? undated.replace(/-latest$/, '').replace(/(claude-[a-z]+-\d+)-0$/, '$1') : undated
  )
  if (found) return found

  const other = withoutProvider(model.trim().toLowerCase().replace(':', '/'))
  return Object.hasOwn(OTHER_PRICING, other) ? OTHER_PRICING[other] : undefined
}
