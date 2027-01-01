import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { generateObject, generateText } from 'ai-functions'
import { Agentic, Code, Generative, Human, registry, type FunctionRef } from 'digital-tools'
import { Service, type InvocationEvent, type InvocationHandle } from '../../src/v3/index.js'

vi.mock('ai-functions', async (original) => ({
  ...(await original<object>()),
  generateObject: vi.fn(),
  generateText: vi.fn(),
}))

const objectCall = vi.mocked(generateObject)
const textCall = vi.mocked(generateText)

function invoke(...cascade: FunctionRef[]) {
  return Service.define({
    $id: 'svc:cancel',
    name: 'Cancel',
    promise: 'Stop when asked',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.string(), output: z.string() },
    binding: { cascade, toolPermissions: [], clarificationPolicy: { enabled: false } },
  }).invoke('42')
}

/** Collects the events until the stream ends */
async function record(handle: InvocationHandle<string>): Promise<InvocationEvent<string>[]> {
  const events: InvocationEvent<string>[] = []
  for await (const event of handle.events) events.push(event)
  return events
}

/** A promise with its functions */
function gate<T = void>() {
  let open!: (value: T) => void
  const opened = new Promise<T>((resolve) => (open = resolve))
  return { open, opened }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10))
const draft = Generative({ name: 'draft' })

/** Stands for a model call that runs until its signal aborts */
const untilAborted = (started: () => void) => (options: { abortSignal?: AbortSignal }) =>
  new Promise<never>((_, reject) => {
    options.abortSignal?.addEventListener('abort', () => reject(options.abortSignal!.reason))
    started()
  })

beforeEach(() => {
  objectCall.mockReset()
  textCall.mockReset()
})

describe('handle.cancel()', () => {
  it('does not start the next step', async () => {
    const running = gate()
    const finish = gate()
    const next = vi.fn()
    const handle = invoke(
      Code({
        name: 'first',
        handler: async () => {
          running.open()
          await finish.opened
        },
      }),
      Code({ name: 'second', handler: next }),
      draft
    )
    const events = record(handle)
    await running.opened
    await handle.cancel('changed my mind')
    await expect(handle.result).rejects.toThrow('changed my mind')
    finish.open()
    await settle()

    expect(next).not.toHaveBeenCalled()
    expect(objectCall).not.toHaveBeenCalled()
    expect(handle.state).toBe('CANCELLED')
    expect((await events).slice(-2)).toMatchObject([
      { kind: 'state-changed', state: 'CANCELLED' },
      { kind: 'failed', detail: 'changed my mind' },
    ])
  })

  it('emits nothing after the cancellation', async () => {
    const running = gate()
    const finish = gate()
    const handle = invoke(
      Code({
        name: 'first',
        handler: async () => {
          running.open()
          await finish.opened
        },
      })
    )
    handle.result.catch(() => {})
    await running.opened
    await handle.cancel()
    const late: unknown[] = []
    void (async () => {
      for await (const event of handle.events) late.push(event)
    })()
    finish.open()
    await settle()
    expect(late).toEqual([])
    expect(handle.state).toBe('CANCELLED')
  })

  it.each(['generative', 'agentic'])('aborts a running %s model call', async (kind) => {
    const running = gate()
    const call = kind === 'generative' ? objectCall : textCall
    call.mockImplementation(untilAborted(running.open) as never)
    const next = vi.fn()
    const handle = invoke(
      kind === 'generative' ? draft : Agentic({ name: 'act', mode: 'autonomous' }),
      Code({ name: 'second', handler: next })
    )
    handle.result.catch(() => {})
    await running.opened
    await handle.cancel()
    expect(call.mock.calls[0]![0].abortSignal?.aborted).toBe(true)
    await settle()
    expect(next).not.toHaveBeenCalled()
    expect(handle.state).toBe('CANCELLED')
  })

  it('does not start another tool of a running agentic step', async () => {
    const running = gate()
    const useTool = gate()
    const handler = vi.fn()
    registry.register({
      id: 'cancel.tool',
      name: 'Cancel tool',
      description: 'Counts its calls',
      category: 'data',
      parameters: [],
      handler,
    } as never)
    let toolCall: Promise<unknown> | undefined
    textCall.mockImplementation((async (options: {
      tools: Record<string, { execute: (args: unknown) => Promise<unknown> }>
    }) => {
      running.open()
      await useTool.opened
      toolCall = options.tools['cancel_tool']!.execute({})
      await toolCall
    }) as never)
    const handle = invoke(
      Agentic({ name: 'act', mode: 'autonomous', toolPermissions: ['cancel.tool'] })
    )
    handle.result.catch(() => {})
    await running.opened
    await handle.cancel()
    useTool.open()
    await settle()
    await expect(toolCall).rejects.toThrow()
    expect(handler).not.toHaveBeenCalled()
    registry.unregister('cancel.tool')
  })

  it('ends the wait of a human step', async () => {
    vi.useFakeTimers()
    try {
      const next = vi.fn()
      const handle = invoke(
        Human({
          name: 'approve',
          rationale: 'approval',
          expirationPolicy: { reviewAfter: 'P1Y' } as never,
        }),
        Code({ name: 'second', handler: next })
      )
      handle.result.catch(() => {})
      const events = handle.events[Symbol.asyncIterator]()
      let event = await events.next()
      while (!event.done && event.value.kind !== 'clarification-needed') event = await events.next()
      const requestId = event.value?.kind === 'clarification-needed' ? event.value.request.id : ''
      expect(requestId).not.toBe('')
      await handle.cancel()
      expect(vi.getTimerCount()).toBe(0)
      await handle.clarify({ requestId, choice: 'yes' })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(next).not.toHaveBeenCalled()
      expect(handle.state).toBe('CANCELLED')
    } finally {
      vi.useRealTimers()
    }
  })

  it('works before the first step starts', async () => {
    const first = vi.fn()
    const handle = invoke(Code({ name: 'first', handler: first }))
    const cancelled = handle.cancel()
    await expect(handle.result).rejects.toThrow('caller cancelled')
    await cancelled
    await settle()
    expect(first).not.toHaveBeenCalled()
    expect(handle.state).toBe('CANCELLED')
  })

  it('causes no unhandled rejection when nobody reads the result', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      const handle = invoke(Code({ name: 'first', handler: () => settle() }))
      await handle.cancel()
      await settle()
      expect(unhandled).not.toHaveBeenCalled()
      await expect(handle.result).rejects.toThrow('caller cancelled')
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('ends an event stream that starts later', async () => {
    const handle = invoke(Code({ name: 'first', handler: () => settle() }))
    await handle.cancel()
    expect(await record(handle)).toEqual([])
  })

  it('ends an event stream that starts after a failure', async () => {
    const handle = invoke(
      Code({
        name: 'first',
        handler: () => {
          throw new Error('broken')
        },
      })
    )
    await expect(handle.result).rejects.toThrow('broken')
    expect(await record(handle)).toEqual([])
  })

  it('changes nothing after delivery', async () => {
    const handle = invoke(Code({ name: 'first', handler: () => 'done' }))
    expect(await handle.result).toBe('done')
    await handle.cancel()
    expect(handle.state).toBe('DELIVERED')
  })
})
