/** A field of lists`…` was a text or a boolean if its name did not look like that of a list */
import { MockLanguageModelV3 } from 'ai/test'
import { expect, it, vi } from 'vitest'
import { lists } from '../src/index.js'
import type * as aiProvidersModule from 'ai-providers'

const fixture = vi.hoisted(() => ({ model: undefined as unknown }))
vi.mock('ai-providers', async (importActual) => ({
  ...(await importActual<typeof aiProvidersModule>()),
  model: async () => fixture.model,
}))

it('asks for a list for every field, whatever its name', async () => {
  const answer = { mustHave: ['a'], missing: ['b'], risks: ['c'] }
  const model = new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: 'text', text: JSON.stringify(answer) }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } as never,
      warnings: [],
    }),
  })
  fixture.model = model
  const { mustHave, missing, risks } = lists`requirements`
  expect(await Promise.all([mustHave, missing, risks])).toEqual([['a'], ['b'], ['c']])
  expect(model.doGenerateCalls[0]!.responseFormat).toMatchObject({
    schema: {
      properties: {
        mustHave: { type: 'array' },
        missing: { type: 'array' },
        risks: { type: 'array' },
      },
    },
  })
})
