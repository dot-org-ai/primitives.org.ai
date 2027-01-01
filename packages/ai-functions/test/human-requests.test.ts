/** ask, approve and review ask nobody, so no model may give an answer in the name of a person. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ai,
  approve,
  ask,
  configure,
  define,
  defineFunction,
  functions,
  list,
  resetContext,
  review,
} from '../src/index.js'
import { isPendingHumanResult } from '../src/types.js'
import { clearBatches, configureMemoryAdapter } from '../src/batch/memory.js'
import { generateObject, streamObject, streamText } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({
  generateObject: vi.fn(),
  generateText: vi.fn(),
  streamObject: vi.fn(),
  streamText: vi.fn(),
}))

/** What a model could make up */
const invented = {
  text: 'May we deploy?',
  artifacts: { smsText: 'Deploy? Y/N', approvedBy: 'the boss' },
  pending: false,
  requestId: 'req-of-the-model',
  approved: true,
  response: { approved: true, notes: 'Fine' },
  respondedBy: 'the boss',
  respondedAt: new Date(),
}
const request = {
  pending: true,
  requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
  text: 'May we deploy?',
}
const withArtifacts = { ...request, artifacts: { smsText: 'Deploy? Y/N' } }

async function* chunks<T>(...values: T[]) {
  yield* values
}
const read = async <T>(stream: AsyncIterable<T>) => {
  const values: T[] = []
  for await (const value of stream) values.push(value)
  return values
}

beforeEach(() => {
  resetContext()
  clearBatches()
  vi.mocked(generateObject)
    .mockReset()
    .mockResolvedValue({ object: invented } as never)
  vi.mocked(streamObject)
    .mockReset()
    .mockImplementation(
      async () => ({ partialObjectStream: chunks({}, { pending: false }, invented) } as never)
    )
  vi.mocked(streamText)
    .mockReset()
    .mockImplementation(async () => ({ textStream: chunks('May we ', 'deploy?') } as never))
})

describe.each([
  ['ask', ask],
  ['approve', approve],
  ['review', review],
])('%s', (_name, call) => {
  it('returns only a request, from a template or a text with options', async () => {
    expect(await call`Deploy ${'v2'}?`).toEqual(withArtifacts)
    expect(await call('Deploy?', { channel: 'sms' })).toEqual(withArtifacts)
    const options = { baseSchema: { response: 'The answer' }, model: 'haiku' } as object
    expect(await call('Deploy?', options)).toEqual(withArtifacts)
    const schemas = vi.mocked(generateObject).mock.calls.map(([{ schema }]) => schema)
    expect(schemas).toEqual([
      { text: expect.any(String) },
      { text: expect.any(String), artifacts: { smsText: expect.any(String) } },
      { text: expect.any(String) },
    ])
  })

  it('has no answer in any field of the promise, and never asks the model for one', async () => {
    const promise = call`Deploy?`
    const { pending, requestId, response, respondedBy, respondedAt, artifacts } = promise
    const approved = (response as unknown as { approved: Promise<boolean> }).approved
    expect(await Promise.all([pending, response, respondedBy, respondedAt, approved])).toEqual([
      true,
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    expect(await requestId).toEqual((await promise).requestId)
    expect(await requestId).toEqual(request.requestId)
    expect(await artifacts).toEqual(withArtifacts.artifacts)
    const { schema } = vi.mocked(generateObject).mock.calls[0]![0]
    expect(Object.keys(schema as object)).toEqual(['text', 'artifacts'])
  })

  it('gives every request its own ID', async () => {
    const ids = await Promise.all([call`A`, call`A`].map((promise) => promise.requestId))
    expect(new Set(ids).size).toBe(2)
  })

  it('streams only a request, with one ID', async () => {
    const stream = call`Deploy?`.stream()
    const parts = await read(stream)
    const last = await stream.result
    expect(last).toEqual(withArtifacts)
    const { requestId } = last
    expect(parts).toEqual([{ pending: true, requestId }, { pending: true, requestId }, last])
  })

  it('streams the text of the request, and still gives a request', async () => {
    const stream = call`Deploy?`.stream()
    expect(await read(stream.textStream)).toEqual(['May we ', 'deploy?'])
    expect(await stream.result).toEqual(request)
    expect(await call`Deploy?`.stream()).toEqual(withArtifacts)
  })

  it.each(['immediate', 'flex', 'deferred'] as const)('maps to requests, %s', async (batchMode) => {
    const handler = async () => invented
    configure({ provider: 'openai', model: 'm', batchMode })
    configureMemoryAdapter({ handler })
    vi.mocked(generateObject).mockImplementation(
      async ({ schema }) =>
        ({ object: 'items' in (schema as object) ? { items: ['v1', 'v2'] } : invented } as never)
    )
    const one = await list`versions`.map((version) => call`Deploy ${version}?`)
    expect(one).toEqual([withArtifacts, withArtifacts])
    expect(new Set(one.map(({ requestId }) => requestId)).size).toBe(2)

    const two = await list`versions`.map((version) => ({
      request: call`Deploy ${version}?`,
      other: ai`About ${version}`,
    }))
    expect(two[0]).toEqual({ request: withArtifacts, other: invented })
  })
})

it('takes a text that a batch returns instead of JSON as the text of the request', async () => {
  configure({ provider: 'openai', model: 'm', batchMode: 'deferred' })
  configureMemoryAdapter({ handler: async () => 'May we deploy?' })
  vi.mocked(generateObject).mockResolvedValue({ object: { items: ['v1'] } } as never)
  expect(await list`versions`.map((version) => approve`Deploy ${version}?`)).toEqual([request])
})

describe('a function of the type human', () => {
  const isOnlyPending = (result: unknown) => {
    expect(isPendingHumanResult(result)).toBe(true)
    for (const field of ['approved', 'response', 'respondedBy', 'respondedAt']) {
      expect(result).not.toHaveProperty(field)
    }
  }

  it('is pending when it is defined', async () => {
    const approveRefund = defineFunction({
      type: 'human',
      name: 'approveRefund',
      args: { amount: 'The amount (number)' },
      returnType: { approved: 'Whether it is approved (boolean)' },
      channel: 'web',
      instructions: 'Approve the refund',
    })
    isOnlyPending(await approveRefund.call({ amount: 5 }))
  })

  it('is pending when it is defined by its name', async () => {
    functions.clear()
    vi.mocked(generateObject).mockResolvedValueOnce({
      object: { type: 'human', returnType: { approved: 'Approved? (boolean)' }, channel: 'slack' },
    } as never)
    const approveRefund = await define('approveRefund', { amount: 5 })
    expect(approveRefund.definition.type).toBe('human')
    isOnlyPending(await approveRefund.call({ amount: 5 }))
  })
})
