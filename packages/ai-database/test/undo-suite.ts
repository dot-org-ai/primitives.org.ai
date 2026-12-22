/**
 * What undo of a failed create() may and may not take back, for every provider
 *
 * @packageDocumentation
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DB,
  configureAIGeneration,
  createEntityOperations,
  getAIGenerationConfig,
  parseSchema,
  setProvider,
} from '../src/index.js'
import { isEntityExistsError } from '../src/errors.js'
import type { DBProvider } from '../src/schema/provider.js'
import { recordWrites } from '../src/schema/recorded-writes.js'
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
  /** The ids that `type/id` is related to. By default from related(). */
  relatedIds?: (provider: DBProvider, type: string, id: string, verb: string) => Promise<unknown[]>
}

export function createUndoSuite(
  name: string,
  {
    factory,
    removesChosenIds = true,
    relatesMissingRecords = true,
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
      expect(await relatedIds(store, 'Company', 'acme', 'employs')).toEqual(['ann'])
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
      expect(await relatedIds(store, 'Company', 'acme', 'employs')).toEqual(['ann'])
    })

    it('keeps a relation that was there before it was written again', async () => {
      await original()
      const { provider, undo } = recordWrites(store)
      await provider.relate('Company', 'acme', 'employs', 'Person', 'ann')
      await undo(new Error('disk full'))
      await expectOriginal()
    })

    it('keeps a record that another caller created on the id in the meantime', async () => {
      let replaced = false
      const provider = failing(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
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
