/**
 * What undo of a failed create() may and may not take back, for every provider
 *
 * @packageDocumentation
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  configureAIGeneration,
  createEntityOperations,
  getAIGenerationConfig,
  parseSchema,
  setProvider,
} from '../src/index.js'
import { isEntityExistsError } from '../src/errors.js'
import type { DBProvider } from '../src/schema/provider.js'
import { generateId, recordWrites } from '../src/schema/recorded-writes.js'
import { dynamicDB } from './utils/dynamic-db.js'

const schema = {
  Company: { name: 'string', teams: ['->Team'] },
  Team: { name: 'string' },
} as const

const required = {
  Company: { name: 'string', team: '->Team' },
  Team: { name: 'string' },
} as const

type Entity = Record<string, unknown>

export interface UndoSuiteOptions {
  factory: () => DBProvider | Promise<DBProvider>
  /** False when undo has to leave a record with a chosen id, because it cannot prove who made it */
  removesChosenIds?: boolean
  /** False when the provider refuses a relation from a record that does not exist */
  relatesMissingRecords?: boolean
  /** False when the provider cannot say which relations exist. Undo reports a failed one then. */
  readsRelations?: boolean
  /** The ids that `type/id` is related to. By default from related(). */
  relatedIds?: (
    provider: DBProvider,
    type: string,
    id: string,
    verb: string,
    toType: string
  ) => Promise<unknown[]>
}

export function createUndoSuite(
  name: string,
  {
    factory,
    removesChosenIds = true,
    relatesMissingRecords = true,
    readsRelations = true,
    relatedIds = async (provider, type, id, verb) =>
      (await provider.related(type, id, verb)).map((row) => row['$id']),
  }: UndoSuiteOptions
): void {
  describe(`${name}: undo of a failed create()`, () => {
    let store: DBProvider

    beforeEach(async () => {
      store = await factory()
    })

    /** The store, except that creating a Team fails after `before` has run */
    function failing(before: () => Promise<unknown> = async () => {}): DBProvider {
      return new Proxy(store, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key, target)
          if (key === 'create') {
            return async (type: string, id: string | undefined, data: Entity) => {
              if (type !== 'Team') return target.create(type, id, data)
              await before()
              throw new Error('disk full')
            }
          }
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    }

    function companies(provider: DBProvider) {
      const { db } = dynamicDB(schema, { provider, aiGeneration: { enabled: false } })
      return db.Company as unknown as {
        create(id: string, data: Entity, options?: { cascade: boolean }): Promise<Entity>
      }
    }

    const cascade = (provider: DBProvider, data: Entity = { name: 'Acme again' }) =>
      companies(provider).create('acme', data, { cascade: true })

    async function original() {
      await store.create('Company', 'acme', { name: 'Original', notes: 'years of data' })
      await store.create('Person', 'ann', { name: 'Ann' })
      await store.relate('Company', 'acme', 'employs', 'Person', 'ann')
    }

    async function expectOriginal() {
      expect(await store.get('Company', 'acme')).toMatchObject({
        name: 'Original',
        notes: 'years of data',
      })
      expect(await relatedIds(store, 'Company', 'acme', 'employs', 'Person')).toEqual(['ann'])
    }

    it('rejects an id that exists and changes nothing', async () => {
      await original()
      const error = await store.create('Company', 'acme', { name: 'Again' }).catch((e) => e)
      expect(isEntityExistsError(error)).toBe(true)
      await expectOriginal()
    })

    it('keeps the original when a cascade on its id fails', async () => {
      await original()
      await expect(cascade(failing())).rejects.toThrow(/exist/i)
      await expectOriginal()
    })

    it('keeps the original when the provider accepts the duplicate', async () => {
      await original()
      const careless = new Proxy(failing(), {
        get(target, key) {
          if (key !== 'create') return Reflect.get(target, key)
          return async (type: string, id: string, data: Entity) =>
            type === 'Company' ? { ...data, $id: id, $type: type } : target.create(type, id, data)
        },
      })
      await expect(cascade(careless)).rejects.toThrow()
      await expectOriginal()
    })

    it('takes back what it created, or says that it could not', async () => {
      const error: Error = await cascade(failing()).then(
        () => expect.unreachable(),
        (e) => e
      )
      expect(error.message).toContain('disk full')
      if (removesChosenIds) {
        expect(error.message).not.toContain('Could not undo')
        expect(await store.get('Company', 'acme')).toBeNull()
      } else {
        expect(error.message).toContain('Could not undo: Company/acme')
      }
    })

    it.runIf(relatesMissingRecords)('keeps relations older than the record', async () => {
      await store.create('Person', 'ann', { name: 'Ann' })
      await store.relate('Company', 'acme', 'employs', 'Person', 'ann')

      await expect(cascade(failing())).rejects.toThrow('disk full')
      expect(await relatedIds(store, 'Company', 'acme', 'employs', 'Person')).toEqual(['ann'])
    })

    // create() names the first type of the union, also when the id is of another one
    it.runIf(relatesMissingRecords).each([true, false])(
      'keeps an older relation of a union as it is (create() fails: %s)',
      async (fails) => {
        await store.create('Tool', 't', { name: 'Tool' })
        await store.create('Person', 'p', { name: 'Person' })
        await store.relate('Job', 'j', 'main', 'Tool', 't')
        const provider = new Proxy(store, {
          get(target, key) {
            const value: unknown = Reflect.get(target, key, target)
            if (key === 'relate' && fails) {
              return async (...args: Parameters<DBProvider['relate']>) => {
                if (args[2] === 'owner') throw new Error('disk full')
                return target.relate(...args)
              }
            }
            return typeof value === 'function' ? value.bind(target) : value
          },
        })
        const { db } = dynamicDB(
          {
            Job: { main: '~>Skill|Tool', owner: '~>Person' },
            Skill: { name: 'string' },
            Tool: { name: 'string' },
            Person: { name: 'string' },
          },
          { provider, aiGeneration: { enabled: false } }
        )
        const created = db.Job.create('j', { main: 't', owner: 'p' })
        if (fails) await expect(created).rejects.toThrow('disk full')
        else await created
        expect(await relatedIds(store, 'Job', 'j', 'main', 'Tool')).toEqual(['t'])
      }
    )

    it('keeps a relation that was there before it was written again', async () => {
      await original()
      const { provider, undo } = recordWrites(store)
      await provider.relate('Company', 'acme', 'employs', 'Person', 'ann')
      await undo(new Error('disk full'))
      await expectOriginal()
    })

    /** Ids that unreliable() has stored */
    let created: string[] = []

    /** The store, except that a write fails, after it was stored or before */
    function unreliable(stores: boolean): DBProvider {
      return new Proxy(store, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key, target)
          if (typeof value !== 'function') return value
          if (!['create', 'update', 'relate'].includes(String(key))) return value.bind(target)
          return async (...args: unknown[]) => {
            const row = stores && (await value.apply(target, args))
            if (row && key === 'create') created.push(row.$id)
            throw new Error('timeout')
          }
        },
      })
    }

    async function failedWrites(stores: boolean) {
      created = []
      await original()
      await store.create('Person', 'bob', { name: 'Bob' })
      const before = await store.get('Company', 'acme')
      const { provider, undo } = recordWrites(unreliable(stores))
      const changes = { name: 'New', notes: undefined, level: 3 }
      const relateBob = () => provider.relate('Company', 'acme', 'employs', 'Person', 'bob')
      for (const write of [
        () => provider.create('Team', undefined, { name: 'No id' }),
        () => provider.create('Team', generateId(provider), { name: 'New id' }),
        () => provider.create('Team', 'chosen', { name: 'Chosen id' }),
        () => provider.update('Company', 'acme', changes),
        ...(readsRelations ? [relateBob] : []),
      ]) {
        // An old NS rejects the update itself
        await expect(write()).rejects.toThrow(/timeout|Update the NS Worker/)
      }
      const { message } = await undo(new Error('timeout'))
      return { message, before, after: await store.get('Company', 'acme') }
    }

    it('takes back or names a write that failed after it was stored', async () => {
      const { message, after } = await failedWrites(true)
      // Another caller could have written these, so they stay
      const relation = readsRelations ? 'Company/acme.employs, ' : ''
      expect(message).toBe(
        `timeout. Could not undo: ${relation}the previous values of Company/acme, Team/chosen`
      )
      expect(after).toMatchObject({ name: 'New', level: 3 })
      if (readsRelations) {
        const employed = await relatedIds(store, 'Company', 'acme', 'employs', 'Person')
        expect(employed.sort()).toEqual(['ann', 'bob'])
      }
      expect(created).toHaveLength(3)
      const rows = await Promise.all(created.map((id) => store.get('Team', id)))
      expect(rows).toEqual([null, null, expect.objectContaining({ name: 'Chosen id' })])
    })

    it('changes and reports nothing for a write that failed before it was stored', async () => {
      const { message, before, after } = await failedWrites(false)
      expect(message).toBe('timeout')
      expect(after).toEqual(before)
      expect(created).toEqual([])
      await expectOriginal()
    })

    it('takes back a failed update and relation of a record that it created', async () => {
      await original()
      let fails = false
      const failing = unreliable(true)
      const { provider, undo } = recordWrites(
        new Proxy(store, {
          get(target, key) {
            const value: unknown = Reflect.get(fails ? failing : target, key)
            return typeof value === 'function' ? value.bind(target) : value
          },
        })
      )
      const id = generateId(provider)
      await provider.create('Company', id, { name: 'Mine' })
      fails = true
      await expect(provider.update('Company', id, { name: 'New' })).rejects.toThrow('timeout')
      const relate = provider.relate('Company', id, 'employs', 'Person', 'ann')
      await expect(relate).rejects.toThrow('timeout')
      fails = false
      const { message } = await undo(new Error('timeout'))
      expect(message).toBe('timeout')
      expect(await store.get('Company', id)).toBeNull()
    })

    it('keeps and names what another caller wrote after the same write failed', async () => {
      await original()
      await store.create('Person', 'bob', { name: 'Bob' })
      const { provider, undo } = recordWrites(unreliable(false))
      const relation = ['Company', 'acme', 'employs', 'Person', 'bob'] as const
      await expect(provider.update('Company', 'acme', { name: 'New' })).rejects.toThrow('timeout')
      await expect(provider.relate(...relation)).rejects.toThrow('timeout')
      await store.update('Company', 'acme', { name: 'New' })
      await store.relate(...relation)
      expect((await undo(new Error('timeout'))).message).toBe(
        'timeout. Could not undo: Company/acme.employs, the previous values of Company/acme'
      )
      expect(await store.get('Company', 'acme')).toMatchObject({ name: 'New' })
      const employed = await relatedIds(store, 'Company', 'acme', 'employs', 'Person')
      expect(employed.sort()).toEqual(['ann', 'bob'])
    })

    it.runIf(!readsRelations)('reports a failed relation that it cannot look up', async () => {
      await original()
      const { provider, undo } = recordWrites(unreliable(false))
      const relate = provider.relate('Company', 'acme', 'employs', 'Person', 'bob')
      await expect(relate).rejects.toThrow('timeout')
      const { message } = await undo(new Error('timeout'))
      expect(message).toBe('timeout. Could not undo: Company/acme.employs')
    })

    it('keeps what another caller wrote after an update that failed', async () => {
      await original()
      const { provider, undo } = recordWrites(unreliable(false))
      await expect(provider.update('Company', 'acme', { name: 'New' })).rejects.toThrow('timeout')
      await store.update('Company', 'acme', { name: 'Theirs' })
      await undo(new Error('timeout'))
      expect(await store.get('Company', 'acme')).toMatchObject({ name: 'Theirs' })
    })

    // Often in the same millisecond
    it('keeps a record that another caller created on the id in the meantime', async () => {
      let replaced = false
      const provider = failing(async () => {
        await store.delete('Company', 'acme')
        replaced = await store.create('Company', 'acme', { name: 'Theirs' }).then(
          () => true,
          // DurableProvider never gives out an id twice
          (error) => !isEntityExistsError(error)
        )
      })
      await expect(cascade(provider)).rejects.toThrow('disk full')
      if (replaced) expect(await store.get('Company', 'acme')).toMatchObject({ name: 'Theirs' })
    })

    it('keeps the record of whoever wins a race for the id', async () => {
      const data = { name: 'Acme' }
      const [failed, won] = await Promise.allSettled([
        cascade(failing(), data),
        companies(store).create('acme', data),
      ])
      expect(failed.status).toBe('rejected')
      if (won.status === 'fulfilled') {
        expect(await store.get('Company', 'acme')).toMatchObject(data)
      }
    })

    describe('through createEntityOperations()', () => {
      const parsed = parseSchema(required)
      const { enabled = true } = getAIGenerationConfig()
      beforeEach(() => configureAIGeneration({ enabled: false }))
      afterEach(() => configureAIGeneration({ enabled }))

      const operations = (provider: DBProvider) => {
        setProvider(provider)
        return createEntityOperations<Entity>('Company', parsed.entities.get('Company')!, parsed)
      }

      it('keeps the original', async () => {
        await original()
        await expect(operations(store).create('acme', { name: 'Again' })).rejects.toThrow(/exist/i)
        await expectOriginal()
        await expect(operations(failing()).create('acme', { name: 'Again' })).rejects.toThrow()
        await expectOriginal()
      })
    })
  })
}
