/** Providers refuse a tool name with a dot. The caller sees its own names, the model sees others. */
import { beforeEach, expect, it, vi } from 'vitest'
import { jsonSchema } from 'ai'
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test'
import type { LanguageModelV3CallOptions, LanguageModelV3Content } from '@ai-sdk/provider'
import { generateText, streamText } from '../src/index.js'

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}
const NAME = 'communication.email.send'
const SAFE = 'communication_email_send'

/** Calls the tool, and then says that it is done */
function mailing(toolName = SAFE) {
  const call = { type: 'tool-call', toolCallId: '1', toolName, input: '{"to":"a"}' } as const
  const done = { type: 'text', text: 'Sent' } as const
  const reason = (first: boolean) =>
    first ? { unified: 'tool-calls' as const, raw: 'x' } : { unified: 'stop' as const, raw: 'x' }
  let calls = 0
  return new MockLanguageModelV3({
    doGenerate: async () => {
      const first = calls++ === 0
      const content: LanguageModelV3Content[] = [first ? call : done]
      return { content, finishReason: reason(first), usage, warnings: [] }
    },
    doStream: async () => {
      const first = calls++ === 0
      return {
        stream: convertArrayToReadableStream([
          ...(first
            ? ([
                { type: 'tool-input-start', id: '1', toolName },
                { type: 'tool-input-delta', id: '1', delta: call.input },
                { type: 'tool-input-end', id: '1' },
                call,
              ] as const)
            : ([
                { type: 'text-start', id: '2' },
                { type: 'text-delta', id: '2', delta: done.text },
                { type: 'text-end', id: '2' },
              ] as const)),
          { type: 'finish', finishReason: reason(first), usage } as const,
        ]),
      }
    },
  })
}

const execute = vi.fn(async () => 'ok')
beforeEach(() => execute.mockClear())
const tool = { description: 'Send', inputSchema: jsonSchema({ type: 'object' }), execute }
const options = (model: MockLanguageModelV3, name = NAME) => ({
  model,
  prompt: 'Hi',
  tools: { [name]: tool },
  toolChoice: { type: 'tool' as const, toolName: name },
  maxSteps: 2,
})
/** All names of tools in a request */
const namesIn = ({ tools, toolChoice, prompt }: LanguageModelV3CallOptions) => ({
  tools: tools?.map(({ name }) => name),
  choice: toolChoice?.type === 'tool' ? toolChoice.toolName : undefined,
  prompt: prompt
    .flatMap(({ content }): unknown[] => (typeof content === 'string' ? [] : content))
    .flatMap((part) => (part as { toolName?: string }).toolName ?? []),
})
const SENT = [
  { tools: [SAFE], choice: SAFE, prompt: [] },
  { tools: [SAFE], choice: SAFE, prompt: [SAFE, SAFE] },
]

it('generateText() gives the model names that all providers take', async () => {
  const model = mailing()
  const onStepFinish = vi.fn()
  const { text, steps } = await generateText({ ...options(model), onStepFinish })
  expect(text).toBe('Sent')
  expect(execute).toHaveBeenCalledOnce()
  expect(model.doGenerateCalls.map(namesIn)).toEqual(SENT)
  expect(steps[0]!.toolCalls).toMatchObject([{ toolName: NAME }])
  expect(steps[0]!.toolResults).toMatchObject([{ toolName: NAME, output: 'ok' }])
  expect(onStepFinish.mock.calls[0]![0].toolCalls).toMatchObject([{ toolName: NAME }])
})

it('streamText() too', async () => {
  const model = mailing()
  const { fullStream } = await streamText(options(model))
  const names = (await Array.fromAsync(fullStream)).flatMap((part) =>
    'toolName' in part ? [[part.type, part.toolName]] : []
  )
  expect(names).toEqual([
    ['tool-input-start', NAME],
    ['tool-call', NAME],
    ['tool-result', NAME],
  ])
  expect(execute).toHaveBeenCalledOnce()
  expect(model.doStreamCalls.map(namesIn)).toEqual(SENT)
})

it('leaves a request alone whose names all fit', async () => {
  const model = mailing('send')
  await generateText(options(model, 'send'))
  expect(execute).toHaveBeenCalledOnce()
  expect(namesIn(model.doGenerateCalls[1]!)).toEqual({
    tools: ['send'],
    choice: 'send',
    prompt: ['send', 'send'],
  })
})
