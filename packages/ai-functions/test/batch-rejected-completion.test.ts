/** A batch that fails after it was sent, and listeners that throw, must not end the process */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createBatchMap } from '../src/batch-map.js'
import {
  createBatch,
  registerBatchAdapter,
  type BatchResult,
  type BatchSubmitResult,
} from '../src/batch-queue.js'
import { memoryAdapter } from '../src/batch/memory.js'
import { AIPromise } from '../src/ai-promise.js'
import { configure, resetContext, write } from '../src/index.js'
import { configureLogger, resetLogger } from '../src/logger.js'

const lost = new Error('connection lost')
const onUnhandled = vi.fn()
const log = vi.fn()
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

function answerWith(completion: () => Promise<BatchResult[]>) {
  const submit = async (): Promise<BatchSubmitResult> => ({
    job: { id: 'b' } as never,
    completion: completion(),
  })
  registerBatchAdapter('openai', { ...memoryAdapter, submit })
}
const fails = async (): Promise<BatchResult[]> => {
  await Promise.resolve()
  throw lost
}

beforeEach(() => {
  onUnhandled.mockClear()
  log.mockClear()
  process.on('unhandledRejection', onUnhandled)
  configureLogger({ error: log })
  answerWith(fails)
})
afterEach(async () => {
  await settled()
  process.off('unhandledRejection', onUnhandled)
  resetLogger()
  resetContext()
  registerBatchAdapter('openai', memoryAdapter)
  expect(onUnhandled).not.toHaveBeenCalled()
})

it('createBatch() gives the error to the caller and to the listeners', async () => {
  const batch = createBatch({ provider: 'openai' })
  const onError = vi.fn()
  const onComplete = vi.fn()
  batch.on('error', onError)
  batch.on('complete', onComplete)
  batch.add('Hi')
  const { completion } = await batch.submit()
  await expect(completion).rejects.toBe(lost)
  await settled()
  expect(onError.mock.calls).toEqual([[lost]])
  expect(onComplete).not.toHaveBeenCalled()
})

it('an ignored completion is an unhandled rejection, as usual for promises', async () => {
  const batch = createBatch({ provider: 'openai' })
  batch.add('Hi')
  await batch.submit()
  await settled()
  expect(onUnhandled.mock.calls.map(([error]) => error)).toEqual([lost])
  onUnhandled.mockClear() // afterEach() expects none
})

it('does not start a promise of this package that a listener returns', async () => {
  answerWith(async () => [{ id: 'item_1', status: 'completed', result: 'a' }])
  const ask = vi.spyOn(AIPromise.prototype, 'then')
  const batch = createBatch({ provider: 'openai' })
  const story = write`about a batch`
  const { result } = write`another`.stream()
  const start = vi.spyOn(result, 'then')
  const startCatch = vi.spyOn(result, 'catch')
  batch.on('complete', (() => story) as never)
  batch.on('complete', (() => result) as never)
  batch.add('Hi')
  await (
    await batch.submit()
  ).completion
  await settled()
  expect(ask).not.toHaveBeenCalled()
  expect(start).not.toHaveBeenCalled()
  expect(startCatch).not.toHaveBeenCalled()
  ask.mockRestore()
})

it('the items of a batch that failed after it was sent are failed, until wait() has their results', async () => {
  const batch = createBatch({ provider: 'openai', autoSubmit: true, maxItems: 1 })
  const seen = vi.fn(() => batch.getItems().map(({ status }) => status))
  batch.on('error', seen as never)
  batch.add('Hi')
  await batch.awaitAutoSubmit()
  await settled()
  expect(seen.mock.results[0]!.value).toEqual(['failed'])
  expect(batch.getItems()[0]).toMatchObject({ status: 'failed', error: 'connection lost' })
  registerBatchAdapter('openai', {
    ...memoryAdapter,
    waitForCompletion: async () => [{ id: 'item_1', status: 'completed', result: 'a' }],
  })
  await batch.wait()
  expect(batch.getItems()[0]).toMatchObject({ status: 'completed', result: 'a' })
  expect(batch.getItems()[0]).not.toHaveProperty('error')
})

it('.map() in the mode deferred gives the error to the caller', async () => {
  configure({ provider: 'openai', batchMode: 'deferred', model: 'gpt-4o' })
  const map = createBatchMap(['one'], (n) => write`about ${n}`)
  await expect(map.resolve()).rejects.toBe(lost)
})

it('a batch that was sent by itself logs the error, because nobody has its completion', async () => {
  const batch = createBatch({ provider: 'openai', autoSubmit: true, maxItems: 1 })
  batch.add('Hi')
  await batch.awaitAutoSubmit()
  await settled()
  expect(log.mock.calls).toEqual([[expect.stringContaining('failed'), lost]])
})

it.each([
  [
    'throws',
    () => {
      throw new Error('listener')
    },
  ],
  ['rejects', async () => Promise.reject(new Error('listener'))],
])('logs the error of a listener that %s, and goes on with the next one', async (_, listener) => {
  const results: BatchResult[] = [
    { id: 'item_1', status: 'completed', result: 'a' },
    { id: 'item_2', status: 'failed', error: 'b' },
  ]
  answerWith(async () => results)
  const batch = createBatch({ provider: 'openai' })
  const next = vi.fn()
  for (const event of ['partial-failure', 'error', 'complete']) {
    batch.on(event, listener)
    batch.on(event, next)
  }
  batch.add('One')
  batch.add('Two')
  const { completion } = await batch.submit()
  expect(await completion).toMatchObject(results)
  await settled()
  expect(next).toHaveBeenCalledTimes(3)
  expect(log).toHaveBeenCalledTimes(3)
  expect(log.mock.calls[0]).toEqual([
    expect.stringContaining('partial-failure'),
    expect.objectContaining({ message: 'listener' }),
  ])
})
