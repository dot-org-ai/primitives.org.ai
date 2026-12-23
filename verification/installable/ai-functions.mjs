// Asks a model for an object, with the AI SDK that a fresh install gets. The model is made up.
import assert from 'node:assert/strict'
import { generateObject } from 'ai-functions'

const answering = (text, reason) => ({
  specificationVersion: 'v3',
  provider: 'none',
  modelId: 'none',
  supportedUrls: {},
  doGenerate: async () => ({
    content: [{ type: 'text', text }],
    finishReason: { unified: reason, raw: reason },
    usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
    warnings: [],
  }),
})
const ask = (text, reason) =>
  generateObject({ model: answering(text, reason), schema: { city: 'A city' }, prompt: 'Hi' })

assert.deepEqual((await ask('{"city":"Oslo"}', 'stop')).object, { city: 'Oslo' })
await assert.rejects(ask('{"city":"Os', 'length'), { name: 'OutputLimitError', retryable: false })
