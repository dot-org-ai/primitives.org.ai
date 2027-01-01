import { ALIASES, get, list, resolve } from 'language-models'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OTHER_PRICING } from '../src/model-pricing.js'
import {
  BudgetTracker,
  configureLogger,
  findModelPricing,
  resetLogger,
  type ModelPricing,
  type TokenUsage,
} from '../src/index.js'

const catalog = (id: string) => {
  const {
    prompt,
    completion,
    input_cache_read: cached,
    input_cache_write: written,
  } = get(id)!.pricing
  return {
    ...(cached !== undefined && {
      cachedInputPricePerMillion: expect.closeTo(Number(cached) * 1_000_000) as number,
    }),
    // Gemini has a fee for storage there, which is lower than the price of the input
    ...(Number(written) >= Number(prompt) && {
      cacheWriteInputPricePerMillion: expect.closeTo(Number(written) * 1_000_000) as number,
    }),
    inputPricePerMillion: expect.closeTo(Number(prompt) * 1_000_000) as number,
    outputPricePerMillion: expect.closeTo(Number(completion) * 1_000_000) as number,
  }
}

const cost = (model?: string, customPricing = {}) => {
  const tracker = new BudgetTracker({ customPricing })
  tracker.recordUsage({
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    ...(model !== undefined && { model }),
  })
  return tracker.getTotalCost()
}

describe('findModelPricing', () => {
  it.each([
    ['deepseek/deepseek-chat', 'deepseek/deepseek-chat'],
    ['deepseek:deepseek-chat', 'deepseek/deepseek-chat'],
    ['opus', ALIASES['opus']!],
    ['claude-opus-4-5-20251101', 'anthropic/claude-opus-4.5'],
    ['Anthropic/Claude-Opus-4.5', 'anthropic/claude-opus-4.5'],
    ['gpt-5-2025-08-07', 'openai/gpt-5'],
    ['gpt-5-chat-latest', 'openai/gpt-5-chat'],
    ['openai/gpt-5-chat-latest', 'openai/gpt-5-chat'],
    ['gpt-4o:extended', 'openai/gpt-4o:extended'],
    ['openai:gpt-4o:extended', 'openai/gpt-4o:extended'],
    ['gpt-4-0613', 'openai/gpt-4'],
    ['claude-3-7-sonnet-latest', 'anthropic/claude-3.7-sonnet'],
    ['claude-3-5-haiku-latest', 'anthropic/claude-3.5-haiku'],
    ['claude-opus-4-0', 'anthropic/claude-opus-4'],
    ['claude-sonnet-4-0', 'anthropic/claude-sonnet-4'],
    ['anthropic/claude-opus-4-0', 'anthropic/claude-opus-4'],
    ['anthropic:claude-sonnet-4.0', 'anthropic/claude-sonnet-4'],
    ['us.anthropic.claude-opus-4-20250514-v1:0', 'anthropic/claude-opus-4'],
    ['claude-opus-4.5-2025-01-01', 'anthropic/claude-opus-4.5'],
    ['anthropic/claude-opus-4.5-2025-01-01', 'anthropic/claude-opus-4.5'],
    ['anthropic.claude-3-haiku-20240307-v1:0:48k', 'anthropic/claude-3-haiku'],
    ['us.anthropic.claude-opus-4-1-20250805-v1:0', 'anthropic/claude-opus-4.1'],
    [
      'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-lite-v1:0:300k',
      'amazon/nova-lite-v1',
    ],
    [
      'arn:aws:bedrock:us-east-1:123456789012:inference-profile/global.anthropic.claude-opus-4-5-20251101-v1:0',
      'anthropic/claude-opus-4.5',
    ],
    ['bedrock/global.anthropic.claude-sonnet-4-5-20250929-v1:0', 'anthropic/claude-sonnet-4.5'],
    ['amazon.nova-pro-v1:0', 'amazon/nova-pro-v1'],
    ['bedrock:anthropic.claude-3-haiku-20240307-v1:0', 'anthropic/claude-3-haiku'],
  ])('gives %s the catalog price of %s', (name, id) => {
    expect(findModelPricing(name)).toEqual(catalog(id))
  })

  it.each([
    ['claude-opus', 'anthropic/claude-opus-4.5'],
    ['gemini-3.8', 'google/gemini-3.8-flash'],
    // These run no model here, so it is the most expensive one that fits
    ['GPT-6', 'openai/gpt-6-astra'],
    ['gpt-6.1', 'openai/gpt-6.1-sol'],
    ['gpt-6.2', 'openai/gpt-6.2-astra'],
    ['claude-fable', 'anthropic/claude-fable-5.1'],
    ['gemini-4', 'google/gemini-4-carbon'],
    ['claude-mythos', 'anthropic/claude-mythos-5.1'],
  ])('assumes for the short name %s the price of %s', (name, id) => {
    const { assumedModel, ...price } = findModelPricing(name)!
    // Models with the same price can still differ in that of the cache
    const {
      cachedInputPricePerMillion: _,
      cacheWriteInputPricePerMillion: __,
      ...prices
    } = catalog(id)
    expect(price).toMatchObject(prices)
    expect(price).toMatchObject(catalog(assumedModel!))
  })

  it.each(['gpt-5.6', 'gpt-5-6', 'openai:gpt-5.6', 'openai/gpt-5.6-2026-07-09'])(
    'knows %s as the name of OpenAI for GPT-5.6 Sol',
    (name) => {
      expect(findModelPricing(name)).toMatchObject(catalog('openai/gpt-5.6-sol'))
      expect(findModelPricing(name)).not.toHaveProperty('assumedModel')
    }
  )

  // The prices on the pages of the makers, 2026-12-22. DeepSeek has a higher price at peak hours.
  it.each([
    ['gpt-5.6', 'openai', 5, 30],
    ['deepseek-flash', 'deepseek', 0.3, 1.2],
    ['mistral-medium-latest', 'mistralai', 1.5, 7.5],
    ['codestral-latest', 'mistralai', 0.3, 0.9],
    ['grok-4.7-latest', 'x-ai', 2, 6],
    ['grok-4.6-latest', 'x-ai', 2, 6],
    ['grok-4.5-latest', 'x-ai', 2, 6],
    ['grok-4.3-latest', 'x-ai', 1.25, 2.5],
  ])('counts %s of %s at the price of its maker or more', (alias, maker, input, output) => {
    for (const name of [alias, `${maker}:${alias}`, `${maker}/${alias}`, alias.toUpperCase()]) {
      const price = findModelPricing(name)!
      expect(price.inputPricePerMillion, name).toBeGreaterThan(input - 1e-9)
      expect(price.outputPricePerMillion, name).toBeGreaterThan(output - 1e-9)
      expect(price, name).not.toHaveProperty('assumedModel')
    }
  })

  it('counts the price of OpenRouter for the full id of the model that deepseek-flash runs', () => {
    const id = resolve('deepseek-flash')
    expect(findModelPricing(id)).toEqual(catalog(id))
  })

  // https://developers.cloudflare.com/workers-ai/platform/pricing/, 2026-12-23
  it('counts the price of Cloudflare for gpt-oss-120b on Workers AI only', () => {
    const cloudflare = { inputPricePerMillion: 0.35, outputPricePerMillion: 0.75 }
    const id = '@cf/openai/gpt-oss-120b'
    for (const name of [id, `cloudflare:${id}`, `cloudflare/${id}`, `workers-ai/${id}`]) {
      expect(findModelPricing(name), name).toEqual(cloudflare)
    }
    const other = 'openai/gpt-oss-120b'
    expect(findModelPricing(other)).toEqual(catalog(other))
    expect(findModelPricing(other)).not.toEqual(cloudflare)
  })

  it.each([
    ['@cf/thinkingmachines/inkling-2-small', 0.3, 1, 0.1],
    ['workers-ai/@cf/zai-org/glm-5.3', 1.4, 4.4, 0.26],
    ['cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1214', 0.3, 1.2, 0.006],
    ['@cf/qwen/qwen3.8-27b', 0.45, 3.2, undefined],
  ])('counts the price of Cloudflare for %s', (name, input, output, cached) => {
    expect(findModelPricing(name)).toEqual({
      inputPricePerMillion: input,
      ...(cached !== undefined && { cachedInputPricePerMillion: cached }),
      outputPricePerMillion: output,
    })
  })

  it.each([
    'llama-3.3-70b',
    'llama-3.2-3b',
    'mistral-7b',
    'gemma',
    'gemma-3',
    'gemma-3-27b',
    'nova',
    'qwen3-4b',
    'grok-4.1-fast',
    'fast',
    'mini',
    'coder',
    'free',
    'acme/free',
  ])('does not take %s for a free model', (name) => {
    const price = findModelPricing(name)
    if (!price) return
    expect(price.inputPricePerMillion + price.outputPricePerMillion).toBeGreaterThan(0)
    expect(price.assumedModel ?? '').not.toContain(':free')
  })

  it('takes the price of the paid model for a short name that runs its free variant', () => {
    expect(resolve('llama-3.3-70b')).toBe('meta-llama/llama-3.3-70b-instruct:free')
    expect(findModelPricing('llama-3.3-70b')).toMatchObject({
      ...catalog('meta-llama/llama-3.3-70b-instruct'),
      assumedModel: 'meta-llama/llama-3.3-70b-instruct',
    })
  })

  it('gives a free model the price 0', () => {
    const free = { inputPricePerMillion: 0, outputPricePerMillion: 0 }
    expect(findModelPricing('openrouter/free')).toEqual(free)
    for (const name of ['openai/gpt-oss-20b:free', 'gpt-oss-20b:free']) {
      expect(findModelPricing(name), name).toEqual(free)
      expect(findModelPricing(`openrouter:${name}`), name).toEqual(free)
    }
  })

  // https://platform.claude.com/docs/en/about-claude/pricing#cloud-platform-pricing
  it.each([
    'anthropic.claude-opus-4-5-20251101-v1:0',
    'us.anthropic.claude-opus-4-5-20251101-v1:0',
    'us.anthropic.claude-opus-4.5',
    'arn:aws:bedrock:eu-west-1:123456789012:inference-profile/eu.anthropic.claude-opus-4-5-20251101-v1:0',
  ])('adds the 10%% that Bedrock charges outside its global endpoint to %s', (name) => {
    const price = findModelPricing(name)!
    expect(price.inputPricePerMillion).toBeCloseTo(5.5)
    expect(price.outputPricePerMillion).toBeCloseTo(27.5)
  })

  // https://platform.claude.com/docs/en/build-with-claude/claude-models-on-google-cloud/google-managed
  it.each([
    ['locations/global', 'claude-opus-4-5@20251101', 1],
    ['locations/us', 'claude-opus-4-5@20251101', 1.1],
    ['locations/eu', 'claude-opus-4-5', 1.1],
    ['locations/us-east5', 'claude-opus-4-5@20251101:rawPredict', 1.1],
  ])('knows Claude on Google Cloud in %s: %s', (location, model, factor) => {
    const path = `projects/my-project/${location}/publishers/anthropic/models/${model}`
    for (const name of [path, `https://aiplatform.googleapis.com/v1/${path}`]) {
      const price = findModelPricing(name)!
      expect(price.inputPricePerMillion).toBeCloseTo(5 * factor)
      expect(price.outputPricePerMillion).toBeCloseTo(25 * factor)
    }
  })

  it('adds nothing on Google Cloud before Claude 4.5 or without a region', () => {
    const old = 'projects/p/locations/us-east5/publishers/anthropic/models/claude-opus-4-1@20250805'
    expect(findModelPricing(old)!.inputPricePerMillion).toBeCloseTo(15)
    expect(findModelPricing('claude-opus-4-5@20251101')!.inputPricePerMillion).toBeCloseTo(5)
  })

  it('has no price of its own that differs from the catalog', () => {
    for (const [name, price] of Object.entries(OTHER_PRICING)) {
      const found = findModelPricing(name)!
      expect(found.inputPricePerMillion, name).toBeCloseTo(price.inputPricePerMillion)
      expect(found.outputPricePerMillion, name).toBeCloseTo(price.outputPricePerMillion)
    }
  })

  it('knows older models that the catalog lacks', () => {
    expect(findModelPricing('anthropic:claude-3-opus-20240229')).toEqual({
      inputPricePerMillion: 15,
      cachedInputPricePerMillion: 1.5,
      cacheWriteInputPricePerMillion: 18.75,
      outputPricePerMillion: 75,
    })
  })

  // https://platform.claude.com/docs/en/about-claude/pricing on 2026-12-22
  describe.each([
    ['claude-opus-5.6', 4, 20],
    ['claude-sonnet-5.6', 2, 10],
    ['claude-haiku-5.5', 0.1, 0.5],
    ['claude-fable-5.2', 8, 40],
    ['claude-opus-4.6', 5, 25],
    ['claude-sonnet-4.6', 3, 15],
  ])('%s', (dotted, input, output) => {
    const dashed = dotted.replace('.', '-')
    const expectPrice = (name: string, factor = 1) => {
      const price = findModelPricing(name)
      expect(price?.inputPricePerMillion, name).toBeCloseTo(input * factor)
      expect(price?.outputPricePerMillion, name).toBeCloseTo(output * factor)
    }

    it('has the price of Anthropic in every spelling', () => {
      for (const name of [dotted, dashed]) {
        for (const suffix of ['', '-latest', '-20261221', '-2026-12-21', '@20261221']) {
          for (const prefix of ['', 'anthropic/', 'anthropic:', 'vertex/'])
            expectPrice(`${prefix}${name}${suffix}`)
        }
        expectPrice(`openrouter:anthropic/${name}`)
      }
    })

    it('has the price of Bedrock, which adds 10% outside its global endpoint', () => {
      for (const id of [dashed, `${dashed}-v1`, `${dashed}-20261221-v1:0`]) {
        expectPrice(`global.anthropic.${id}`)
        expectPrice(`bedrock:global.anthropic.${id}`)
        expectPrice(`anthropic.${id}`, 1.1)
        expectPrice(`us.anthropic.${id}`, 1.1)
        expectPrice(`arn:aws:bedrock:eu-west-1::foundation-model/anthropic.${id}`, 1.1)
      }
    })
  })

  it.each([
    ['openai/gpt-6.3-astra', 'openai'],
    ['openai/gpt-6.2-astra', 'openai'],
    ['openai/gpt-6.2-sol', 'openai'],
    ['openai/gpt-6.1-terra', 'openai'],
    ['openai/gpt-6-luna', 'openai'],
    ['google/gemini-helium', 'google'],
    ['google/gemini-4-neon', 'google'],
    ['google/gemini-4-carbon', 'google'],
    ['google/gemini-4-hydrogen', 'google'],
  ])('has a price for %s in every spelling', (id, vendor) => {
    const name = id.slice(id.indexOf('/') + 1)
    for (const spelling of [name, name.replaceAll('.', '-'), `${name}-2026-12-21`]) {
      for (const prefix of ['', `${vendor}/`, `${vendor}:`, `openrouter:${vendor}/`])
        expect(findModelPricing(prefix + spelling), prefix + spelling).toMatchObject(catalog(id))
    }
  })

  it.each([
    ['o1', 2, 10],
    ['o3', 2, 10],
    ['o3-mini', 1, 5],
    ['o4-mini', 1, 5],
    ['gemini', 0.3, 2.5],
    ['flash', 0.3, 2.5],
    ['gemini-flash', 0.3, 2.5],
    ['gemini-pro', 4, 20],
    ['r1', 0.66, 1.98],
    ['mistral', 0.7, 2.1],
    ['codestral', 0.7, 2.1],
    ['qwen', 0.14, 0.8],
    ['grok', 2, 6],
  ])('gives %s the price of the model that it runs now', (alias, input, output) => {
    expect(findModelPricing(alias)).toEqual(findModelPricing(ALIASES[alias]!))
    expect(findModelPricing(alias)!.inputPricePerMillion).toBeCloseTo(input)
    expect(findModelPricing(alias)!.outputPricePerMillion).toBeCloseTo(output)
  })

  it.each([
    ['openai/o1', 15, 60],
    ['google/gemini-2.5-flash', 0.3, 2.5],
    ['google/gemini-2.5-pro', 1.25, 10],
    ['openai/o3', 2, 8],
    ['anthropic/claude-3.7-sonnet', 3, 15],
    ['x-ai/grok-3', 3, 15],
  ])('still knows the price of %s, which OpenRouter no longer has', (id, input, output) => {
    expect(get(id)!.delisted).toBe(true)
    expect(findModelPricing(id)!.inputPricePerMillion).toBeCloseTo(input)
    expect(findModelPricing(id)!.outputPricePerMillion).toBeCloseTo(output)
  })

  it.each([
    'unheard-of',
    'test', // in the middle of "latest"
    'default',
    'openrouter/auto',
    // These cost a fixed amount per request, and nothing per token
    'google/lyria-4',
    'lyria-4',
    'google/lyria-3-pro-preview',
    'google/lyria-3-clip-preview',
    'acme:opus',
    'gpt-4-32k-0613',
    'mistral-large-latest',
    'kimi-k2-0905-preview',
    'anthropic.claude-v2:1',
    'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/abc123',
    'deepseek.r1-v1:0',
    'gpt-4o:unheard-of',
    'constructor',
    '__proto__',
    '',
  ])('does not know %j', (name) => {
    expect(findModelPricing(name)).toBeUndefined()
  })
})

describe('a model of another vendor on Bedrock', () => {
  const hosted = list().filter(
    ({ provider, provider_model_id: id }) =>
      provider === 'amazon-bedrock' &&
      id &&
      // The last one is wrong in the catalog
      !/^(\w+\.)?(anthropic|amazon)\.|^openai\.gpt-oss-safeguard-20b$/.test(id)
  )
  it.each(hosted.map((model) => [model.provider_model_id!, model] as const))(
    '%s has the price of Bedrock',
    (id, { pricing }) => {
      const price = {
        inputPricePerMillion: Number(pricing.prompt) * 1_000_000,
        ...(pricing.input_cache_read !== undefined && {
          cachedInputPricePerMillion: Number(pricing.input_cache_read) * 1_000_000,
        }),
        ...(Number(pricing.input_cache_write) >= Number(pricing.prompt) && {
          cacheWriteInputPricePerMillion: Number(pricing.input_cache_write) * 1_000_000,
        }),
        outputPricePerMillion: Number(pricing.completion) * 1_000_000,
      }
      const bare = id.replace(/^(us|global)\./, '')
      const arn = `arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.${bare}`
      const model = `arn:aws:bedrock:us-west-2::foundation-model/${bare}`
      for (const name of [
        id,
        bare,
        `us.${bare}`,
        `bedrock/${bare}`,
        `Bedrock:${bare}`,
        arn,
        model,
      ]) {
        expect(findModelPricing(name), name).toEqual(price)
      }
      // Other regions have other prices
      const elsewhere = `arn:aws:bedrock:eu-west-1::foundation-model/${bare}`
      for (const name of [`eu.${bare}`, elsewhere]) expect(findModelPricing(name)).toBeUndefined()
    }
  )

  it('has no price if the catalog has only that of another host', () => {
    expect(hosted.length).toBeGreaterThan(0)
    const others = ['openai.gpt-oss-120b-1:0', 'deepseek.r1-v1:0', 'qwen.qwen3-32b-v1:0']
    for (const id of [...others, 'google.gemma-3-27b-it']) {
      expect(findModelPricing(id), id).toBeUndefined()
    }
  })
})

describe('BudgetTracker', () => {
  it('counts the catalog price of a model', () => {
    const { prompt, completion } = get('deepseek/deepseek-chat')!.pricing
    const expected = (Number(prompt) + Number(completion)) * 1_000_000
    expect(cost('deepseek/deepseek-chat')).toBeCloseTo(expected)
    expect(expected).not.toBeCloseTo(cost('unheard-of'))
  })

  // Anthropic, OpenAI, Google, xAI and Alibaba bill the whole request at the higher price, and count
  // cached tokens towards the limit
  describe('tokens read from a cache', () => {
    const cost = (usage: TokenUsage, customPricing?: Record<string, ModelPricing>) => {
      const tracker = new BudgetTracker(customPricing && { customPricing })
      tracker.recordUsage(usage)
      return tracker.getTotalCost()
    }
    const request = { inputTokens: 100_000, outputTokens: 0, model: 'anthropic/claude-opus-4.5' }

    it('have their own price, as a part of the prompt', () => {
      expect(cost(request)).toBeCloseTo(0.5, 9)
      expect(cost({ ...request, cachedInputTokens: 80_000 })).toBeCloseTo(0.1 + 0.04, 9)
      // 10% more in a region of Bedrock
      const model = 'us.anthropic.claude-opus-4-5-20251101-v1:0'
      expect(cost({ ...request, model, cachedInputTokens: 80_000 })).toBeCloseTo(0.154, 9)
    })

    it('have the price for long prompts, and count for the length', () => {
      const long = { ...request, model: 'anthropic/claude-haiku-5.5', inputTokens: 200_000 }
      expect(cost({ ...long, cachedInputTokens: 150_000 })).toBeCloseTo(0.025 + 0.0075, 9)
    })

    it('have the price of the input if theirs is unknown', () => {
      const prices = { inputPricePerMillion: 1, outputPricePerMillion: 1 }
      const mine = { ...request, model: 'mine', cachedInputTokens: 80_000 }
      for (const cached of [undefined, NaN, -1]) {
        const mineOnly = {
          ...prices,
          ...(cached !== undefined && { cachedInputPricePerMillion: cached }),
        }
        expect(cost(mine, { mine: mineOnly })).toBeCloseTo(0.1, 9)
      }
      const free = { ...prices, cachedInputPricePerMillion: 0 }
      expect(cost(mine, { mine: free })).toBeCloseTo(0.02, 9)
      // The catalog has 0 for it, although the input is not free
      const model = 'qwen/qwen3-vl-30b-a3b-thinking'
      expect(cost({ ...mine, model })).toBe(cost({ ...request, model }))
    })

    it('never cost less than the input when they are written to the cache', () => {
      const cheaper = list().filter(({ id }) => {
        const { inputPricePerMillion = 0, cacheWriteInputPricePerMillion = Infinity } =
          findModelPricing(id) ?? {}
        return cacheWriteInputPricePerMillion < inputPricePerMillion
      })
      expect(cheaper.map(({ id }) => id)).toEqual([])
      const gemini = { inputTokens: 1000, outputTokens: 0, model: 'google/gemini-3.1-pro-preview' }
      for (const inputTokens of [1000, 300_000]) {
        const plain = { ...gemini, inputTokens }
        expect(cost({ ...plain, cacheWriteInputTokens: 900 })).toBeCloseTo(cost(plain), 9)
      }
    })

    it('have their own price when they are written to the cache', () => {
      const both = { ...request, cachedInputTokens: 50_000, cacheWriteInputTokens: 40_000 }
      expect(cost(both)).toBeCloseTo(0.05 + 0.025 + 0.25, 9)
      const prices = { inputPricePerMillion: 1, outputPricePerMillion: 1 }
      expect(cost({ ...both, model: 'mine' }, { mine: prices })).toBeCloseTo(0.1, 9)
      expect(cost({ ...both, cacheWriteInputTokens: 1e9 })).toBeCloseTo(0.025 + 0.3125, 9)
    })

    it('are never more than the prompt', () => {
      expect(cost({ ...request, cachedInputTokens: 1e9 })).toBeCloseTo(0.05, 9)
      for (const cachedInputTokens of [NaN, -5]) {
        expect(cost({ ...request, cachedInputTokens })).toBeCloseTo(0.5, 9)
      }
    })
  })

  describe('long prompts', () => {
    const costOf = (model: string, ...prompts: number[]) => {
      const tracker = new BudgetTracker()
      for (const inputTokens of prompts) {
        tracker.recordUsage({ inputTokens, outputTokens: 1_000_000, model })
      }
      return tracker.getTotalCost()
    }

    it.each([
      ['claude-haiku-5-5', 100_000, 0.01 + 0.5, 0.05 + 2.5],
      ['claude-haiku-5-5-20261007', 100_000, 0.01 + 0.5, 0.05 + 2.5],
      ['global.anthropic.claude-haiku-5-5', 100_000, 0.01 + 0.5, 0.05 + 2.5],
      ['us.anthropic.claude-haiku-5-5', 100_000, 0.011 + 0.55, 0.055 + 2.75],
      ['anthropic/claude-haiku-5.5:batch', 100_000, 0.005 + 0.25, 0.025 + 1.25],
      ['gpt-5.4', 272_000, 0.68 + 15, 1.36 + 22.5],
      ['openai/gpt-6.2-sol', 272_000, 0.544 + 10, 1.088 + 15],
      ['openai/gpt-6.2-sol:batch', 272_000, 0.272 + 5, 0.544 + 7.5],
      ['google/gemini-3.1-pro-preview', 200_000, 0.4 + 12, 0.8 + 18],
      // https://docs.grok.com/docs/models: from 200,000 tokens on, not above
      ['grok-4.7', 199_999, 0.4 + 6, 0.8 + 12],
    ])('cost more on %s above %i tokens', (model, limit, short, long) => {
      expect(costOf(model, limit)).toBeCloseTo(short, 3)
      expect(costOf(model, limit + 1)).toBeCloseTo(long, 3)
    })

    it('count by the highest limit that the prompt is above', () => {
      expect(costOf('qwen/qwen3.7-flash', 32_000)).toBeCloseTo(0.032 * 0.03 + 0.13)
      expect(costOf('qwen/qwen3.7-flash', 100_000)).toBeCloseTo(0.1 * 0.1 + 0.4)
      expect(costOf('qwen/qwen3.7-flash', 300_000)).toBeCloseTo(0.3 * 0.2 + 0.8)
    })

    it('are those of one request, not of the sum', () => {
      expect(costOf('claude-haiku-5-5', 60_000, 60_000)).toBeCloseTo(0.012 + 1)
      expect(costOf('claude-haiku-5-5', 60_000, 120_000)).toBeCloseTo(0.006 + 0.5 + 0.06 + 2.5)
    })

    it('stop a request before it exceeds the budget', () => {
      // Half of the estimate is the prompt
      const request = { model: 'claude-haiku-5-5', estimatedTokens: 40_000 }
      expect(() => new BudgetTracker({ maxCost: 0.05 }).checkBudget(request)).not.toThrow()
      const long = { model: 'claude-haiku-5-5', estimatedTokens: 220_000 }
      expect(() => new BudgetTracker({ maxCost: 0.1 }).checkBudget(long)).toThrow('Cost budget')
    })

    it('have a price in customPricing too', () => {
      const own = {
        inputPricePerMillion: 1,
        outputPricePerMillion: 2,
        longPrompts: [{ aboveTokens: 10, inputPricePerMillion: 3, outputPricePerMillion: 4 }],
      }
      const tracker = new BudgetTracker({ customPricing: { own } })
      tracker.recordUsage({ inputTokens: 10, outputTokens: 1_000_000, model: 'own' })
      expect(tracker.getTotalCost()).toBeCloseTo(2)
      tracker.recordUsage({ inputTokens: 1_000_000, outputTokens: 1_000_000, model: 'own' })
      expect(tracker.getTotalCost()).toBeCloseTo(9)
    })

    it('say nothing for a model with one price or with prices by the hour', () => {
      for (const model of ['claude-opus-5-6', 'gpt-4o', 'deepseek/deepseek-v4-pro-0813']) {
        expect(findModelPricing(model)).not.toHaveProperty('longPrompts')
      }
    })
  })

  it('checks a budget against the catalog price', () => {
    const request = { estimatedTokens: 1_000_000, model: 'anthropic/claude-opus-4.5' }
    expect(() => new BudgetTracker({ maxCost: 4 }).checkBudget(request)).toThrow('Cost budget')
  })

  it('prefers custom pricing', () => {
    const price = { inputPricePerMillion: 7, outputPricePerMillion: 8 }
    expect(cost('deepseek/deepseek-chat', { 'deepseek/deepseek-chat': price })).toBeCloseTo(15)
  })

  describe('warnings', () => {
    const warn = vi.fn()
    const costOf = (model?: string, customPricing = {}) => {
      configureLogger({ warn })
      return cost(model, customPricing)
    }
    afterEach(() => {
      resetLogger()
      warn.mockClear()
    })

    it('says once for each unknown model that its price is the default', () => {
      for (const name of ['mystery-1', 'mystery-1', 'mystery-2']) costOf(name)
      new BudgetTracker({ maxCost: 1 }).checkBudget({ model: 'mystery-1', estimatedTokens: 1 })
      expect(warn.mock.calls.map(([message]) => message)).toEqual([
        expect.stringMatching(/"mystery-1".*\$1.*\$3.*customPricing/),
        expect.stringContaining('"mystery-2"'),
      ])
    })

    it('says once which model it assumes for a part of a name', () => {
      for (const name of ['chat', 'chat', 'gpt-6']) costOf(name)
      expect(warn.mock.calls.map(([message]) => message)).toEqual([
        expect.stringContaining(`"chat"`),
        expect.stringMatching(/"gpt-6".*openai\/gpt-6-astra.*\$10.*\$50.*customPricing/),
      ])
      expect(warn.mock.calls[0]![0]).toContain(findModelPricing('chat')!.assumedModel)
    })

    it('says nothing for a known price or no model', () => {
      costOf('gpt-4o')
      costOf('mystery-3', { 'mystery-3': { inputPricePerMillion: 1, outputPricePerMillion: 1 } })
      costOf()
      expect(warn).not.toHaveBeenCalled()
    })
  })

  it('counts its default for no model or an unknown one', () => {
    expect(cost()).toBeCloseTo(4)
    expect(cost('unheard-of')).toBeCloseTo(4)
  })
})

it('knows the price of gpt-oss-safeguard-20b on Bedrock, which the catalog has wrong', () => {
  const id = 'openai.gpt-oss-safeguard-20b'
  const price = { inputPricePerMillion: 0.07, outputPricePerMillion: 0.2 }
  for (const name of [id, `us.${id}`, `arn:aws:bedrock:us-east-1::foundation-model/${id}`]) {
    expect(findModelPricing(name), name).toEqual(price)
  }
})

it('gives no US price for GovCloud', () => {
  const claude = 'anthropic.claude-sonnet-4-5-20250929-v1:0'
  expect(findModelPricing(`us-gov.${claude}`)).toBeUndefined()
  const profile = `arn:aws-us-gov:bedrock:us-gov-west-1:123456789012:inference-profile/us-gov.${claude}`
  expect(findModelPricing(profile)).toBeUndefined()
  for (const id of [
    'mistral.pixtral-large-2502-v1:0',
    'openai.gpt-oss-safeguard-20b',
    'amazon.nova-pro-v1:0',
    claude,
  ]) {
    for (const partition of ['aws', 'aws-us-gov']) {
      const arn = `arn:${partition}:bedrock:us-gov-west-1::foundation-model/${id}`
      expect(findModelPricing(arn), arn).toBeUndefined()
    }
  }
})
