/** db.set() replaces the record: a field that it does not get is gone */
import { expect } from 'vitest'
import { DB } from '../src/index.js'
import type { DBProvider } from '../src/schema/provider.js'

export async function replacesRecords(provider: DBProvider): Promise<void> {
  const { db } = DB(
    {
      Post: {
        title: 'string',
        draft: 'boolean?',
        meta: 'json?',
        writer: '->Person?',
        owner: '->Person|Team?',
        readers: ['->Person'],
        topic: '~>Topic?',
      },
      Topic: { name: 'string' },
      Person: { name: 'string' },
      Team: { name: 'string' },
    },
    { provider }
  )
  await db.Person.create('ann', { name: 'Ann' })
  await db.Team.create('red', { name: 'Red' })
  const fields = async () => {
    const {
      $id,
      $type,
      createdAt: _c,
      updatedAt: _u,
      ...rest
    } = (await provider.get('Post', 'p')) ?? {}
    expect([$id, $type]).toEqual(['p', 'Post'])
    return Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined))
  }

  // A field outside of the schema goes too
  const full = { title: 'a', draft: true, meta: { n: 1 }, writer: 'ann', owner: 'red', extra: 1 }
  await db.set('Post', 'p', full)
  expect(await fields()).toEqual({ ...full, owner$matchedType: 'Team' })
  const createdAt = (await provider.get('Post', 'p'))?.['createdAt']

  await db.set('Post', 'p', { title: 'b', meta: { m: 2 } })
  expect(await fields()).toEqual({ title: 'b', meta: { m: 2 } })
  expect((await provider.get('Post', 'p'))?.['createdAt']).toEqual(createdAt)

  // The type of an id is found again, and undefined is as if the field was left out
  await db.set('Post', 'p', { owner: 'red', title: undefined })
  expect(await fields()).toEqual({ owner: 'red', owner$matchedType: 'Team' })
  await db.set('Post', 'p', { title: null })
  expect(await fields()).toEqual({ title: null })

  // A copy of the record stays as it is
  await db.set('Post', 'p', full)
  await db.set('Post', 'p', (await db.get('Post/p')) as Record<string, unknown>)
  expect(await fields()).toEqual({ ...full, owner$matchedType: 'Team' })

  // Neither related() nor an Edge has what set() removed
  await db.Topic.create('art', { name: 'Art' })
  const linked = async () => ({
    readers: (await provider.related('Post', 'r', 'readers')).map(({ $id }) => $id),
    topic: (await provider.related('Post', 'r', 'topic')).map(({ $id }) => $id),
    edges: (await provider.list('Edge'))
      .filter(({ fromId }) => fromId === 'r')
      .map(({ name }) => name),
  })
  await db.set('Post', 'r', { title: 'a', readers: ['ann'], topic: 'art' })
  expect(await linked()).toEqual({ readers: ['ann'], topic: ['art'], edges: ['topic'] })
  await db.set('Post', 'r', { title: 'a' })
  expect(await linked()).toEqual({ readers: [], topic: [], edges: [] })

  // The others still merge
  await db.Post.update('p', { title: 'c' })
  await db.Post.upsert('p', { title: 'd' } as never)
  expect(await fields()).toEqual({ ...full, title: 'd', owner$matchedType: 'Team' })
}
