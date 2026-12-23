import { expect, it } from 'vitest'
import { wholeUsage } from '../src/whole-usage.js'

type Wrap = NonNullable<ReturnType<typeof wholeUsage>['wrapGenerate']>
type WrapStream = NonNullable<ReturnType<typeof wholeUsage>['wrapStream']>

const answer = {
  usage: { inputTokens: 1000, outputTokens: 10, totalTokens: 1010, cachedInputTokens: 100_000 },
  providerMetadata: { anthropic: { cacheCreationInputTokens: 2000 } },
}
const { wrapGenerate, wrapStream } = wholeUsage(false)
const generate = (result: unknown) =>
  wrapGenerate!({ doGenerate: async () => result } as unknown as Parameters<Wrap>[0])
const stream = (parts: ReadableStream) =>
  wrapStream!({
    doStream: async () => ({ stream: parts }),
  } as unknown as Parameters<WrapStream>[0])

it('adds the tokens of the cache only once if it is there twice', async () => {
  const once = await generate(answer)
  expect(once.usage).toMatchObject({ inputTokens: 103_000, totalTokens: 103_010 })
  expect(await generate(once)).toEqual(once)

  const parts = new ReadableStream({
    start(controller) {
      controller.enqueue({ type: 'finish', finishReason: 'stop', ...answer })
      controller.close()
    },
  })
  const twice = (await stream((await stream(parts)).stream)).stream
  for await (const part of twice as unknown as AsyncIterable<unknown>)
    expect(part).toMatchObject(once)
})
