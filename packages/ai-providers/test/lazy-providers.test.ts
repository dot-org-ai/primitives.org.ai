/**
 * Verifies lazy per-provider initialization: resolving one model on the default
 * registry only loads that provider's SDK, never the other 5.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'

const loaded = vi.hoisted(() => [] as string[])

vi.mock('@ai-sdk/openai', () => ({
  createOpenAI: () => {
    loaded.push('openai')
    return Object.assign(() => ({}), { languageModel: (id: string) => ({ provider: 'openai', modelId: id }) })
  },
}))
vi.mock('@ai-sdk/anthropic', () => ({
  createAnthropic: () => {
    loaded.push('anthropic')
    return Object.assign(() => ({}), { languageModel: (id: string) => ({ provider: 'anthropic', modelId: id }) })
  },
}))
vi.mock('@ai-sdk/google', () => ({
  createGoogleGenerativeAI: () => {
    loaded.push('google')
    return Object.assign(() => ({}), { languageModel: (id: string) => ({ provider: 'google', modelId: id }) })
  },
}))
vi.mock('@ai-sdk/amazon-bedrock', () => ({
  createAmazonBedrock: () => {
    loaded.push('bedrock')
    return Object.assign(() => ({}), { languageModel: (id: string) => ({ provider: 'bedrock', modelId: id }) })
  },
}))

import { configureRegistry, getRegistry, model } from '../src/registry.js'

describe('lazy per-provider initialization', () => {
  beforeEach(async () => {
    loaded.length = 0
    await configureRegistry({
      openaiApiKey: 'test',
      anthropicApiKey: 'test',
      googleApiKey: 'test',
      openrouterApiKey: 'test',
    })
  })

  it('loads zero provider SDKs on getRegistry()', async () => {
    await getRegistry()
    expect(loaded).toEqual([])
  })

  it('loads only the anthropic SDK when resolving an anthropic model', async () => {
    await model('anthropic:claude-sonnet-4-5')
    expect(loaded).toEqual(['anthropic'])
  })

  it('loads only the openai SDK when resolving an openai model', async () => {
    await model('openai:gpt-4o')
    expect(loaded).toEqual(['openai'])
  })
})
