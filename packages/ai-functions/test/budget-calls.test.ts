/** What the calls of this package record in the budget of `withBudget()`, here with a scripted model */
import { generateText as sdkGenerateText, wrapLanguageModel, tool } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import '../src/batch/memory.js'
import {
  AgenticLoop,
  ai,
  BudgetExceededError,
  budgetMiddleware,
  BudgetTracker,
  cacheMiddleware,
  configure,
  createBatch,
  generateObject,
  generateText,
  list,
  registerBatchAdapter,
  registerFlexAdapter,
  resetContext,
  streamObject,
  streamText,
  withBudget,
  withContext,
  is,
  write,
  type BatchResult,
  OutputLimitError,
  reportedCost,
} from '../src/index.js'
import type * as Lib from '../src/index.js'
import { createBatchMap } from '../src/batch-map.js'
import { memoryAdapter } from '../src/batch/memory.js'

interface Reply {
  text?: string
  tool?: boolean
  finish?: string
  input?: number
  output?: number
  /** What OpenRouter charged */
  charged?: number
  /** A stream ends with this error instead of its last part */
  breaks?: boolean
  noUsage?: boolean
}

const replies: Array<Reply | Error> = []
/** Wait for this before each answer */
let gate: Promise<void> | undefined

async function next(): Promise<Reply> {
  const reply = replies.length > 1 ? replies.shift()! : replies[0] ?? {}
  await gate
  if (reply instanceof Error) throw reply
  return reply
}
const partsOf = ({ text = '{"text":"Hi","result":"Hi","items":["a","b"]}', tool: asks }: Reply) =>
  asks
    ? [{ type: 'tool-call', toolCallId: 'c', toolName: 'weather', input: '{}' }]
    : [{ type: 'text', text }]
const endOf = ({ tool: asks, finish, input = 10, output = 5, charged, noUsage }: Reply) => ({
  finishReason: { unified: finish ?? (asks ? 'tool-calls' : 'stop'), raw: undefined },
  usage: noUsage
    ? { inputTokens: { total: undefined }, outputTokens: { total: undefined } }
    : { inputTokens: { total: input }, outputTokens: { total: output } },
  ...(charged !== undefined && {
    providerMetadata: { openrouter: { usage: { cost: charged, isByok: false } } },
  }),
})
const doGenerate = vi.fn(async (_options: unknown) => {
  const reply = await next()
  return { content: partsOf(reply), warnings: [], ...endOf(reply) }
})
const doStream = vi.fn(async (_options: unknown) => {
  const reply = await next()
  const [part] = partsOf(reply)
  const parts: Array<Record<string, unknown> | Error> = [{ type: 'stream-start', warnings: [] }]
  if (part!.type === 'text') {
    parts.push({ type: 'text-start', id: 't' })
    for (const delta of (part as { text: string }).text.match(/.{1,8}/gs) ?? []) {
      parts.push({ type: 'text-delta', id: 't', delta })
    }
    if (reply.breaks) parts.push(new Error('connection lost'))
    parts.push({ type: 'text-end', id: 't' })
  } else parts.push(part!)
  parts.push({ type: 'finish', ...endOf(reply) })
  const stream = new ReadableStream({
    pull(controller) {
      const each = parts.shift()
      if (!each) controller.close()
      else if (each instanceof Error) controller.error(each)
      else controller.enqueue(each)
    },
  })
  return { stream }
})
const scripted = {
  specificationVersion: 'v3',
  provider: 'scripted',
  modelId: 'gpt-4o',
  supportedUrls: {},
  doGenerate,
  doStream,
} as never

vi.mock('ai-providers', () => ({ model: async () => scripted }))

const tools = {
  weather: tool({ description: 'Weather', inputSchema: z.object({}), execute: async () => 'Sun' }),
}
const schema = { text: 'A text' }
const text = (more = {}) => generateText({ model: 'any', prompt: 'Hi', ...more })
const calls = () => doGenerate.mock.calls.length + doStream.mock.calls.length
async function readAll(stream: AsyncIterable<unknown>) {
  for await (const _part of stream);
}

beforeEach(() => {
  replies.length = 0
  gate = undefined
  doGenerate.mockClear()
  doStream.mockClear()
  resetContext()
})
afterEach(() => {
  for (const provider of ['openai', 'anthropic'] as const) {
    registerBatchAdapter(provider, memoryAdapter)
  }
  registerFlexAdapter('openai', null as never)
})

/** The tokens that the budget has after this */
const tokensOf = (run: (tracker: BudgetTracker) => Promise<unknown>, options = {}) =>
  withBudget(options, async (tracker) => {
    await run(tracker)
    return tracker.getTotalTokens()
  })

describe('withBudget() counts the calls inside it', () => {
  it.each<[string, () => Promise<unknown>, number]>([
    ['generateText()', () => text(), 1],
    ['generateObject()', () => generateObject({ model: 'any', schema, prompt: 'Hi' }), 1],
    ['a template', async () => await ai`Say hi`, 1],
    ['write()', async () => await write('Hi'), 1],
    ['a stream of a template', async () => readAll(write('Hi').stream().textStream), 1],
    [
      'streamText()',
      async () => readAll((await streamText({ model: 'any', prompt: 'Hi' })).textStream),
      1,
    ],
    [
      'streamObject()',
      async () =>
        readAll((await streamObject({ model: 'any', schema, prompt: 'Hi' })).partialObjectStream),
      1,
    ],
    ['a list and its map()', async () => await list`two`.map((each) => write`about ${each}`), 3],
  ])('%s', async (_what, run, expected) => {
    expect(await tokensOf(run)).toBe(expected * 15)
    expect(calls()).toBe(expected)
  })

  it('at the price of the model that answered', async () => {
    replies.push({ input: 1_000_000, output: 0 })
    await withBudget({}, async (tracker) => {
      await text()
      expect(tracker.getCostByModel()).toEqual({ 'gpt-4o': 2.5 })
    })
  })

  it('at the custom price of the name in the call', async () => {
    replies.push({ input: 1_000_000, output: 0 })
    const customPricing = { mine: { inputPricePerMillion: 7, outputPricePerMillion: 7 } }
    await withBudget({ customPricing }, async (tracker) => {
      await text({ model: 'mine' })
      expect(tracker.getTotalCost()).toBe(7)
    })
  })

  it('with the amount that the provider reported', async () => {
    replies.push({ charged: 0.25 })
    await withBudget({}, async (tracker) => {
      await text()
      await readAll((await streamText({ model: 'any', prompt: 'Hi' })).textStream)
      expect(tracker.getTotalCost()).toBe(0.5)
    })
  })

  it('with a model of the older interface, which ai-providers returns', async () => {
    const v2 = {
      specificationVersion: 'v2',
      provider: 'old',
      modelId: 'gpt-4o',
      supportedUrls: {},
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'Hi' }],
        finishReason: 'stop',
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        warnings: [],
      }),
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({
              type: 'finish',
              finishReason: 'stop',
              usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
            })
            controller.close()
          },
        }),
      }),
    } as never
    expect(await tokensOf(() => text({ model: v2 }))).toBe(15)
    expect(
      await tokensOf(async () =>
        readAll((await streamText({ model: v2, prompt: 'Hi' })).textStream)
      )
    ).toBe(15)
  })

  it('but not those outside it', async () => {
    const tracker = await withBudget({}, async (own) => own)
    await text()
    expect(tracker.getTotalTokens()).toBe(0)
  })

  it('and only its own, when two budgets run at the same time', async () => {
    const model = scripted // Vitest gives the real module to the second import of a mock at one time
    const one = tokensOf(() => text({ model }))
    const two = tokensOf(async () => {
      await text({ model })
      await text({ model })
    })
    expect(await Promise.all([one, two])).toEqual([15, 30])
  })
})

describe('the limit', () => {
  const full = { maxTokens: 15 }

  it('stops the next call before it is sent, and the call that reaches it still gives its answer', async () => {
    await withBudget({ maxTokens: 12 }, async (tracker) => {
      expect((await text()).text).toContain('Hi')
      expect(tracker.getTotalTokens()).toBe(15)
      await expect(text()).rejects.toThrow(BudgetExceededError)
    })
    expect(calls()).toBe(1)
  })

  it('is reached when nothing is left', async () => {
    await expect(tokensOf(async () => (await text(), await text()), full)).rejects.toMatchObject({
      name: 'BudgetExceededError',
      type: 'tokens',
      limit: 15,
      current: 15,
    })
    expect(calls()).toBe(1)
  })

  it('counts dollars too', async () => {
    replies.push({ charged: 0.6 })
    const run = async () => {
      for (let i = 0; i < 9; i++) await text()
    }
    await expect(withBudget({ maxCost: 1 }, run)).rejects.toMatchObject({ type: 'cost', limit: 1 })
    expect(calls()).toBe(2)
  })

  it('stops a call with tools between its steps', async () => {
    replies.push({ tool: true })
    await expect(withBudget(full, () => text({ tools, maxSteps: 5 }))).rejects.toThrow(
      BudgetExceededError
    )
    expect(calls()).toBe(1)
  })

  it.each<[string, () => Promise<unknown>]>([
    ['streamText()', () => streamText({ model: 'any', prompt: 'Hi' })],
    ['streamObject()', () => streamObject({ model: 'any', schema, prompt: 'Hi' })],
    ['a template', async () => await ai`Say hi`],
    ['a stream of a template', async () => readAll(write('Hi').stream().textStream)],
    ['a batch', async () => (createBatchOf('Hi'), createBatchOf('Hi').submit())],
  ])('stops %s', async (_what, run) => {
    await withBudget(full, async () => {
      await text()
      await expect(run()).rejects.toThrow(BudgetExceededError)
    })
    expect(calls()).toBe(1)
  })

  it('leaves the results until then to map()', async () => {
    const items = list`two`
    replies.push({ text: '{"items":["a","b","c"]}' }, { text: 'one' })
    await expect(
      withBudget({ maxTokens: 40 }, async () => await items.map((each) => write`about ${each}`))
    ).rejects.toMatchObject({ name: 'BudgetExceededError', results: ['one', 'one', undefined] })
    expect(calls()).toBe(3)
  })

  it('does not stop calls that are already on their way', async () => {
    let open!: () => void
    gate = new Promise((resolve) => (open = resolve))
    await withBudget(full, async (tracker) => {
      const both = Promise.all([text({ model: scripted }), text({ model: scripted })])
      await vi.waitFor(() => expect(calls()).toBe(2), 10_000)
      open()
      await both
      expect(tracker.getTotalTokens()).toBe(30)
      await expect(text()).rejects.toThrow(BudgetExceededError)
    })
  })

  it('sends the alerts, also the one for a limit that was passed', async () => {
    const onAlert = vi.fn()
    await tokensOf(() => text(), { maxTokens: 12, alertThresholds: [0.5, 1], onAlert })
    expect(onAlert.mock.calls.map(([{ threshold }]) => threshold)).toEqual([0.5, 1])
  })
})

describe('a call without a complete answer', () => {
  it('counts nothing when it failed', async () => {
    replies.push(new Error('model is down'))
    expect(await tokensOf(() => text({ maxRetries: 0 }).catch(() => {}))).toBe(0)
  })

  it('counts an answer that was cut off or does not fit', async () => {
    const object = () =>
      generateObject({ model: 'any', schema: z.object({ n: z.number() }), prompt: 'Hi' })
    replies.push({ text: '{"n":', finish: 'length' }, { text: '{"n":"no"}' })
    const run = async () => {
      await expect(object()).rejects.toThrow('cut off')
      await expect(object()).rejects.toThrow()
    }
    expect(await tokensOf(run)).toBe(30)
  })

  it.each([
    ['was cut off', { text: '{"n":', finish: 'length' }],
    ['does not fit', { text: '{"n":"no"}' }],
  ])('counts all steps once if the last answer %s, as its error does', async (_what, last) => {
    const options = { model: 'any', schema: z.object({ n: z.number() }), prompt: 'Hi' }
    const withTools = { ...options, tools, maxSteps: 3 } as never
    replies.push({ tool: true }, last)
    const usage = { inputTokens: 20, outputTokens: 10 }
    const run = () => expect(generateObject(withTools)).rejects.toMatchObject({ usage })
    expect(await tokensOf(run)).toBe(30)
  })

  it('counts all steps of a stream once if it was cut off, as its error does', async () => {
    const usage = { inputTokens: 20, outputTokens: 10 }
    const options = { model: 'any', schema: z.object({ n: z.number() }), prompt: 'Hi' }
    const withTools = { ...options, tools, maxSteps: 3 } as never
    replies.push({ tool: true }, { text: '{"n":', finish: 'length' })
    const run = async () => {
      const { partialObjectStream } = await streamObject(withTools)
      await expect(readAll(partialObjectStream)).rejects.toMatchObject({ usage })
    }
    expect(await tokensOf(run)).toBe(30)
  })

  it('counts the steps before the one that failed', async () => {
    replies.push({ tool: true }, new Error('model is down'))
    const run = () => text({ tools, maxSteps: 5, maxRetries: 0 }).catch(() => {})
    expect(await tokensOf(run)).toBe(15)
  })

  const long = 'x'.repeat(400)
  it('estimates a stream that nobody reads to the end', async () => {
    replies.push({ text: long })
    await withBudget({}, async (tracker) => {
      const { textStream } = await streamText({ model: 'any', prompt: 'y'.repeat(400) })
      let read = 0
      for await (const part of textStream) if ((read += part.length) >= 200) break
      expect(tracker.getTotalInputTokens()).toBeGreaterThanOrEqual(100)
      expect(tracker.getTotalInputTokens()).toBeLessThan(150)
      expect(tracker.getTotalOutputTokens()).toBeGreaterThanOrEqual(50)
      expect(tracker.getTotalOutputTokens()).toBeLessThanOrEqual(100)
      expect(tracker.getTotalCost()).toBeGreaterThan(0)
    })
  })

  it('estimates a stream that broke, and one that was aborted', async () => {
    const abort = new AbortController()
    replies.push({ text: long, breaks: true }, { text: long })
    await withBudget({}, async (tracker) => {
      const broken = await streamText({ model: 'any', prompt: 'Hi', onError: () => {} } as never)
      await expect(readAll(broken.textStream)).rejects.toThrow('connection lost')
      const first = tracker.getTotalOutputTokens()
      expect(first).toBe(100)
      const { textStream } = await streamText({
        model: 'any',
        prompt: 'Hi',
        abortSignal: abort.signal,
      })
      for await (const _part of textStream) abort.abort()
      expect(tracker.getTotalOutputTokens()).toBeGreaterThan(first)
    })
  })

  it('counts an estimate when the provider reports no tokens', async () => {
    replies.push({ text: long, noUsage: true })
    await withBudget({}, async (tracker) => {
      await text()
      expect(tracker.getTotalOutputTokens()).toBe(100)
      expect(tracker.getTotalInputTokens()).toBeGreaterThan(0)
      await readAll((await streamText({ model: 'any', prompt: 'Hi' })).textStream)
      expect(tracker.getTotalOutputTokens()).toBe(200)
    })
  })

  it('counts a cached answer once', async () => {
    const model = wrapLanguageModel({
      model: scripted,
      middleware: cacheMiddleware({ enabled: true }),
    })
    expect(await tokensOf(async () => (await text({ model }), await text({ model })))).toBe(15)
    expect(await tokensOf(() => text({ model }))).toBe(0)
    const streams = wrapLanguageModel({
      model: scripted,
      middleware: cacheMiddleware({ enabled: true }),
    })
    const read = async () =>
      readAll((await streamText({ model: streams, prompt: 'Hi' })).textStream)
    expect(await tokensOf(async () => (await read(), await read()))).toBe(15)
  })
})

describe('nested budgets', () => {
  it('count a call in each of them', async () => {
    await withBudget({}, async (outer) => {
      await text()
      expect(await tokensOf(() => text())).toBe(15)
      expect(outer.getTotalTokens()).toBe(30)
    })
  })

  it('stop at the limit of each', async () => {
    await withBudget({ maxTokens: 15 }, async () => {
      await expect(tokensOf(async () => (await text(), await text()))).rejects.toThrow(
        BudgetExceededError
      )
    })
    await withBudget({}, async (outer) => {
      const inner = tokensOf(async () => (await text(), await text()), { maxTokens: 15 })
      await expect(inner).rejects.toThrow(BudgetExceededError)
      await text()
      expect(outer.getTotalTokens()).toBe(30)
    })
    expect(calls()).toBe(3)
  })

  it('record by hand in each of them, also what passes the inner limit', async () => {
    await withBudget({}, async (outer) => {
      const usage = { inputTokens: 100, outputTokens: 0 }
      const inner = withBudget({ maxTokens: 10 }, async (tracker) => tracker.recordUsage(usage))
      await expect(inner).rejects.toThrow(BudgetExceededError)
      expect(outer.getTotalTokens()).toBe(100)
    })
  })

  it('that run at the same time count for themselves and for the outer one', async () => {
    await withBudget({}, async (outer) => {
      const model = scripted
      const inner = [1, 2, 3].map(() => tokensOf(() => text({ model })))
      expect(await Promise.all(inner)).toEqual([15, 15, 15])
      expect(outer.getTotalTokens()).toBe(45)
    })
  })

  it('stay with withContext() inside', async () => {
    expect(await tokensOf(async () => await withContext({ model: 'other' }, () => text()))).toBe(15)
  })
})

describe('withContext({ budget })', () => {
  const stopped = { name: 'BudgetExceededError', limit: 15 }

  it('stops the calls inside it at the limit, as withBudget() does', async () => {
    const onAlert = vi.fn()
    const budget = { maxTokens: 15, alertThresholds: [1], onAlert }
    const run = async () => (await text(), await text())
    await expect(withContext({ budget }, run)).rejects.toMatchObject(stopped)
    expect(calls()).toBe(1)
    expect(onAlert).toHaveBeenCalledTimes(1)
    await text() // Not outside
  })

  it('counts in a budget around it, and has a new one each time', async () => {
    const once = () => withContext({ budget: { maxTokens: 15 } }, () => text())
    const run = async () => (await once(), await once())
    expect(await tokensOf(run)).toBe(30)
  })

  it('keeps one budget for withContext() without a budget inside', async () => {
    const run = async () => {
      await text()
      await withContext({ model: 'other' }, () => text())
    }
    await expect(withContext({ budget: { maxTokens: 15 } }, run)).rejects.toMatchObject(stopped)
  })

  it('counts a template that the function returns without await', async () => {
    const run = async () =>
      await withContext({ budget: { maxTokens: 10 } }, () => write('Hi') as PromiseLike<string>)
    expect(await tokensOf(run)).toBe(15)
  })

  it('gives the result of a function that is not async', () => {
    expect(withContext({ budget: {} }, () => 5)).toBe(5)
  })

  it('with a budget from configure() has no limit, and configure() warns once', async () => {
    vi.resetModules()
    const lib = await import('../src/index.js')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    lib.configure({ model: 'any' })
    expect(warn).not.toHaveBeenCalled()
    lib.configure({ budget: { maxTokens: 1 } })
    lib.configure({ budget: { maxTokens: 1 } })
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/configure\(\).*withBudget\(\)/)]])
    warn.mockRestore()
    const run = async () => {
      await lib.generateText({ model: scripted, prompt: 'Hi' })
      return lib.generateText({ model: scripted, prompt: 'Hi' })
    }
    expect((await lib.withContext({}, run)).text).toContain('Hi')
  })
})

describe('nothing counts twice', () => {
  const measured = (tracker: BudgetTracker) =>
    wrapLanguageModel({ model: scripted, middleware: budgetMiddleware({ tracker }) })

  it('with budgetMiddleware() for the same budget', async () => {
    const run = async (tracker: BudgetTracker) => {
      await text({ model: measured(tracker) })
      const { textStream } = await streamText({ model: measured(tracker), prompt: 'Hi' })
      await readAll(textStream)
    }
    expect(await tokensOf(run)).toBe(30)
    await tokensOf(run, { maxTokens: 30 }) // Never more at any moment
  })

  it('with budgetMiddleware() for the outer or the inner budget', async () => {
    await withBudget({}, async (outer) => {
      expect(await tokensOf(() => text({ model: measured(outer) }))).toBe(15)
      expect(await tokensOf((inner) => text({ model: measured(inner) }))).toBe(15)
      expect(outer.getTotalTokens()).toBe(30)
    })
  })

  it('and the inner budget has a call whose budgetMiddleware() threw', async () => {
    await withBudget({ maxTokens: 10 }, async (outer) => {
      const run = async () => {
        await expect(text({ model: measured(outer) })).rejects.toThrow(BudgetExceededError)
      }
      expect(await tokensOf(run)).toBe(15)
    })
  })

  it('and a tracker of its own counts for itself', async () => {
    const own = new BudgetTracker()
    expect(await tokensOf(() => text({ model: measured(own) }))).toBe(15)
    expect(own.getTotalTokens()).toBe(15)
  })
})

describe('a middleware that makes a call of its own', () => {
  /** Asks a model before the real one, as a guardrail does */
  const guarded = (help: () => Promise<unknown>, model = scripted) => ({
    generate: wrapLanguageModel({
      model,
      middleware: {
        specificationVersion: 'v3',
        wrapGenerate: async ({ doGenerate }) => (await help(), doGenerate()),
        wrapStream: async ({ doStream }) => (await help(), doStream()),
      },
    }),
    params: wrapLanguageModel({
      model,
      middleware: {
        specificationVersion: 'v3',
        transformParams: async ({ params }) => (await help(), params),
      },
    }),
  })
  const read = async (model: never) =>
    readAll((await streamText({ model, prompt: 'Hi' })).textStream)

  it.each(['generate', 'params'] as const)('counts both, in %s', async (kind) => {
    const model = guarded(() => text())[kind] as never
    await withBudget({}, async (outer) => {
      expect(await tokensOf(() => text({ model }))).toBe(30)
      expect(await tokensOf(() => read(model))).toBe(30)
      expect(outer.getTotalTokens()).toBe(60)
    })
  })

  it('counts both for budgetMiddleware() around it', async () => {
    const run = async (tracker: BudgetTracker) => {
      const model = wrapLanguageModel({
        model: guarded(() => text()).generate,
        middleware: budgetMiddleware({ tracker }),
      }) as never
      await text({ model })
      await read(model)
    }
    expect(await tokensOf(run)).toBe(60)
  })

  it('counts both when only the other call has budgetMiddleware()', async () => {
    const run = async (tracker: BudgetTracker) => {
      const helper = wrapLanguageModel({
        model: scripted,
        middleware: budgetMiddleware({ tracker }),
      })
      const model = guarded(() => sdkGenerateText({ model: helper, prompt: 'Hi' }))
        .generate as never
      await text({ model })
      await read(model)
    }
    expect(await tokensOf(run)).toBe(60)
  })

  it('counts both when it records the other call with recordUsage()', async () => {
    const run = async (tracker: BudgetTracker) => {
      const help = async () => tracker.recordUsage({ inputTokens: 90, outputTokens: 10 })
      await text({ model: guarded(help).generate })
      await read(guarded(help).generate as never)
    }
    expect(await tokensOf(run)).toBe(230)
  })
})

describe('recordUsage() inside withBudget()', () => {
  const usage = { inputTokens: 10, outputTokens: 5 }

  it('always counts, also with the numbers of a call that is counted already', async () => {
    const run = async (tracker: BudgetTracker) => {
      await text()
      tracker.recordUsage(usage)
      const onFinish = (event: { usage: typeof usage }) => tracker.recordUsage(event.usage)
      const { textStream } = await streamText({ model: 'any', prompt: 'Hi', onFinish } as never)
      await readAll(textStream)
    }
    expect(await tokensOf(run)).toBe(60)
  })

  it('throws when it passes the limit', async () => {
    const run = async (tracker: BudgetTracker) => {
      await text()
      tracker.recordUsage(usage)
    }
    await expect(tokensOf(run, { maxTokens: 20 })).rejects.toThrow(BudgetExceededError)
  })

  /** The warnings of a new copy of the package, which has not warned yet */
  async function warningsOf(
    run: (
      tracker: BudgetTracker,
      lib: Pick<typeof Lib, 'generateText' | 'budgetMiddleware'>
    ) => Promise<unknown>
  ) {
    vi.resetModules()
    const lib = await import('../src/index.js')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await lib.withBudget({}, (tracker) => run(tracker as never, lib))
      return warn.mock.calls.filter(([message]) => /recordUsage\(\)/.test(message))
    } finally {
      warn.mockRestore()
    }
  }
  const call = { model: scripted, prompt: 'Hi' }

  it('warns once when it gets a call, a step or the sum of the steps again', async () => {
    const one = await warningsOf(async (tracker, lib) => {
      await lib.generateText(call)
      tracker.recordUsage({ ...usage, model: 'openai/gpt-4o' })
      tracker.recordUsage(usage)
    })
    expect(one).toEqual([[expect.stringMatching(/withBudget\(\) counts .* by itself.*[Rr]emove/)]])
    for (const manual of [
      { inputTokens: 20, outputTokens: 5 },
      { inputTokens: 30, outputTokens: 10 },
    ]) {
      replies.splice(0, 9, { tool: true, input: 20 }, { text: 'Sun' })
      const warnings = await warningsOf(async (tracker, lib) => {
        await lib.generateText({ ...call, tools, maxSteps: 5 })
        tracker.recordUsage(manual)
      })
      expect(warnings).toHaveLength(1)
    }
  })

  it('does not warn for another call, or for budgetMiddleware()', async () => {
    const warnings = await warningsOf(async (tracker, lib) => {
      tracker.recordUsage(usage) // before
      await lib.generateText(call)
      tracker.recordUsage({ inputTokens: 11, outputTokens: 5 })
      tracker.recordUsage({ ...usage, model: 'claude-opus-4-5' }) // another price
      await lib.generateText({
        ...call,
        model: wrapLanguageModel({
          model: scripted,
          middleware: lib.budgetMiddleware({ tracker }),
        }),
      })
    })
    expect(warnings).toEqual([])
  })
})

function createBatchOf(...prompts: string[]) {
  const batch = createBatch({ provider: 'openai', model: 'gpt-4o' })
  for (const prompt of prompts) batch.add(prompt)
  return batch
}
const usage = { promptTokens: 10, completionTokens: 5, totalTokens: 15 }
const answers = (items: Array<{ id: string }>): BatchResult[] =>
  items.map(({ id }, i) => ({
    id,
    status: i === 1 ? 'failed' : 'completed',
    result: 'Hi',
    ...(i === 1 && { cutOff: 'length' }),
    usage,
  }))

describe('batches', () => {
  /** A provider that answers with its usage, as those with their own `fetch` do */
  const provider = {
    ...memoryAdapter,
    submit: vi.fn(async (items: Array<{ id: string }>) => ({
      job: { id: 'b' } as never,
      completion: Promise.resolve(answers(items)),
    })),
    waitForCompletion: async () => answers([{ id: 'item_1' }, { id: 'item_2' }]),
  }

  it('count what the provider returned, once', async () => {
    registerBatchAdapter('openai', provider)
    await withBudget({}, async (tracker) => {
      const batch = createBatchOf('One', 'Two')
      const { completion } = await batch.submit()
      await completion
      await batch.wait()
      expect(tracker.getTotalTokens()).toBe(30)
      expect(Object.keys(tracker.getCostByModel())).toEqual(['gpt-4o'])
    })
  })

  it('without a model have the price of the default of the provider', async () => {
    registerBatchAdapter('anthropic', provider)
    await withBudget({}, async (tracker) => {
      const batch = createBatch({ provider: 'anthropic' })
      batch.add('One')
      await (
        await batch.submit()
      ).completion
      expect(Object.keys(tracker.getCostByModel())).toEqual(['claude-sonnet-4-20250514'])
    })
  })

  it('stop at maxCost, with the price of their model', async () => {
    registerBatchAdapter('openai', provider)
    const run = async () => (await createBatchOf('One', 'Two').submit()).completion
    // 20 tokens in at $2.50 and 10 out at $10 for a million
    const cost = 0.00015
    await withBudget({ maxCost: cost * 1.5 }, async (tracker) => {
      await run()
      expect(tracker.getTotalCost()).toBeCloseTo(cost, 10)
      await run()
      await expect(run()).rejects.toMatchObject({ name: 'BudgetExceededError', type: 'cost' })
    })
  })

  it('in memory count the calls that they make, and give their usage', async () => {
    const run = async () => (await createBatchOf('One', 'Two').submit()).completion
    expect(await tokensOf(run)).toBe(30)
    for (const result of await run()) expect(result.usage).toEqual(usage)
    replies.push({ text: 'Once upon', finish: 'length' })
    const [cutOff] = await run()
    expect(cutOff).toMatchObject({ status: 'failed', result: 'Once upon', usage })
    expect(await tokensOf(run)).toBe(30)
  })

  it.each(['immediate', 'flex', 'deferred'] as const)('map() in the mode %s', async (batchMode) => {
    configure({ provider: 'openai', batchMode, model: 'gpt-4o' })
    const submitFlex = vi.fn(async (items: Array<{ id: string }>) =>
      items.map(({ id }) => ({ id, status: 'completed' as const, result: { text: 'x' }, usage }))
    )
    registerFlexAdapter('openai', { submitFlex })
    registerBatchAdapter('openai', {
      ...provider,
      submit: async (items) => ({
        job: { id: 'b' } as never,
        completion: submitFlex(items),
      }),
    })
    const run = async () => await list`two`.map((each) => write`about ${each}`)
    expect(await tokensOf(run)).toBe(45)
    expect(submitFlex).toHaveBeenCalledTimes(batchMode === 'immediate' ? 0 : 1)
    await expect(withBudget({ maxTokens: 15 }, run)).rejects.toThrow(BudgetExceededError)
    // The list alone costs more
    await expect(withBudget({ maxCost: 0.00001 }, run)).rejects.toMatchObject({ type: 'cost' })
    const cost = await withBudget({}, async (tracker) => (await run(), tracker.getTotalCost()))
    expect(cost).toBeCloseTo(0.000225, 10)
  })
})

describe.each(['immediate', 'deferred'] as const)(
  'a stream in a callback of map(), %s',
  (batchMode) => {
    beforeEach(() => {
      configure({ provider: 'openai', batchMode, model: 'gpt-4o' })
      // An estimate would be much lower
      replies.push({ text: 'Once', input: 100, output: 500 })
    })
    const open = (each: unknown) => {
      // Its own model, because two imports at once would give one of them the real module
      const story = write(`about ${each}`, { model: scripted })
      story
        .stream()
        .textStream[Symbol.asyncIterator]()
        .next()
        .catch(() => {})
      return { story }
    }
    const stop = async (each: unknown) => {
      const story = write`about ${each}`
      for await (const _chunk of story.stream().textStream) break
      return each
    }

    it('counts its real usage once, when the callback leaves it open', async () => {
      const run = async () => {
        const stories = await createBatchMap(['one', 'two'], open)
        expect(stories).toEqual([{ story: 'Once' }, { story: 'Once' }])
      }
      expect(await tokensOf(run)).toBe(1200)
      expect(calls()).toBe(2)
    })

    it('counts next to the rest of the batch', async () => {
      const run = () =>
        createBatchMap(['one'], (each) => ({ ...open(each), other: write`more about ${each}` }))
      expect(await tokensOf(async () => run())).toBe(1200)
      expect(calls()).toBe(2)
    })

    it('counts in the budget of the map, not in one that comes later', async () => {
      const outer = await withBudget({}, async (tracker) => {
        await createBatchMap(['one'], open)
        expect(await tokensOf(() => text())).toBe(600)
        return tracker
      })
      expect(outer.getTotalTokens()).toBe(1200)
    })

    it('counts an estimate when the callback stops it, and nothing breaks if onAlert throws', async () => {
      // The model is still at work when the callback stops
      const slow = async () => {
        const parts = [
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'Once upon' },
          { type: 'text-delta', id: '1', delta: ' a time' },
        ]
        const pull = async (controller: ReadableStreamDefaultController) => {
          const part = parts.shift()
          if (part?.delta === ' a time') await new Promise((resolve) => setTimeout(resolve, 5))
          if (part) controller.enqueue(part)
          else await new Promise(() => {})
        }
        return { stream: new ReadableStream({ pull }) }
      }
      doStream.mockImplementationOnce(slow as never).mockImplementationOnce(slow as never)
      const onUnhandled = vi.fn()
      process.on('unhandledRejection', onUnhandled)
      try {
        const run = async () =>
          createBatchMap(['one'], stop)
            .resolve()
            .catch(() => {})
        const total = await tokensOf(run)
        expect(total).toBeGreaterThan(0)
        expect(total).toBeLessThan(600)
        const onAlert = () => {
          throw new Error('Alert')
        }
        await tokensOf(run, { maxTokens: 1, onAlert }).catch(() => {})
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(onUnhandled).not.toHaveBeenCalled()
      } finally {
        process.off('unhandledRejection', onUnhandled)
      }
    })

    it('does not start when nothing is left', async () => {
      const run = async (tracker: BudgetTracker) => {
        tracker.addCall({ inputTokens: 5, outputTokens: 5 })
        await createBatchMap(['one'], open)
      }
      await expect(withBudget({ maxTokens: 5 }, run)).rejects.toThrow()
      expect(calls()).toBe(0)
    })
  }
)

describe.each(['immediate', 'flex', 'deferred'] as const)(
  'a budget that runs out in map(), %s',
  (batchMode) => {
    beforeEach(() => {
      configure({ provider: 'openai', batchMode, model: 'gpt-4o' })
      const usage = { promptTokens: 10, completionTokens: 5, totalTokens: 15 }
      registerFlexAdapter('openai', {
        submitFlex: async (items: Array<{ id: string; schema?: unknown }>) =>
          items.map(({ id, schema }) => ({
            id,
            status: 'completed' as const,
            result: schema ? { answer: 'true' } : 'Hi',
            usage,
          })),
      })
      replies.push({ text: '{"text":"Hi","answer":"true"}' })
    })
    const failureOf = (maxTokens: number, run: () => Promise<unknown>) =>
      withBudget({ maxTokens }, run).then(
        () => undefined,
        (error) => error as BudgetExceededError & { results: unknown[] }
      )
    const spent = { type: 'tokens', limit: 15, current: 15, retryable: false }

    it('keeps the class when it runs out between the items', async () => {
      if (batchMode === 'flex') return // One request for all
      const map = createBatchMap(['one', 'two'], (n) => write`about ${n}`)
      const error = await failureOf(15, () => map.resolve())
      expect(error).toBeInstanceOf(BudgetExceededError)
      expect(error).toMatchObject(spent)
      expect(error!.results[0]).toEqual(expect.stringContaining('Hi'))
    })

    it('keeps what a cut-off object in a map in it cost', async () => {
      replies.length = 0
      replies.push({ text: '{"text":"H', finish: 'length', charged: 0.5 })
      const inner = () => {
        const list = createBatchMap(['x'], (x) => ai`more about ${x}` as never)
        return Object.assign(list, { _options: { immediate: true } })
      }
      const error = await createBatchMap(['one'], () => ({ more: inner() }))
        .resolve()
        .catch((each) => each)
      expect(error).toBeInstanceOf(OutputLimitError)
      expect(error.usage).toMatchObject({ inputTokens: 10, outputTokens: 5 })
      expect(reportedCost(error.providerMetadata)).toBe(0.5)
    })

    it('keeps the class of the error of a map in it', async () => {
      const inner = () => createBatchMap(['x'], (x) => write`more about ${x}`)
      const outer = createBatchMap(['one'], (n) => ({ text: write`about ${n}`, more: inner() }))
      const error = await failureOf(15, () => outer.resolve())
      expect(error).toBeInstanceOf(BudgetExceededError)
      expect(error).toMatchObject({ ...spent, results: [{ text: expect.any(String) }] })
      expect(error!.cause).toBeInstanceOf(BudgetExceededError)
    })

    it('keeps the class of what the callback asked itself', async () => {
      const error = await withBudget({ maxTokens: 15 }, async (tracker) => {
        tracker.addCall({ inputTokens: 10, outputTokens: 5 })
        // The callback runs at once
        const map = createBatchMap(['one'], async (n) => {
          const text = write`about ${n}`
          await text.catch(() => {})
          return { n, text }
        })
        return map.resolve().catch((each) => each)
      })
      expect(error).toBeInstanceOf(BudgetExceededError)
      expect(error).toMatchObject({ ...spent, results: [{ n: 'one' }] })
    })

    it('has the results when it stops an answer that another prompt needs', async () => {
      const map = createBatchMap(['one', 'two'], (n) => {
        const text = write`about ${n}`
        return { text, isGood: is`${text} is good` }
      })
      const limit = batchMode === 'immediate' ? 30 : 15
      const error = await failureOf(limit, () => map.resolve())
      expect(error).toBeInstanceOf(BudgetExceededError)
      const [first, second] = error!.results as Array<Record<string, unknown> | undefined>
      expect(first).toMatchObject({ text: expect.stringContaining('Hi') })
      expect(second?.['text']).toBeUndefined()

      // With a new budget, only the rest is asked for
      const before = calls()
      const results = await withBudget({}, () => map.resolve())
      expect(results).toEqual([
        { text: expect.stringContaining('Hi'), isGood: true },
        { text: expect.stringContaining('Hi'), isGood: true },
      ])
      expect(calls() - before).toBe({ immediate: 2, flex: 1, deferred: 3 }[batchMode])
    })

    it('has the results when nothing is left for the batch', async () => {
      const map = createBatchMap(['one'], (n) => {
        const text = write`about ${n}`
        return { text, isGood: is`${text} is good` }
      })
      const error = await failureOf(15, () => map.resolve())
      expect(error).toBeInstanceOf(BudgetExceededError)
      if (batchMode === 'immediate') return
      expect(error!.results).toEqual([{ text: expect.stringContaining('Hi'), isGood: undefined }])
    })
  }
)

describe('AgenticLoop', () => {
  const loop = () =>
    new AgenticLoop({
      tools: [
        {
          name: 'weather',
          description: 'Weather',
          parameters: z.object({}),
          execute: async () => 'Sun',
        },
      ],
      maxSteps: 5,
      trackUsage: true,
    } as never)
  const asks = {
    finishReason: 'tool_call' as const,
    toolCalls: [{ name: 'weather', arguments: {} }],
  }
  const external = () =>
    vi
      .fn()
      .mockResolvedValueOnce({ ...asks, usage })
      .mockResolvedValue({ text: 'Sun', finishReason: 'stop', usage })
  const drain = async (stream: AsyncGenerator<unknown>) => readAll(stream)

  it.each(['run', 'stream'] as const)('%s() counts each step', async (method) => {
    const start = (generate: ReturnType<typeof external>) => {
      const options = { model: { generate, modelId: 'gpt-4o' }, prompt: 'Hi' }
      return method === 'run' ? loop().run(options) : drain(loop().stream(options))
    }
    await withBudget({}, async (tracker) => {
      await start(external())
      expect(tracker.getTotalTokens()).toBe(30)
      expect(Object.keys(tracker.getCostByModel())).toEqual(['gpt-4o'])
    })
    const generate = external()
    await expect(
      withBudget({ maxTokens: 15 }, () => start(generate) as Promise<unknown>)
    ).rejects.toThrow(BudgetExceededError)
    expect(generate).toHaveBeenCalledTimes(1)
  })

  /** One step whose `generate` does this and returns this usage, in all */
  const step = (inside: (tracker: BudgetTracker) => Promise<unknown>, total: number, output = 5) =>
    tokensOf((tracker) => {
      const generate = async () => {
        await inside(tracker)
        const all = { promptTokens: total - output, completionTokens: output, totalTokens: total }
        return { text: 'Sun', finishReason: 'stop' as const, usage: all }
      }
      return loop().run({ model: { generate }, prompt: 'Hi' })
    })

  it('counts what the calls inside its model have not counted yet', async () => {
    expect(await step(() => text(), 15)).toBe(15)
    expect(await step(() => text(), 100)).toBe(100)
    expect(await step(async () => (await text(), await text()), 100, 10)).toBe(100)
    expect(await step(async () => {}, 100)).toBe(100)
    const other = { inputTokens: 40, outputTokens: 5 }
    expect(await step(async (tracker) => tracker.recordUsage(other), 45)).toBe(45)
    expect(await step(async (tracker) => tracker.recordUsage(other), 100)).toBe(100)
  })

  it('counts once when its model has budgetMiddleware()', async () => {
    const run = (call: typeof generateText) => (tracker: BudgetTracker) =>
      call({
        model: wrapLanguageModel({ model: scripted, middleware: budgetMiddleware({ tracker }) }),
        prompt: 'Hi',
      })
    expect(await step(run(generateText), 15)).toBe(15)
    expect(await step(run(sdkGenerateText as never), 15)).toBe(15)
  })

  it('counts nothing for a cached answer of its model', async () => {
    const model = wrapLanguageModel({
      model: scripted,
      middleware: cacheMiddleware({ enabled: true }),
    })
    expect(await step(() => text({ model }), 15)).toBe(15)
    expect(await step(() => text({ model }), 15)).toBe(0)
    const streamed = wrapLanguageModel({
      model: scripted,
      middleware: cacheMiddleware({ enabled: true }),
    })
    const read = async () =>
      readAll((await streamText({ model: streamed, prompt: 'Hi' })).textStream)
    expect(await step(read, 15)).toBe(15)
    expect(await step(read, 15)).toBe(0)
  })
})

describe('in a runtime without AsyncLocalStorage', () => {
  afterEach(() => {
    vi.doUnmock('../src/async-local.js')
    vi.resetModules()
  })

  it('withBudget() warns once, and recordUsage() and budgetMiddleware() count as before', async () => {
    vi.resetModules()
    vi.doMock('../src/async-local.js', () => ({ asyncLocal: () => ({ storage: null }) }))
    const lib = await import('../src/index.js')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await lib.withBudget({}, async (outer) => {
      await lib.withBudget({}, async (inner) => {
        const middleware = lib.budgetMiddleware({ tracker: inner })
        const model = wrapLanguageModel({ model: scripted, middleware })
        await lib.generateText({ model, prompt: 'Hi' })
        inner.recordUsage({ inputTokens: 1, outputTokens: 1 })
        expect(inner.getTotalTokens()).toBe(17)
      })
      expect(outer.getTotalTokens()).toBe(17)
    })
    expect(warn.mock.calls.filter(([message]) => /AsyncLocalStorage/.test(message))).toHaveLength(1)
    warn.mockRestore()
  })
})
