import { describe, expect, it, vi } from 'vitest'
import { ValidationError } from '../src/errors.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import { NSClient } from '../src/ns-client.js'
import {
  appendWAL,
  createSnapshot,
  exportJSONL,
  importJSONL,
  replayWAL,
  restoreSnapshot,
  type SnapshotBucket,
} from '../src/r2-persistence.js'
import type { DigitalObjectsProvider } from '../src/types.js'

function bucket() {
  const stored = new Map<string, string>()
  const r2 = {
    put: async (key: string, value: string) => void stored.set(key, value),
    get: async (key: string) => {
      const value = stored.get(key)
      return value === undefined
        ? null
        : { json: async () => JSON.parse(value), text: async () => value }
    },
    list: async ({ prefix = '' } = {}) => ({
      objects: [...stored.keys()]
        .filter((key) => key.startsWith(prefix))
        .sort()
        .map((key) => ({ key })),
      truncated: false,
    }),
    delete: async (key: string) => void stored.delete(key),
  }
  return { stored, r2: r2 as unknown as SnapshotBucket }
}

function nested(levels: number): unknown {
  let value: unknown = 1
  for (let i = 0; i < levels; i++) value = [value]
  return value
}

const errors: [string, () => Error, (error: unknown) => void][] = [
  [
    'a timeout',
    () => new DOMException('The operation timed out', 'TimeoutError'),
    (error) => {
      expect(error).toBeInstanceOf(DOMException)
      expect(error).toMatchObject({ name: 'TimeoutError', code: DOMException.TIMEOUT_ERR })
    },
  ],
  [
    'a DataCloneError',
    () => {
      try {
        structuredClone(() => {})
      } catch (error) {
        return error as Error
      }
      throw Error('expected an error')
    },
    (error) => expect(error).toMatchObject({ name: 'DataCloneError' }),
  ],
  [
    'a frozen error',
    () => Object.freeze(new ValidationError('No room', [{ field: 'data', message: 'Too large' }])),
    (error) => {
      expect(error).toBeInstanceOf(ValidationError)
      expect(error).toMatchObject({
        name: 'ValidationError',
        statusCode: 400,
        errors: [{ field: 'data', message: 'Too large' }],
      })
    },
  ],
]

describe.each(errors)('%s from the provider', (_, make, check) => {
  /** A copy of the record goes wrong with that error */
  async function setup() {
    const source = createMemoryProvider()
    await source.create('Post', { title: 'a' }, 'one')
    const cause = make()
    const target: DigitalObjectsProvider = createMemoryProvider()
    const fail = () => Promise.reject(cause)
    Object.assign(target, { create: fail, put: fail })
    const { r2 } = bucket()
    const named = async (work: Promise<unknown>, record: RegExp) => {
      const error = await work.then(
        () => undefined,
        (error: Error) => error
      )
      expect(error).toBeInstanceOf(Error)
      expect(error!.message).toMatch(record)
      expect(error!.message.endsWith(`: ${cause.message}`)).toBe(true)
      expect(error!.cause).toBe(cause)
      check(error)
    }
    return { source, target, r2, named }
  }

  it('keeps its type and names the record in restoreSnapshot()', async () => {
    const { source, target, r2, named } = await setup()
    await createSnapshot(source, r2, 'shop')
    await named(
      restoreSnapshot(target, r2, 'shop'),
      /^Thing "one" of snapshots\/shop\/latest.json: /
    )
  })

  it('keeps its type and names the record in replayWAL()', async () => {
    const { target, r2, named } = await setup()
    const data = { title: 'a' }
    await appendWAL(r2, 'shop', { type: 'create', noun: 'Post', id: 'one', data, timestamp: 1 })
    await named(replayWAL(target, r2, 'shop'), /^WAL entry wal\/shop\/.* of "one": /)
  })

  it('keeps its type and names the record in importJSONL()', async () => {
    const { source, target, named } = await setup()
    await named(importJSONL(target, await exportJSONL(source)), /^Line \d+, thing "one": /)
  })
})

describe('a line that is not JSON', () => {
  const good = JSON.stringify({ type: 'thing', data: { id: 'one', noun: 'Post', data: {} } })

  it.each(['{"secret": oops}', '{"type":"thing","data":{"secret"', 'secret'])(
    'is named without its content: %s',
    async (bad) => {
      const lines = async function* () {
        yield* [good, '', bad]
      }
      for (const jsonl of [`${good}\n\n${bad}\n`, `${good}\r\n\r\n${bad}`, lines()]) {
        const error: Error = await importJSONL(createMemoryProvider(), jsonl).then(
          () => expect.unreachable(),
          (error) => error
        )
        expect(error).toBeInstanceOf(SyntaxError)
        expect(error.message).toBe('Line 3 is not valid JSON')
        expect(error.cause).toBeUndefined()
      }
    }
  )

  it('is counted from the start of the text', async () => {
    await expect(importJSONL(createMemoryProvider(), '\n\noops')).rejects.toThrow('Line 3 is')
    expect(await importJSONL(createMemoryProvider(), `\n${good}\n \n`)).toMatchObject({ things: 1 })
  })
})

describe('data that is nested too deeply to be written as JSON', () => {
  // Such a key makes JSON.stringify() need stack for each level
  const data = { tree: nested(200_000), 1: 'one' }
  const refused = { name: 'ValidationError', message: expect.stringContaining('nested too deeply') }

  it('is refused by appendWAL() before anything is stored', async () => {
    const { r2, stored } = bucket()
    for (const entry of [
      { type: 'create', noun: 'Post', id: 'one', data, timestamp: 1 },
      { type: 'update', id: 'one', data, timestamp: 1 },
      { type: 'perform', id: 'one', verb: 'wrote', data, timestamp: 1 },
    ] as const)
      await expect(appendWAL(r2, 'shop', entry)).rejects.toMatchObject(refused)
    expect(stored.size).toBe(0)
    await appendWAL(r2, 'shop', { type: 'delete', id: 'one', timestamp: 1 })
    expect(stored.size).toBe(1)
  })

  it('is refused by NSClient before anything is sent', async () => {
    const fetch = vi.fn()
    const client = new NSClient({ baseUrl: 'https://ns.test', fetch: fetch as never })
    for (const write of [
      () => client.create('Post', data),
      () => client.put('Post', data, 'one'),
      () => client.update('one', data),
      () => client.perform('wrote', 'one', undefined, data),
      () => client.createMany('Post', [data]),
      () => client.updateMany([{ id: 'one', data }]),
      () => client.performMany([{ verb: 'wrote', data }]),
    ])
      await expect(write()).rejects.toMatchObject(refused)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps every other error of JSON.stringify()', async () => {
    const circular: Record<string, unknown> = {}
    circular['self'] = circular
    const client = new NSClient({ baseUrl: 'https://ns.test', fetch: vi.fn() as never })
    await expect(client.create('Post', circular)).rejects.toThrow(TypeError)
  })
})
