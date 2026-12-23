/** The `ai` of the sandbox: how long an answer may be, and what happens when it is cut off. */
import { expect, it, vi } from 'vitest'
import { generateSDKCode } from '../src/worker-template/sdk-generator.js'

type Method = (...args: unknown[]) => Promise<unknown>

function sandboxAi(stopReason: string) {
  const code = generateSDKCode()
  const start = code.indexOf('const __aiGateway__')
  const methods = code.slice(start, code.indexOf('createDatabaseTools(', start))
  const fetch = vi.fn(async (..._args: unknown[]) => ({
    output: { message: { content: [{ text: 'spam' }] } },
    stopReason,
  }))
  const end = '}; const ai = __aiMethods__; __aiGateway__.fetch = fetch; return ai'
  const make = new Function('fetch', methods + end)
  return { ai: make(fetch) as Record<string, Method>, fetch }
}

it.each([
  ['generate', ['Hi']],
  ['chat', [[{ role: 'user', content: 'Hi' }]]],
  ['complete', ['Hi']],
  ['classify', ['Hi', ['ham', 'spam']]],
  ['summarize', ['Hi']],
])('%s() sets no limit of its own, and refuses an answer that was cut off', async (name, args) => {
  const { ai, fetch } = sandboxAi('end_turn')
  await ai[name]!(...args)
  expect(fetch.mock.calls[0]![2]).not.toHaveProperty('inferenceConfig')
  await ai[name]!(...args, { maxTokens: 9 })
  expect(fetch.mock.calls[1]![2]).toMatchObject({ inferenceConfig: { maxTokens: 9 } })
  for (const reason of ['max_tokens', 'model_context_window_exceeded']) {
    await expect(sandboxAi(reason).ai[name]!(...args)).rejects.toThrow('cut off')
  }
})
