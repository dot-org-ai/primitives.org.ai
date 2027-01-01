/**
 * Tests for model listing, resolution, and search
 *
 * These are pure unit tests - no external API calls needed.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import {
  list,
  get,
  search,
  resolve,
  resolveWithProvider,
  DIRECT_PROVIDERS,
  type ResolvedModel,
  modelsFor,
} from '../src/models.js'
import { ALIASES } from '../src/aliases.js'

describe('list', () => {
  it('returns an array of models', () => {
    const models = list()
    expect(Array.isArray(models)).toBe(true)
  })

  it('returns models with required properties', () => {
    const models = list()
    if (models.length > 0) {
      const model = models[0]
      expect(model).toHaveProperty('id')
      expect(model).toHaveProperty('name')
      expect(model).toHaveProperty('context_length')
      expect(model).toHaveProperty('pricing')
      expect(model.pricing).toHaveProperty('prompt')
      expect(model.pricing).toHaveProperty('completion')
    }
  })

  it('caches results on subsequent calls', () => {
    const models1 = list()
    const models2 = list()
    expect(models1).toBe(models2) // Same reference
  })
})

describe('get', () => {
  it('returns undefined for non-existent model', () => {
    const model = get('non-existent/model-id')
    expect(model).toBeUndefined()
  })

  it('returns model info for valid model ID', () => {
    const models = list()
    if (models.length > 0) {
      const firstModel = models[0]
      const retrieved = get(firstModel.id)
      expect(retrieved).toBeDefined()
      expect(retrieved?.id).toBe(firstModel.id)
      expect(retrieved?.name).toBe(firstModel.name)
    }
  })

  it.each(Object.keys(ALIASES))('has the model of the alias %s', (alias) => {
    expect(get(ALIASES[alias]!)).toBeDefined()
  })

  it('performs exact match only', () => {
    const models = list()
    if (models.length > 0) {
      const model = models[0]
      const partialId = model.id.split('/')[0] // Just the provider
      const result = get(partialId)
      // Should not match partial ID
      if (result) {
        expect(result.id).toBe(partialId) // Only matches if there's an exact model with this ID
      }
    }
  })
})

describe('search', () => {
  it('returns empty array for no matches', () => {
    const results = search('this-should-not-match-anything-12345')
    expect(results).toEqual([])
  })

  it('searches by model ID', () => {
    const models = list()
    if (models.length > 0) {
      const model = models[0]
      const idPart = model.id.split('/')[0] // Provider name
      const results = search(idPart)
      expect(results.length).toBeGreaterThan(0)
      expect(results.some((m) => m.id.includes(idPart))).toBe(true)
    }
  })

  it('searches by model name', () => {
    const models = list()
    if (models.length > 0) {
      const model = models[0]
      const namePart = model.name.split(' ')[0].toLowerCase()
      const results = search(namePart)
      expect(results.length).toBeGreaterThan(0)
    }
  })

  it('is case-insensitive', () => {
    const models = list()
    if (models.length > 0) {
      const model = models[0]
      const idLower = model.id.toLowerCase()
      const idUpper = model.id.toUpperCase()
      const resultsLower = search(idLower)
      const resultsUpper = search(idUpper)
      expect(resultsLower).toEqual(resultsUpper)
    }
  })

  it('searches in both id and name fields', () => {
    const models = list()
    if (models.length > 0) {
      // Find a model and search for part of its name
      const model = models.find((m) => m.name.includes(' '))
      if (model) {
        const namePart = model.name.split(' ')[0].toLowerCase()
        const results = search(namePart)
        expect(
          results.some((m) => m.id === model.id || m.name.toLowerCase().includes(namePart))
        ).toBe(true)
      }
    }
  })

  it('returns multiple matches', () => {
    const models = list()
    if (models.length > 1) {
      // Search for a common term that should match multiple models
      const commonProviders = ['anthropic', 'openai', 'google', 'meta']
      for (const provider of commonProviders) {
        const results = search(provider)
        if (results.length > 1) {
          expect(results.length).toBeGreaterThan(1)
          break
        }
      }
    }
  })
})

describe('resolve', () => {
  beforeEach(() => {
    // Ensure we have fresh data
    list()
  })

  describe('alias resolution', () => {
    it('resolves known aliases', () => {
      const result = resolve('opus')
      expect(result).toBe(ALIASES['opus'])
    })

    it('resolves claude alias', () => {
      const result = resolve('claude')
      expect(result).toBe(ALIASES['claude'])
    })

    it('resolves gpt alias', () => {
      const result = resolve('gpt')
      expect(result).toBe(ALIASES['gpt'])
    })

    it('resolves llama alias', () => {
      const result = resolve('llama')
      expect(result).toBe(ALIASES['llama'])
    })

    it('is case-insensitive for aliases', () => {
      const lower = resolve('opus')
      const upper = resolve('OPUS')
      const mixed = resolve('Opus')
      expect(lower).toBe(upper)
      expect(lower).toBe(mixed)
    })

    it('handles whitespace in input', () => {
      const result = resolve('  opus  ')
      expect(result).toBe(ALIASES['opus'])
    })

    it('resolves all documented aliases', () => {
      // Test key aliases from the README
      const aliasesToTest = [
        ['opus', 'anthropic/claude-opus-4.5'],
        ['sonnet', 'anthropic/claude-sonnet-4.5'],
        ['haiku', 'anthropic/claude-haiku-4.5'],
        ['gpt-4o', 'openai/gpt-4o'],
        ['gemini', 'google/gemini-3.5-flash-lite'],
        ['llama-70b', 'meta-llama/llama-3.3-70b-instruct'],
        ['mistral', 'mistralai/mistral-large-4-0'],
      ]

      for (const [alias, expected] of aliasesToTest) {
        const result = resolve(alias)
        expect(result).toBe(expected)
      }
    })
  })

  describe('full ID passthrough', () => {
    it('returns full ID as-is if it exists', () => {
      const models = list()
      if (models.length > 0) {
        const model = models[0]
        const result = resolve(model.id)
        expect(result).toBe(model.id)
      }
    })

    it('returns unknown full ID as-is', () => {
      const unknownId = 'unknown-provider/unknown-model'
      const result = resolve(unknownId)
      expect(result).toBe(unknownId)
    })

    it('detects full ID by slash character', () => {
      const result = resolve('custom/model-name')
      expect(result).toBe('custom/model-name')
    })
  })

  describe('partial name search', () => {
    it('finds model by partial name', () => {
      const models = list()
      if (models.length > 0) {
        const model = models[0]
        const provider = model.id.split('/')[0]
        const result = resolve(provider)
        // Should find a model from that provider
        expect(result).toContain('/')
      }
    })

    it('returns first match for partial search', () => {
      const result = resolve('claude')
      // Should return an alias if it exists, or search result
      expect(result).toBeTruthy()
      expect(typeof result).toBe('string')
    })

    // What these names ran before the list grew on 2026-12-22. A name that moves changes what people pay.
    it.each([
      ['claude-opus', 'anthropic/claude-opus-4.5'],
      ['claude-sonnet', 'anthropic/claude-sonnet-4.5'],
      ['claude-haiku', 'anthropic/claude-haiku-4.5'],
      ['claude-opus-4', 'anthropic/claude-opus-4.5'],
      ['gpt-5', 'openai/gpt-5.1'],
      ['gpt-5.1', 'openai/gpt-5.1'],
      ['gemini-3', 'google/gemini-3-pro-image-preview'],
      ['grok-4', 'x-ai/grok-4.1-fast:free'],
      ['kimi', 'moonshotai/kimi-linear-48b-a3b-instruct'],
      ['ministral-8b', 'mistralai/ministral-8b'],
      ['command-a', 'cohere/command-a'],
    ])('keeps %s at %s', (name, id) => {
      expect(resolve(name)).toBe(id)
    })

    it.each([
      ['claude-opus-5.6', 'anthropic/claude-opus-5.6'],
      ['gpt-6.2-sol', 'openai/gpt-6.2-sol'], // not gpt-6.2-sol-pro
      ['claude-sonnet-5', 'anthropic/claude-sonnet-5'], // not claude-sonnet-5.6
      ['claude-opus-5.6:batch', 'anthropic/claude-opus-5.6:batch'],
    ])('finds the newer model %s by its whole name', (name, id) => {
      expect(resolve(name)).toBe(id)
    })

    // The makers say so on their pages, 2026-12-22
    it.each([
      ['gpt-5.6', 'openai/gpt-5.6-sol'],
      ['deepseek-flash', 'deepseek/deepseek-v4.1-flash-1214'],
      ['mistral-medium-latest', 'mistralai/mistral-medium-3-5'],
      ['codestral-latest', 'mistralai/codestral-2508'],
      ['grok-4.7-latest', 'x-ai/grok-4.7'],
      ['gemini-flash-latest', '~google/gemini-flash-latest'],
    ])('knows the name %s of the maker for %s', (name, id) => {
      expect(resolve(name)).toBe(id)
      expect(get(id)).toBeDefined()
    })

    it.each([
      ['gemini-3.8', 'google/gemini-3.8-flash'],
      ['gemini-hel', 'google/gemini-helium'],
      ['mistral-large-4', 'mistralai/mistral-large-4-0'],
    ])('finds the only new model that fits %s: %s', (name, id) => {
      expect(resolve(name)).toBe(id)
    })

    it.each([
      ...['gpt-6', 'gpt-6.1', 'gpt-6.2', 'claude-fable', 'gemini-4', 'claude-sonnet-5.'], // several sizes or versions
      ...['gpt-6.2-cy', 'claude-mythos', 'lyria-4-'], // only special models
      'elium', // not the start of a word
    ])('passes on the new name %s, which does not say which model', (name) => {
      expect(resolve(name)).toBe(name)
    })

    it.each(['constructor', '__proto__'])('returns %s as it is', (name) => {
      expect(resolve(name)).toBe(name)
    })

    it('returns input as-is if no matches found', () => {
      const input = 'unknown-model-xyz'
      const result = resolve(input)
      expect(result).toBe(input)
    })
  })

  describe('modelsFor', () => {
    const ids = (name: string) => modelsFor(name).map(({ id }) => id)

    it('has the model that a short name runs', () => {
      expect(ids('claude-opus')).toEqual(['anthropic/claude-opus-4.5'])
      expect(ids(' Gemini-3.8 ')).toEqual(['google/gemini-3.8-flash'])
    })

    it('has all normal models that fit a name which runs none', () => {
      expect(ids('gpt-6.2').sort()).toEqual([
        'openai/gpt-6.2-astra',
        'openai/gpt-6.2-astra-pro',
        'openai/gpt-6.2-sol',
        'openai/gpt-6.2-sol-pro',
      ])
    })

    it('has special models only if no other fits', () => {
      expect(ids('gpt-6.2-cy')).toEqual(['openai/gpt-6.2-cyber'])
    })

    it.each(['', 'atest', 'unheard-of', 'openai/gpt-6'])('has none for %j', (name) => {
      expect(modelsFor(name)).toEqual([])
    })
  })

  describe('resolution priority', () => {
    it('prioritizes aliases over search', () => {
      // 'opus' is an alias, so it should resolve to the alias target
      // even if there are other models containing 'opus'
      const result = resolve('opus')
      expect(result).toBe(ALIASES['opus'])
    })

    it('checks full ID before partial search', () => {
      const models = list()
      if (models.length > 0) {
        const model = models[0]
        const result = resolve(model.id)
        expect(result).toBe(model.id)
      }
    })
  })
})

describe('resolveWithProvider', () => {
  it('extracts provider from model ID', () => {
    const result = resolveWithProvider('opus')
    expect(result.provider).toBe('anthropic')
  })

  it('includes resolved model ID', () => {
    const result = resolveWithProvider('opus')
    expect(result.id).toBe(ALIASES['opus'])
  })

  it('identifies direct routing support', () => {
    const anthropic = resolveWithProvider('opus')
    expect(anthropic.supportsDirectRouting).toBe(true)

    const openai = resolveWithProvider('gpt')
    expect(openai.supportsDirectRouting).toBe(true)

    const google = resolveWithProvider('gemini')
    expect(google.supportsDirectRouting).toBe(true)
  })

  it('identifies non-direct providers', () => {
    // Use a model from a provider not in DIRECT_PROVIDERS
    const models = list()
    const nonDirectModel = models.find((m) => {
      const provider = m.id.split('/')[0]
      return !(DIRECT_PROVIDERS as readonly string[]).includes(provider)
    })

    if (nonDirectModel) {
      const result = resolveWithProvider(nonDirectModel.id)
      expect(result.supportsDirectRouting).toBe(false)
    }
  })

  it('includes full model info if available', () => {
    const result = resolveWithProvider('opus')
    if (result.model) {
      expect(result.model).toHaveProperty('id')
      expect(result.model).toHaveProperty('name')
      expect(result.model).toHaveProperty('pricing')
    }
  })

  it('includes provider model ID if available', () => {
    const result = resolveWithProvider('opus')
    if (result.model?.provider_model_id) {
      expect(result.providerModelId).toBeDefined()
      expect(typeof result.providerModelId).toBe('string')
    }
  })

  it.each([
    ['opus', 'claude-opus-4-5-20251101'],
    ['haiku', 'claude-haiku-4-5-20251001'],
  ])('still calls Anthropic directly for %s', (alias, nativeId) => {
    const { model, providerModelId } = resolveWithProvider(alias)
    expect(model?.provider).toBe('anthropic')
    expect(providerModelId).toBe(nativeId)
  })

  it('routes gpt-4o to the standard model, not to the 64k output alpha', () => {
    expect(resolveWithProvider('openai/gpt-4o').providerModelId).toBe('gpt-4o')
  })

  it.each([
    'openai/gpt-5-image', // had the ID of gpt-5
    'openai/gpt-5-image-mini', // had the ID of gpt-5-mini
    'openai/o3-mini-high', // had the ID of o3-mini, without the high effort
    'openai/o4-mini-high',
    'openai/gpt-3.5-turbo-0613', // had the name of an Azure deployment
    'openai/gpt-4o-2024-08-06', // had the name of an Azure deployment
    'perplexity/sonar-pro-search', // had the ID of sonar-pro
  ])('has no native ID for %s, so that it goes through the gateway', (id) => {
    const { model, providerModelId } = resolveWithProvider(id)
    expect(model?.id).toBe(id)
    expect(providerModelId).toBeUndefined()
    expect(model?.endpoint).toBeUndefined()
  })

  it('has no native ID that two models with different prices share', () => {
    const owners = new Map<string, { id: string; price: string }>()
    const shared: string[] = []
    for (const { id, provider, provider_model_id, pricing } of list()) {
      if (!provider_model_id) continue
      // `openai/default` is a tier of `openai`
      const key = `${provider?.split('/')[0]} ${provider_model_id}`
      const price = `${pricing.prompt} ${pricing.completion}`
      const owner = owners.get(key)
      if (owner && owner.price !== price) shared.push(`${key}: ${owner.id}, ${id}`)
      owners.set(key, { id, price })
    }
    expect(shared).toEqual([])
  })

  it('handles unknown models gracefully', () => {
    const result = resolveWithProvider('unknown/model')
    expect(result.id).toBe('unknown/model')
    expect(result.provider).toBe('unknown')
    expect(result.model).toBeUndefined()
  })

  it('handles models without provider prefix', () => {
    const result = resolveWithProvider('opus')
    expect(result.provider).toBeTruthy()
    expect(result.id).toContain('/')
  })
})

describe('DIRECT_PROVIDERS', () => {
  it('contains expected providers', () => {
    expect(DIRECT_PROVIDERS).toContain('anthropic')
    expect(DIRECT_PROVIDERS).toContain('openai')
    expect(DIRECT_PROVIDERS).toContain('google')
  })

  it('has exactly 3 providers', () => {
    expect(DIRECT_PROVIDERS.length).toBe(3)
  })

  it('is readonly', () => {
    // Type check - this should compile
    const providers: readonly string[] = DIRECT_PROVIDERS
    expect(providers).toBeDefined()
  })
})

describe('ModelInfo type', () => {
  it('models have correct structure', () => {
    const models = list()
    if (models.length > 0) {
      const model = models[0]
      expect(typeof model.id).toBe('string')
      expect(typeof model.name).toBe('string')
      expect(typeof model.context_length).toBe('number')
      expect(typeof model.pricing.prompt).toBe('string')
      expect(typeof model.pricing.completion).toBe('string')

      if (model.architecture) {
        expect(typeof model.architecture.modality).toBe('string')
        expect(Array.isArray(model.architecture.input_modalities)).toBe(true)
        expect(Array.isArray(model.architecture.output_modalities)).toBe(true)
      }
    }
  })
})

describe('ResolvedModel type', () => {
  it('returns complete resolution info', () => {
    const result: ResolvedModel = resolveWithProvider('opus')
    expect(result).toHaveProperty('id')
    expect(result).toHaveProperty('provider')
    expect(result).toHaveProperty('supportsDirectRouting')
    expect(typeof result.id).toBe('string')
    expect(typeof result.provider).toBe('string')
    expect(typeof result.supportsDirectRouting).toBe('boolean')
  })
})
