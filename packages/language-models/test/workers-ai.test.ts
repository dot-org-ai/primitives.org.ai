import { expect, it } from 'vitest'
import { resolveWithProvider } from '../src/index.js'
import { workersAIName } from '../src/workers-ai.js'

const NAMES = [
  ['@cf/openai/gpt-oss-120b', '@cf/openai/gpt-oss-120b'],
  ['@hf/nousresearch/hermes', '@hf/nousresearch/hermes'],
  ['workers-ai/@cf/meta/x', '@cf/meta/x'],
  ['workers-ai/@hf/meta/x', '@hf/meta/x'],
  ['workers-ai:@cf/meta/x', '@cf/meta/x'],
  ['cloudflare/@cf/meta/x', '@cf/meta/x'],
  ['cloudflare:@cf/meta/x', '@cf/meta/x'],
] as const

it.each(NAMES)('knows %s as a model of Workers AI', (model, name) => {
  expect(workersAIName(model)).toBe(name)
  expect(resolveWithProvider(model)).toEqual({
    id: name,
    provider: 'cloudflare',
    providerModelId: name,
    supportsDirectRouting: false,
  })
})

it.each(['workers-ai/meta/x', 'workers-ai:x', 'workers-ai/', 'workers-ai/@cf/'])(
  'refuses %s, which names no model',
  (model) => {
    expect(() => workersAIName(model)).toThrow('must have @cf/ or @hf/')
    expect(() => resolveWithProvider(model)).toThrow('must have @cf/ or @hf/')
  }
)

it.each(['openai/gpt-4o', 'opus', '', 'cloudflare/x', 'meta-llama/@cf/x', '@cfx/y', '@cf'])(
  'leaves %j to other providers',
  (model) => expect(workersAIName(model)).toBeUndefined()
)
