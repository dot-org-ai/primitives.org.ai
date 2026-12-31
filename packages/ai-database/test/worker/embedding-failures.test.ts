/** What DatabaseDO does when the `AI` binding fails, and with the vectors that older versions stored then */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runInDurableObject, type ObjectState } from 'cloudflare:test'
import { createDOSqliteAdapter } from '../../src/do-sqlite-adapter.js'
import { DB } from '../../src/index.js'
import { setLogger, type Logger } from '../../src/logger.js'
import type { DatabaseDO, EmbeddingRow, EnvWithAI } from '../../src/worker.js'
import { doJSON, doRequest, getStub, insertData } from './test-helpers.js'

type Sql = { exec(query: string, ...bindings: unknown[]): { rowsWritten: number } }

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
      .exec('SELECT entity_id, vector, source, updated_at FROM _embeddings ORDER BY entity_id')
      .toArray()
      .map((row) => {
        const { vector, source, updated_at, entity_id } = row as unknown as EmbeddingRow
        return {
          entity_id,
          vector: JSON.parse(vector) as number[],
          source: source?.replace(`@${updated_at}`, ''),
        }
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
      'No embedding stored for a record of Post:',
      expect.objectContaining({ message: expect.stringMatching(/quota|no embedding/) })
    )

    await bindAI(works)
    expect(await idsOf(await search('car'))).toEqual(['a'])
    expect(await rows()).toMatchObject([{ vector: [0, 1, 0.1], source: 'ai' }])
  })

  it('an update drops the old embedding also if both texts have the same hash', async () => {
    await bindAI(works)
    await post('a', 'Cooking pasta 0O')
    await search('pasta')
    await bindAI(fails)
    await update('a', 'Cooking pasta 10')
    expect(await rows()).toEqual([])
  })

  it('an update that keeps the text keeps its embedding', async () => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    await bindAI(fails)
    await update('a', 'Cooking pasta')
    expect(await rows()).toMatchObject([{ vector: [1, 0, 0.1] }])
  })

  it('restoring a record from its events drops the embedding of another text', async () => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    // Only the history knows the new text
    const event = { event: 'Post.updated', actor: 'test', object: 'Post/a' }
    await doJSON(stub, '/events', { ...event, data: { title: 'Repairing cars' } })
    await bindAI(fails)
    expect((await doJSON(stub, '/events/rebuild', { object: 'Post/a' })).status).toBe(200)
    expect(await rows()).toEqual([])

    await bindAI(works)
    expect(await idsOf(await search('car'))).toEqual(['a'])
    await bindAI(fails)
    await doJSON(stub, '/events/rebuild', { object: 'Post/a' })
    expect(await rows()).toMatchObject([{ vector: [0, 1, 0.1] }])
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

it('restoring a record from its events embeds the new text, as an update does', async () => {
  await bindAI(works)
  await post('a', 'Cooking pasta')
  await search('pasta')
  const event = { event: 'Post.updated', actor: 'test', object: 'Post/a' }
  await doJSON(stub, '/events', { ...event, data: { title: 'Repairing cars' } })
  await doJSON(stub, '/events/rebuild', { object: 'Post/a' })
  expect(await rows()).toMatchObject([{ vector: [0, 1, 0.1] }])
})

it('restoring a deleted record drops an embedding that was left behind', async () => {
  await bindAI(works)
  await post('a', 'Cooking pasta')
  await search('pasta')
  await inside((_, { storage }) => {
    storage.sql.exec(`DELETE FROM _data WHERE id = 'a'`)
  })
  await bindAI(failures[0]![1])
  await doJSON(stub, '/events/rebuild', { object: 'Post/a' })
  expect(await rows()).toEqual([])
})

describe('a record that is gone', () => {
  const embedded = async () => (await rows()).map(({ entity_id }) => entity_id)
  beforeEach(async () => {
    await bindAI(works)
    for (const id of ['a', 'b', 'c', 'd']) await post(id, `Cooking pasta ${id}`)
    await search('pasta')
    expect(await embedded()).toEqual(['a', 'b', 'c', 'd'])
  })
  const migrate = async (version: number, up: string) =>
    expect((await doJSON(stub, '/schema/migrate', { version, up })).status).toBe(200)

  it('after a cascade delete leaves no embedding, and a new one does not get it', async () => {
    for (const [from_id, to_id] of [
      ['a', 'b'],
      ['b', 'c'],
    ]) {
      await doJSON(stub, '/rels', { from_id, relation: 'next', to_id })
    }
    const url = '/data/a?cascade=true'
    const deleted = await (await doRequest(stub, url, { method: 'DELETE' })).json()
    expect(deleted).toMatchObject({ cascadeDeleted: ['c', 'b'] })
    expect(await embedded()).toEqual(['d'])

    await post('b', 'Repairing cars')
    expect(await idsOf(await search('car'))).toContain('b')
    expect(await rows()).toMatchObject([{ vector: [0, 1, 0.1] }, { vector: [1, 0, 0.1] }])
  })

  it('leaves none after a migration that deletes it', async () => {
    await migrate(1, `DELETE FROM _data WHERE id IN ('a', 'b')`)
    expect(await embedded()).toEqual(['c', 'd'])
  })

  it('of an older version does not give its embedding to a new one', async () => {
    await inside((_, { storage }) => {
      storage.sql.exec(`DELETE FROM _data WHERE id = 'a'`)
    })
    await post('a', 'Repairing cars')
    expect(await embedded()).toEqual(['b', 'c', 'd'])
  })

  it('is not one whose id is refused to a new one', async () => {
    const again = { id: 'a', type: 'Post', data: { title: 'Repairing cars' } }
    expect((await doJSON(stub, '/data', again)).status).toBeGreaterThanOrEqual(400)
    expect(await embedded()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('or changed by a migration has no old embedding, and the others keep theirs', async () => {
    const run = vi.fn(works)
    await bindAI(run)
    await migrate(
      1,
      `UPDATE _data SET data = json_set(data, '$.title', 'Repairing cars') WHERE id = 'a';
       UPDATE _data SET data = json_set(data, '$.isDraft', json('true')) WHERE id = 'b';
       UPDATE _data SET data = '{' WHERE id = 'c'`
    )
    expect(run).not.toHaveBeenCalled()
    expect(await embedded()).toEqual(['b', 'd'])
  })

  it('also if both texts have the same hash', async () => {
    await update('a', '0O')
    await migrate(1, `UPDATE _data SET data = '{"title":"10"}' WHERE id = 'a'`)
    expect(await embedded()).toEqual(['b', 'c', 'd'])
  })

  it('or changed by a migration keeps an embedding that the migration wrote', async () => {
    await migrate(
      1,
      `UPDATE _data SET data = '{"title":"Repairing cars"}' WHERE id = 'a';
       UPDATE _embeddings SET vector = '[0,1,0.1]', updated_at = '2030-01-01' WHERE entity_id = 'a'`
    )
    expect((await rows())[0]).toMatchObject({ entity_id: 'a', vector: [0, 1, 0.1] })
  })

  it('keeps its embedding if the migration fails', async () => {
    const up = `DELETE FROM _data; SELECT * FROM missing`
    expect((await doJSON(stub, '/schema/migrate', { version: 1, up })).status).toBe(400)
    expect(await embedded()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('does not stop a migration that drops the embeddings', async () => {
    await migrate(1, 'DROP TABLE _embeddings')
  })
})

it('a default of the schema drops the embeddings of the texts that it changes', async () => {
  await bindAI(works)
  await insertData(stub, { id: 'a', type: 'Post', data: { title: 'Cooking pasta' } })
  await insertData(stub, { id: 'b', type: 'Post', data: { title: 'Pasta', topic: 'food' } })
  await insertData(stub, { id: 'c', type: 'Note', data: { title: 'Pasta' } })
  await search('pasta')
  await doJSON(stub, '/search/semantic', { type: 'Note', query: 'pasta' })
  const run = vi.fn(works)
  await bindAI(run)
  const set = (topic: string) =>
    doJSON(stub, '/schema', { Post: { title: 'string', topic }, Note: { title: 'string' } })
  expect((await set('string = "car"')).status).toBe(200)
  // Not embedded again before the next search, because there can be many
  expect(run).not.toHaveBeenCalled()
  expect((await rows()).map(({ entity_id }) => entity_id)).toEqual(['b', 'c'])
  expect(await idsOf(await search('car'))).toContain('a')
  expect(await rows()).toMatchObject([{ vector: [1, 1, 0.1] }, {}, {}])
})

it('a schema that is refused keeps the embeddings', async () => {
  await bindAI(works)
  await post('a', 'Pasta')
  await post('b', 'Pasta')
  await search('pasta')
  const Post = { title: 'string', topic: 'string = "car"', code: 'string = "x" @unique' }
  expect((await doJSON(stub, '/schema', { Post })).status).toBeGreaterThanOrEqual(400)
  expect((await rows()).map(({ entity_id }) => entity_id)).toEqual(['a', 'b'])
})

it('a search leaves out the record that the model cannot embed', async () => {
  await post('a', 'Cooking pasta')
  await post('b', 'Cooking rice')
  await bindAI((model, options) =>
    options.text.some((text) => text.includes('rice'))
      ? Promise.reject(new Error('refused'))
      : works(model, options)
  )
  for (const kind of ['semantic', 'hybrid']) {
    expect(await idsOf(await search('pasta', kind))).toEqual(['a'])
  }
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    'Records of Post that have no embedding of the model, so a search by meaning does not find them: 1. The first error:',
    expect.objectContaining({ message: 'refused' })
  )
})

describe('vectors of the word table', () => {
  /** As an older version stored them when the model failed: under its name, and without a source */
  const storeOld = async () => {
    await post('a', 'Cooking pasta')
    await post('b', 'Repairing cars')
    expect(await idsOf(await search('pasta'))).toHaveLength(2)
    await inside((_, { storage }) => storage.sql.exec('UPDATE _embeddings SET source = NULL'))
  }

  /** What version 2.4.0 does, which knows no source. The model is named also for the word table. */
  const writeAsOldVersion = (id: string, vector: number[], text: string) =>
    inside((instance, { storage }) => {
      const { hashContent } = instance as unknown as { hashContent(text: string): string }
      storage.sql.exec(
        `UPDATE _embeddings SET model = ?, vector = ?, content_hash = ?, updated_at = ?
         WHERE entity_type = ? AND entity_id = ?`,
        '@cf/baai/bge-base-en-v1.5',
        JSON.stringify(vector),
        hashContent.call(instance, text),
        new Date(Date.now() + 1).toISOString(),
        'Post',
        id
      )
      // The next version runs in a new object
      Object.assign(instance as object, { typesWithKnownSources: new Set() })
    })
  const wordVector = (text: string) =>
    inside((instance) =>
      (
        instance as unknown as { generateDeterministicEmbedding(text: string): number[] }
      ).generateDeterministicEmbedding(text)
    )

  it('are found when an older version wrote them after a rollback', async () => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    expect(await rows()).toMatchObject([{ source: 'ai' }])
    await writeAsOldVersion('a', await wordVector('Cooking pasta'), 'Cooking pasta')
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
    expect(await rows()).toMatchObject([{ vector: [1, 0, 0.1], source: 'ai' }])
  })

  it('are told from real ones that an older version wrote after a rollback', async () => {
    await post('a', 'Cooking pasta')
    await search('pasta')
    expect(await rows()).toMatchObject([{ source: 'mock' }])
    await writeAsOldVersion('a', [1, 0, 0.1], 'Cooking pasta')
    const run = vi.fn(works)
    await bindAI(run)
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
    expect(run).toHaveBeenCalledTimes(1) // The query
    expect(await rows()).toMatchObject([{ vector: [1, 0, 0.1], source: 'ai' }])
  })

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

it('db.set() without the text of a record leaves no embedding', async () => {
  await bindAI(works)
  const namespace = { idFromName: (name: string) => name, get: () => stub }
  const { db } = DB(
    { Post: { title: 'string?', draft: 'boolean?' } },
    { provider: createDOSqliteAdapter({ namespace, defaultCascadeId: 'set' } as never) }
  )
  await db.set('Post', 'a', { title: 'Cooking pasta', draft: true })
  await search('pasta')
  expect(await rows()).toHaveLength(1)
  await db.set('Post', 'a', { draft: true })
  expect(await rows()).toEqual([])
})

describe('many records', () => {
  const run = vi.fn<Run>(async (model, options) => {
    if (options.text.some((text) => text.includes('secret'))) throw new Error('refused')
    return works(model, options)
  })
  const posts = (count: number, title: string) =>
    inside((_, { storage }) => {
      const now = new Date().toISOString()
      const hasSeq =
        storage.sql
          .exec(`SELECT name FROM pragma_table_info('_data') WHERE name = 'seq'`)
          .toArray().length > 0
      let nextSeq = hasSeq
        ? ((
            storage.sql.exec(`SELECT COALESCE(MAX(seq), 0) AS m FROM _data`).toArray()[0] as
              | { m: number }
              | undefined
          )?.m ?? 0)
        : 0
      for (let i = 0; i < count; i++) {
        if (hasSeq) {
          storage.sql.exec(
            'INSERT INTO _data (id, type, data, created_at, updated_at, seq) VALUES (?, ?, ?, ?, ?, ?)',
            `${title}-${i}`,
            'Post',
            JSON.stringify({ title: `${title} ${i}` }),
            now,
            now,
            ++nextSeq
          )
        } else {
          storage.sql.exec(
            'INSERT INTO _data (id, type, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
            `${title}-${i}`,
            'Post',
            JSON.stringify({ title: `${title} ${i}` }),
            now,
            now
          )
        }
      }
    })
  const callsOf = async (action: () => Promise<unknown>) => {
    run.mockClear()
    await action()
    return run.mock.calls.length
  }
  const warmup = async () => (await doJSON(stub, '/embeddings/warmup', { type: 'Post' })).json()

  beforeEach(async () => {
    await doRequest(stub, '/data') // Creates the tables
    await bindAI(run)
    vi.spyOn(Math, 'random').mockReturnValue(0)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('get their embeddings with few requests', async () => {
    await posts(120, 'pasta')
    expect(await callsOf(() => search('pasta'))).toBe(4) // The query, and 50 + 50 + 20
    expect(await rows()).toHaveLength(120)
    expect(await callsOf(() => search('pasta'))).toBe(1)
  })

  it('are embedded once for two requests at once', async () => {
    await posts(120, 'pasta')
    const both = () => Promise.all([search('pasta'), search('pasta', 'hybrid')])
    expect(await callsOf(both)).toBe(5)
  })

  it.each(['semantic', 'hybrid', 'list'])(
    'that the model refuses are not all asked for: %s',
    async (kind) => {
      const read = () =>
        kind === 'list' ? doRequest(stub, '/embeddings?entity_type=Post') : search('pasta', kind)
      await posts(300, 'secret')
      const query = kind === 'list' ? 0 : 1
      expect(await callsOf(read)).toBe(query + 1 + 3)
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        'Records of Post that have no embedding of the model, so a search by meaning does not find them: 300. The first error:',
        expect.objectContaining({ message: 'refused' })
      )
    }
  )

  it('that the model refuses do not keep back those behind them', async () => {
    await posts(7, 'secret')
    await posts(2, 'pasta')
    const found = []
    for (let i = 0; i < 3; i++) found.push((await idsOf(await search('pasta'))).length)
    expect(found).toEqual([0, 0, 2])
    // All refused ones are known now, so nothing is asked for and nothing is said
    warn.mockClear()
    expect(await callsOf(() => search('pasta'))).toBe(1)
    expect(warn).not.toHaveBeenCalled()
    expect(await warmup()).toEqual({ warmed: 0, errors: 7 })
  })

  it('that the model refuses do not keep back those behind them after a restart', async () => {
    await posts(7, 'secret')
    await posts(2, 'pasta')
    vi.mocked(Math.random).mockReturnValue(0.8)
    expect(await idsOf(await search('pasta'))).toHaveLength(2)
  })

  it('that were refused are tried again when the text changes, on request, and after some minutes', async () => {
    await posts(1, 'secret')
    await search('pasta')
    expect(await callsOf(warmup)).toBe(0)
    const generate = () => doJSON(stub, '/embeddings/generate', { type: 'Post' })
    expect(await callsOf(generate)).toBe(1)
    const later = Date.now() + 6 * 60_000
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later)
    expect(await callsOf(warmup)).toBe(1)
    clock.mockRestore()
    expect(await callsOf(warmup)).toBe(0)
    await update('secret-0', 'pasta')
    expect(await warmup()).toEqual({ warmed: 1, errors: 0 })
  })

  it('are all tried by /embeddings/generate', async () => {
    await posts(60, 'secret')
    await posts(5, 'pasta')
    const generated = await doJSON(stub, '/embeddings/generate', { type: 'Post' })
    expect(await generated.json()).toEqual({ generated: 5, errors: 60 })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('go on after a warmup that stopped half-way', async () => {
    await posts(120, 'pasta')
    let calls = 0
    await bindAI((model, options) =>
      ++calls === 2 || calls === 3 || calls === 4 || calls === 5
        ? Promise.reject(new Error('quota exceeded'))
        : works(model, options)
    )
    expect(await warmup()).toEqual({ warmed: 50, errors: 70 })
    expect(await warmup()).toEqual({ warmed: 67, errors: 3 })
  })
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
    // A warmup says that searches fail: it does not replace the vectors of the model
    const warmup = async () => (await doJSON(stub, '/embeddings/warmup', { type: 'Post' })).json()
    expect(await warmup()).toEqual({ warmed: 0, errors: 1 })
    await bindAI(works)
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
    await bindAI()
    await doJSON(stub, '/embeddings/generate', { type: 'Post' })
    expect(await idsOf(await search('pasta'))).toEqual(['a'])
    expect(await warmup()).toEqual({ warmed: 0, errors: 0 })
  })
})

it('a text that the earlier model refused is given to the new one', async () => {
  await bindAI((model, options) =>
    model === 'new' ? works(model, options) : Promise.reject(new Error('refused'))
  )
  await post('a', 'Cooking pasta')
  const warmup = async () => (await doJSON(stub, '/embeddings/warmup', { type: 'Post' })).json()
  expect(await warmup()).toEqual({ warmed: 0, errors: 1 })
  await configure('new')
  expect(await warmup()).toEqual({ warmed: 1, errors: 0 })
})

it('the same model again changes nothing: a refused text waits, and the warning comes once', async () => {
  const run = vi.fn<Run>((model, options) =>
    options.text.some((text) => text.includes('secret'))
      ? Promise.reject(new Error('refused'))
      : works(model, options)
  )
  await bindAI(run)
  await configure('old')
  await post('a', 'Cooking pasta')
  await search('pasta')
  await configure('new')
  await post('b', 'secret')
  await search('pasta')
  expect(warn).toHaveBeenCalledTimes(2)
  run.mockClear()
  await configure('new')
  await search('pasta')
  expect(run.mock.calls.map(([, { text }]) => text)).toEqual([['pasta']])
  expect(warn).toHaveBeenCalledTimes(2)
})

describe('a restart', () => {
  /** How many rows a search writes in a new object */
  const writtenAfterRestart = async () => {
    await forget()
    const written = await inside((instance) => {
      const object = instance as unknown as { sql: Sql }
      const { sql } = object
      const cursors: { rowsWritten: number }[] = []
      object.sql = new Proxy(sql, {
        get: (target, key) =>
          key === 'exec'
            ? (...args: Parameters<Sql['exec']>) => {
                const cursor = target.exec(...args)
                cursors.push(cursor)
                return cursor
              }
            : Reflect.get(target, key),
      })
      return cursors
    })
    await search('pasta')
    return written.reduce((sum, { rowsWritten }) => sum + rowsWritten, 0)
  }
  const bindings: [string, Run | undefined][] = [
    ['without', undefined],
    ['with', works],
  ]

  it.each(bindings)('writes no embedding again, %s an AI binding', async (_, run) => {
    await bindAI(run)
    await post('a', 'Cooking pasta')
    await post('b', 'Repairing cars')
    await search('pasta')
    // As an older version left them: the first start marks them, and the next has nothing to do
    await inside((_, { storage }) => storage.sql.exec('UPDATE _embeddings SET source = NULL'))
    expect(await writtenAfterRestart()).toBeGreaterThanOrEqual(2)
    expect(await writtenAfterRestart()).toBe(0)
    expect(await rows()).toMatchObject(Array(2).fill({ source: run ? 'ai' : 'mock' }))
  })
})

describe('a search that is incomplete says so in a header', () => {
  const leftOut = (response: Response) => response.headers.get('X-Records-Left-Out')

  it.each(['semantic', 'hybrid', 'list'])('after failures of the model: %s', async (kind) => {
    const read = () =>
      kind === 'list' ? doRequest(stub, '/embeddings?entity_type=Post') : search('pasta', kind)
    await bindAI((model, options) =>
      options.text.some((text) => text.includes('secret'))
        ? Promise.reject(new Error('refused'))
        : works(model, options)
    )
    await post('a', 'Cooking pasta')
    expect(leftOut(await read())).toBeNull()
    await post('b', 'secret')
    expect(leftOut(await read())).toBe('1')
    expect(leftOut(await read())).toBe('1') // Not asked for again
  })

  it.each(['semantic', 'hybrid'])('after a change of the model: %s', async (kind) => {
    await bindAI(works)
    await post('a', 'Cooking pasta')
    await search('pasta')
    await configure('new')
    expect(leftOut(await search('pasta', kind))).toBe('1')
  })
})

it('/embeddings/generate keeps a good embedding and says what it could not embed', async () => {
  await bindAI(works)
  await post('a', 'Cooking pasta')
  await search('pasta')
  await bindAI(() => Promise.reject(new Error('quota exceeded')))
  const generated = await doJSON(stub, '/embeddings/generate', { type: 'Post' })
  expect(await generated.json()).toEqual({ generated: 0, errors: 1 })
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    'Records of Post that could not be embedded: 1. The first error:',
    expect.objectContaining({ message: 'quota exceeded' })
  )
  expect(await rows()).toMatchObject([{ vector: [1, 0, 0.1], source: 'ai' }])
})

it('sends no login of a URL to the AI binding, and stores it', async () => {
  const sent: string[] = []
  await bindAI(async (_, { text }) => {
    sent.push(...text)
    return { data: text.map(vectorOf) }
  })
  const title = 'pasta at https://ann:pw@acme.example/a'
  await post('a', title)
  expect(await idsOf(await search(title))).toEqual(['a'])
  expect(sent.length).toBeGreaterThan(1)
  for (const text of sent) expect(text).toContain('pasta at https://acme.example/a')
  expect(await (await doRequest(stub, '/data/a')).json()).toMatchObject({ data: { title } })
})
