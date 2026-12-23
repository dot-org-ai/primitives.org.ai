/** The models of the catalog that Anthropic still serves. Without `maxTokens`, `@ai-sdk/anthropic` sends the limit that it knows for the model, else 4096 */
import { createRequire } from 'node:module'
import { list } from 'language-models'
import { expect, it, vi } from 'vitest'
import { generateObject, generateText } from '../src/index.js'

const fromProviders = createRequire(new URL('../../ai-providers/package.json', import.meta.url))
const { createAnthropic } = fromProviders('@ai-sdk/anthropic')

const current = list().flatMap(
  ({ id, provider_model_id: name, top_provider: { max_completion_tokens: limit } }) =>
    id.startsWith('anthropic/') && /^claude-(?!3)/.test(name ?? '') && !name.includes('@') && limit
      ? [[name, limit] as const]
      : []
)

it.each(current)('%s gets %i tokens for an answer', async (name, limit) => {
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const { tools } = JSON.parse(String(init?.body))
    const content = tools
      ? { type: 'tool_use', id: 't', name: 'json', input: { a: 'b' } }
      : { type: 'text', text: '{"a":"b"}' }
    return Response.json({
      type: 'message',
      id: 'm',
      model: name,
      role: 'assistant',
      content: [content],
      stop_reason: tools ? 'tool_use' : 'end_turn',
      usage: { input_tokens: 1, output_tokens: 2 },
    })
  })
  const model = createAnthropic({ apiKey: 'x', fetch })(name)
  expect((await generateText({ model, prompt: 'x' })).text).toBe('{"a":"b"}')
  expect((await generateObject({ model, prompt: 'x', schema: { a: 'a' } })).object).toEqual({
    a: 'b',
  })
  const limits = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).max_tokens)
  expect(limits).toEqual([limit, limit])
})
