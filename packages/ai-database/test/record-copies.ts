/** What is stored if a caller passes a changed copy of a record that it has read */
import { expect } from 'vitest'
import type { DBProvider } from '../src/schema/provider.js'
import { createEntityOperations } from '../src/schema/entity-operations.js'
import { dynamicDB } from './utils/dynamic-db.js'

type Row = Record<string, unknown>

export async function storesCopiesOfRecords(store: DBProvider): Promise<void> {
  const { db } = dynamicDB(
    {
      Team: { name: 'string', lead: '->Person?', jobs: ['<-Job.team'], fans: ['<~Person'] },
      Person: { name: 'string', leads: '<-Team.lead?' },
      Job: {
        ...{ title: 'string', team: '->Team?', none: '->Team?' },
        ...{ main: '~>Person?', needs: ['->Person'], likes: ['~>Person'] },
      },
    },
    { provider: store, aiGeneration: { enabled: false } }
  )
  for (const id of ['ann', 'bob']) await store.create('Person', id, { name: id })
  await store.create('Team', 'red', { name: 'Red', lead: 'ann', fans: ['bob'] })
  const stored = { team: 'red', main: 'ann', needs: ['ann', 'bob'], likes: ['bob'] }
  const schema = db.$schema
  const standalone = createEntityOperations<Row>('Job', schema.entities.get('Job')!, schema)
  const own = async (type: string, id: string) =>
    JSON.parse(JSON.stringify(await store.get(type, id))) as Row

  for (const [name, jobs] of [
    ['a', db.Job],
    ['b', standalone],
  ] as const) {
    await db.Job.create(name, { title: 'first', ...stored })
    const read = async () => (await jobs.get(name)) as Row
    const writes: Array<(data: Row) => Promise<unknown>> = [
      (data) => jobs.update(name, data),
      (data) => jobs.upsert(name, data),
      (data) => db.set('Job', name, data),
    ]
    for (const [i, write] of writes.entries()) {
      // What the caller did not change stays as it is
      await write({ ...(await read()), title: `copy ${i}` })
      const row = await own('Job', name)
      expect(row).toMatchObject({ title: `copy ${i}`, ...stored })
      expect(row['none'] ?? null).toBeNull()

      // References and whole records are stored as ids, in a list too
      const job = await read()
      const needs = [...(job['needs'] as unknown[])].reverse()
      await write({ ...job, main: 'bob', needs, likes: [...(job['likes'] as unknown[]), 'ann'] })
      expect(await own('Job', name)).toMatchObject({
        ...{ team: 'red', main: 'bob', needs: ['bob', 'ann'], likes: ['bob', 'ann'] },
      })
      const loaded = { team: await job['team'], main: await job['main'], needs: await job['needs'] }
      await write({ ...job, ...loaded })
      expect(await own('Job', name)).toMatchObject(stored)
      await write({ ...job, team: { ...(await (job['team'] as Promise<Row>)) } })
      expect(await own('Job', name)).toMatchObject(stored)

      // A copy of a reference has no id, so there is nothing to store
      for (const wrong of [{ team: { ...(job['team'] as Row) } }, { needs: ['ann', {}] }]) {
        await expect(write({ ...job, ...wrong })).rejects.toThrow('has no id')
      }
      expect(await own('Job', name)).toMatchObject(stored)

      await write({ ...job, main: null, likes: [] })
      expect(await own('Job', name)).toMatchObject({ team: 'red', main: null, likes: [] })
      await write({ ...(await read()), title: 'null' })
      // A copy does not hold an empty reference, so set() removes the field
      const { main = null, ...rest } = await own('Job', name)
      expect({ ...rest, main }).toMatchObject({ team: 'red', main: null, likes: [] })
      await write({ ...stored })
    }

    const { $id: _, ...copy } = await read()
    await jobs.create(`${name}2`, { ...copy, title: 'new' })
    expect(await own('Job', `${name}2`)).toMatchObject({ title: 'new', ...stored })
  }
  expect(String((await db.Job.get('a'))!['team'])).toBe('red')

  // Relations that only the other side stores
  const teams = db.Team
  await teams.update('red', { ...(await teams.get('red'))!, name: 'Blue' })
  const team = await own('Team', 'red')
  expect(team).toMatchObject({ name: 'Blue', lead: 'ann', fans: ['bob'] })
  expect(team).not.toHaveProperty('jobs')
  const { $id: _, ...copy } = (await teams.get('red'))!
  await teams.create('green', copy)
  expect(await own('Team', 'green')).toMatchObject({ lead: 'ann', fans: ['bob'] })
  await db.Person.update('ann', { ...(await db.Person.get('ann'))!, name: 'Ann' })
  expect(await own('Person', 'ann')).not.toHaveProperty('leads')
  const jobs = (await (await teams.get('red'))!['jobs']) as Row[]
  expect(jobs.map(({ $id }) => $id).sort()).toEqual(['a', 'a2', 'b', 'b2'])
}
