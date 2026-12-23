/** What DatabaseDO does when the `AI` binding fails, and with the vectors that older versions stored then */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runInDurableObject, type ObjectState } from 'cloudflare:test'
import { setLogger, type Logger } from '../../src/logger.js'
import type { DatabaseDO, EnvWithAI } from '../../src/worker.js'
import { doJSON, doRequest, getStub, insertData } from './test-helpers.js'

type Run = NonNullable<EnvWithAI['AI']>['run']

let stub: DurableObjectStub
const warn = vi.fn()
beforeEach(() => {
  stub = getStub()
  warn.mockClear()
  setLogger({ debug() {}, info() {}, warn, error() {} } as Logger)
})
afterEach(() => setLogger(null))

const inside = <T>(run: (instance: DatabaseDO, state: ObjectState) => T) =>
  runInDurableObject(stub, (instance, state) => run(instance as DatabaseDO, state))

/** Give the object an `AI` binding, or take it away */
const bindAI = (run?: Run) =>
  inside((instance) => {
    ;(instance as unknown as { env: EnvWithAI }).env = run ? { AI: { run } } : {}
  })

/** Cooking is [1, 0, 0] and cars are [0, 1, 0]: not the 768 numbers of the word table */
const vectorOf = (text: string) => [
  /cook|pasta/i.test(text) ? 1 : 0,
  /car/i.test(text) ? 1 : 0,
  0.1,
]
const works: Run = async (_, { text }) => ({ data: text.map(vectorOf) })
const failures: [string, Run][] = [
  ['fails', () => Promise.reject(new Error('quota exceeded'))],
  ['returns nothing', async () => ({ data: [] })],
  ['returns an empty vector', async () => ({ data: [[]] })],
]

const rows = () =>
  inside((_, { storage }) =>
    storage.sql
      .exec('SELECT entity_id, vector, source FROM _embeddings ORDER BY entity_id')
      .toArray()
      .map((row) => {
        const { vector, ...rest } = row as { entity_id: string; vector: string; source: string }
        return { ...rest, vector: JSON.parse(vector) as number[] }
      })
  )
const post = (id: string, title: string) => insertData(stub, { id, type: 'Post', data: { title } })
const update = (id: string, title: string) =>
  doJSON(stub, `/data/${id}`, { data: { title } }, 'PATCH')
const search = (query: string, kind = 'semantic') =>
  doJSON(stub, `/search/${kind}`, { type: 'Post', query })
const idsOf = async (response: Response) => {
  const found = (await response.json()) as { id: string }[]
  expect(response.status, JSON.stringify(found)).toBe(200)
  return found.map(({ id }) => id)
}

describe.each(failures)('with an AI binding that %s', (_, fails) => {
  it.each(['semantic', 'hybrid'])('a %s search throws, and stores nothing', async (kind) => {
    await post('a', 'Cooking pasta')
    await bindAI(fails)
    const response = await search('pasta', kind)
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: expect.stringMatching(/quota|no embedding/) })
    expect(await rows()).toEqual([])
  })

  it('an update keeps the record, drops the old embedding and warns', async () => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    await bindAI(fails)
    expect((await update('a', 'Repairing cars')).status).toBe(200)
    expect(await (await doRequest(stub, '/data/a')).json()).toMatchObject({
      data: { title: 'Repairing cars' },
    })
    expect(await rows()).toEqual([])
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'No embedding stored for Post/a:',
      expect.objectContaining({ message: expect.stringMatching(/quota|no embedding/) })
    )

    await bindAI(works)
    expect(await idsOf(await search('car'))).toEqual(['a'])
    expect(await rows()).toMatchObject([{ vector: [0, 1, 0.1], source: 'ai' }])
  })

  it('an update that keeps the text keeps its embedding', async () => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    await bindAI(fails)
    await update('a', 'Cooking pasta')
    expect(await rows()).toMatchObject([{ vector: [1, 0, 0.1] }])
  })

  it('asking for an embedding says that there is none', async () => {
    await bindAI(fails)
    await post('a', 'Cooking pasta')
    expect((await doRequest(stub, '/embeddings/Post/a')).status).toBe(500)
    expect(await (await doRequest(stub, '/embeddings?entity_type=Post')).json()).toEqual([])
    const ask = async (path: string, body = {}) =>
      (await doJSON(stub, `/embeddings/${path}`, { type: 'Post', ...body })).json()
    expect(await ask('warmup')).toEqual({ warmed: 0, errors: 1 })
    expect(await ask('generate')).toEqual({ generated: 0, errors: 1 })
    expect(await ask('batch', { ids: ['a'] })).toMatchObject({ processed: 0, errors: 1 })
    expect(await rows()).toEqual([])
  })
})

it('a search leaves out the record that the model cannot embed', async () => {
  await post('a', 'Cooking pasta')
  await post('b', 'Cooking rice')
  await bindAI((model, options) =>
    options.text[0]!.includes('rice') ? Promise.reject(new Error('refused')) : works(model, options)
  )
  for (const kind of ['semantic', 'hybrid']) {
    warn.mockClear()
    expect(await idsOf(await search('pasta', kind))).toEqual(['a'])
    expect(warn).toHaveBeenCalledTimes(1)
  }
})

describe('vectors of the word table', () => {
  /** As an older version stored them when the model failed: under its name, and without a source */
  const storeOld = async () => {
    await post('a', 'Cooking pasta')
    await post('b', 'Repairing cars')
    expect(await idsOf(await search('pasta'))).toHaveLength(2)
    await inside((_, { storage }) => storage.sql.exec('UPDATE _embeddings SET source = NULL'))
  }

  it('stay in use without an AI binding, and are marked', async () => {
    await post('a', 'Cooking pasta')
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
    expect(await rows()).toMatchObject([{ source: 'mock' }])
    expect(await (await doRequest(stub, '/embeddings/Post/a')).json()).toMatchObject({
      source: 'mock',
    })
  })

  it.each(['semantic', 'hybrid'])('are made again by a %s search', async (kind) => {
    await storeOld()
    await bindAI(works)
    expect((await idsOf(await search('pasta', kind)))[0]).toBe('a')
    expect(await rows()).toMatchObject([
      { vector: [1, 0, 0.1], source: 'ai' },
      { vector: [0, 1, 0.1], source: 'ai' },
    ])
  })

  it('are made again also when they have a mark', async () => {
    await post('a', 'Cooking pasta')
    await search('pasta')
    await bindAI(works)
    await search('pasta')
    expect(await rows()).toMatchObject([{ source: 'ai' }])
  })

  it('are not returned, and are made again when asked for', async () => {
    await storeOld()
    await bindAI(works)
    expect(await (await doRequest(stub, '/embeddings')).json()).toEqual([])
    expect(await (await doRequest(stub, '/embeddings/Post/a')).json()).toMatchObject({
      vector: [1, 0, 0.1],
      source: 'ai',
    })
  })

  it('do not take the place of a real one without a source, which is not made again', async () => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    await inside((instance, { storage }) => {
      storage.sql.exec('UPDATE _embeddings SET source = NULL')
      // As a new object, which has not looked at the vectors yet
      ;(instance as unknown as { typesWithKnownSources: Set<string> }).typesWithKnownSources.clear()
    })
    const run = vi.fn(works)
    await bindAI(run)
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
    expect(run).toHaveBeenCalledTimes(1) // The query
    expect(await rows()).toMatchObject([{ source: 'ai' }])
  })

  it('are found in a table of an older version, which has no column for the source', async () => {
    await post('a', 'Cooking pasta')
    await search('pasta')
    await inside((instance, { storage }) => {
      storage.sql.exec('ALTER TABLE _embeddings DROP COLUMN source')
      ;(instance as unknown as { initialized: boolean }).initialized = false
    })
    await bindAI(works)
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
    expect(await rows()).toMatchObject([{ vector: [1, 0, 0.1], source: 'ai' }])
  })
})

describe('changes that overlap', () => {
  /** An AI binding that answers when told to */
  const bindSlowAI = async () => {
    const pending = new Map<string, { answer(): void; fail(): void }>()
    await bindAI(
      (_, { text }) =>
        new Promise((resolve, reject) =>
          pending.set(text[0]!, {
            answer: () => resolve({ data: text.map(vectorOf) }),
            fail: () => reject(new Error('too late')),
          })
        )
    )
    return async (text: string, how: 'answer' | 'fail') => {
      await vi.waitFor(() => expect(pending.has(text)).toBe(true))
      await inside(() => pending.get(text)![how]())
    }
  }
  const start = async () => {
    await bindAI(works)
    await post('a', 'Reading')
    await search('Reading')
    return bindSlowAI()
  }

  it.each(['answer', 'fail'] as const)(
    'the newer text counts when the older is last: %s',
    async (how) => {
      const settle = await start()
      const older = update('a', 'Cooking pasta')
      const newer = (async () => {
        await vi.waitFor(async () =>
          expect(await (await doRequest(stub, '/data/a')).json()).toMatchObject({
            data: { title: 'Cooking pasta' },
          })
        )
        return update('a', 'Repairing cars')
      })()
      await settle('Repairing cars', 'answer')
      await newer
      await settle('Cooking pasta', how)
      await older
      expect(await rows()).toMatchObject([{ vector: [0, 1, 0.1] }])
    }
  )

  it('a record that is gone gets no embedding', async () => {
    const settle = await start()
    const updated = update('a', 'Cooking pasta')
    await vi.waitFor(async () =>
      expect(await (await doRequest(stub, '/data/a')).json()).toMatchObject({
        data: { title: 'Cooking pasta' },
      })
    )
    await doRequest(stub, '/data/a', { method: 'DELETE' })
    await settle('Cooking pasta', 'answer')
    await updated
    expect(await rows()).toEqual([])
  })
})

it('a record that has no text any more has no embedding', async () => {
  await bindAI(works)
  await post('a', 'Cooking pasta')
  await search('pasta')
  await update('a', '')
  expect(await rows()).toEqual([])
})

/** As after a restart: the same storage, but nothing in memory */
const forget = () =>
  inside((instance) => {
    Object.assign(instance as object, {
      initialized: false,
      embeddingsConfig: { model: '@cf/baai/bge-base-en-v1.5' },
      typesWithKnownSources: new Set(),
    })
  })
const configure = (model: unknown) => doJSON(stub, '/config/embeddings', { model })
const modelsOf = () =>
  inside((_, { storage }) =>
    storage.sql
      .exec('SELECT model FROM _embeddings ORDER BY entity_id')
      .toArray()
      .map((row) => (row as { model: string }).model)
  )

describe('a model that was changed', () => {
  /** The new model gives other numbers, and another number of them */
  const run = vi.fn<Run>(async (model, options) => {
    const { data } = await works(model, options)
    return { data: model === 'new' ? data.map((vector) => [...vector, 0]) : data }
  })
  beforeEach(async () => {
    run.mockClear()
    await bindAI(run)
    await configure('old')
    await post('a', 'Cooking pasta')
    await post('b', 'Cooking rice')
    await search('pasta')
    await configure('new')
    run.mockClear()
  })

  it.each(['semantic', 'hybrid'])(
    'a %s search leaves out the vectors of the old one and warns, without asking for them',
    async (kind) => {
      expect(await idsOf(await search('zebra', kind))).toEqual([])
      await search('zebra', kind)
      expect(run.mock.calls.map(([, { text }]) => text)).toEqual([['zebra'], ['zebra']])
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        '2 embeddings of Post are left out of searches, because they are not of the model new. POST /embeddings/warmup makes them again.'
      )
      expect(await modelsOf()).toEqual(['old', 'old'])
    }
  )

  it('an update makes the vector of its record again', async () => {
    await update('a', 'Cooking pasta slowly')
    expect(await modelsOf()).toEqual(['new', 'old'])
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
  })

  it('a warmup makes all again, once', async () => {
    const warmup = async () => (await doJSON(stub, '/embeddings/warmup', { type: 'Post' })).json()
    expect(await warmup()).toEqual({ warmed: 2, errors: 0 })
    expect(await warmup()).toEqual({ warmed: 0, errors: 0 })
    expect(await idsOf(await search('pasta'))).toEqual(['a', 'b'])
  })

  it('a batch and a request for one make them again', async () => {
    const batch = { type: 'Post', ids: ['a'], skipExisting: true }
    const ask = async () => (await doJSON(stub, '/embeddings/batch', batch)).json()
    expect(await ask()).toMatchObject({ processed: 1, skipped: 0 })
    expect(await ask()).toMatchObject({ processed: 0, skipped: 1 })
    expect(await (await doRequest(stub, '/embeddings/Post/b')).json()).toMatchObject({
      model: 'new',
    })
  })

  it('the old vectors are used again with the old model', async () => {
    await configure('old')
    expect(await idsOf(await search('pasta'))).toEqual(['a', 'b'])
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('stays changed after a restart', async () => {
    await forget()
    await search('pasta')
    expect(run.mock.calls.map(([model]) => model)).toEqual(['new'])
    expect(await (await configure(undefined)).json()).toEqual({ model: 'new' })
  })

  it('an answer of the old one that comes late does not replace one of the new', async () => {
    await configure('old')
    let answer = () => {}
    await bindAI((model, options) =>
      model === 'old'
        ? new Promise((resolve) => (answer = () => resolve({ data: options.text.map(vectorOf) })))
        : run(model, options)
    )
    const late = update('a', 'Repairing cars')
    await vi.waitFor(async () =>
      expect(await (await doRequest(stub, '/data/a')).json()).toMatchObject({
        data: { title: 'Repairing cars' },
      })
    )
    await configure('new')
    await doJSON(stub, '/embeddings/warmup', { type: 'Post' })
    await inside(() => answer())
    await late
    expect(await modelsOf()).toEqual(['new', 'new'])
  })
})

it('a model that is not a string is refused', async () => {
  expect((await configure(5)).status).toBe(400)
})

describe('an AI binding that was removed', () => {
  const missing = {
    error: expect.stringContaining('Cannot search Post: its embeddings are of the model'),
  }

  it.each(['semantic', 'hybrid'])('makes a %s search fail', async (kind) => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    await bindAI()
    const response = await search('pasta', kind)
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual(missing)

    // A record that the search does not look at is no reason to fail
    const other = { type: 'Post', query: 'pasta', where: { title: 'Cooking rice' } }
    await post('b', 'Cooking rice')
    expect(await idsOf(await doJSON(stub, `/search/${kind}`, other))).toEqual(['b'])
  })

  it('also with vectors of an older version, which have no source', async () => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    await inside((_, { storage }) => storage.sql.exec('UPDATE _embeddings SET source = NULL'))
    await forget()
    await bindAI()
    expect(await (await search('pasta')).json()).toEqual(missing)
  })

  it('works again when the binding is back, or with all vectors of the word table', async () => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    await bindAI()
    expect((await search('pasta')).status).toBe(500)
    await bindAI(works)
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
    await bindAI()
    await doJSON(stub, '/embeddings/generate', { type: 'Post' })
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
  })
})
