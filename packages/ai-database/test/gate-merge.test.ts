/**
 * Merge A into B: every relationship re-pointed atomically in the store, a
 * duplicate collapsed, A kept as an alias, the merge logged and reversible.
 * The same scenario runs on the memory store, SQLite (node:sqlite) and
 * Postgres (PGlite).
 */

import { describe, it, expect } from 'vitest'
import { createMemoryProvider } from '../src/memory-provider.js'
import { createSqliteProvider, createSyncSqliteExecutor } from '../src/sqlite-store.js'
import { PostgresProvider, bootstrapSchema } from '../src/pg-adapter.js'
import { mergeRecords, undoMerge, MERGE_TYPE, type MergeRecord } from '../src/gate-merge.js'
import type { DBProvider } from '../src/schema/provider.js'
import { nodeSqliteDatabase } from './helpers/local-stores.js'
import { createPglite, pgliteExecutor } from './helpers/rows-read.js'

const STORES: Array<[string, () => Promise<DBProvider>]> = [
  ['memory', async () => createMemoryProvider({ mockEmbeddings: false })],
  [
    'SQLite',
    async () =>
      createSqliteProvider({ executor: createSyncSqliteExecutor(await nodeSqliteDatabase()) }),
  ],
  [
    'Postgres',
    async () => {
      const executor = pgliteExecutor(await createPglite())
      await bootstrapSchema(executor, { withVector: false })
      return new PostgresProvider({ executor })
    },
  ],
]

/** Every relationship the scenario can have, as from -relation-> to strings. */
async function graph(p: DBProvider): Promise<string[]> {
  const edges: string[] = []
  for (const product of ['p1', 'p2', 'p3']) {
    for (const n of await p.related('Product', product, 'actsOn'))
      edges.push(`${product} actsOn ${n.$id}`)
  }
  for (const noun of ['Contact', 'Lead', 'Person']) {
    for (const n of await p.related('Noun', noun, 'narrowerThan'))
      edges.push(`${noun} narrowerThan ${n.$id}`)
  }
  return edges.sort()
}

for (const [name, make] of STORES) {
  describe(`merge and undo on ${name}`, () => {
    it('re-points every relationship, collapses a duplicate, records the alias and the log; undo restores it', async () => {
      const p = await make()
      await p.create('Noun', 'Contact', {
        name: 'Contact',
        definition: 'A person a business keeps in touch with',
      })
      await p.create('Noun', 'Lead', {
        name: 'Lead',
        definition: 'A prospective customer',
        alsoRecordedAs: 'prospect',
      })
      await p.create('Noun', 'Person', { name: 'Person' })
      for (const id of ['p1', 'p2', 'p3']) await p.create('Product', id, { name: id })
      await p.relate('Product', 'p1', 'actsOn', 'Noun', 'Lead')
      await p.relate('Product', 'p2', 'actsOn', 'Noun', 'Lead')
      await p.relate('Product', 'p2', 'actsOn', 'Noun', 'Contact') // becomes a duplicate
      await p.relate('Product', 'p3', 'actsOn', 'Noun', 'Contact')
      await p.relate('Noun', 'Lead', 'narrowerThan', 'Noun', 'Person') // the source's own edge
      const before = await graph(p)

      const merge = await mergeRecords(p, {
        type: 'Noun',
        from: 'Lead',
        into: 'Contact',
        decidedBy: 'review:2026-11-15',
        reason: 'R3b reversed by the owner',
        decision: 'decision_noun_lead_x',
        now: () => '2026-11-15',
      })
      expect(await graph(p)).toEqual([
        'Contact narrowerThan Person',
        'p1 actsOn Contact',
        'p2 actsOn Contact',
        'p3 actsOn Contact',
      ])
      expect(merge).toMatchObject({
        movedCount: 2,
        collapsedCount: 1,
        aliasAdded: 'Lead',
        status: 'applied',
      })
      expect((await p.get('Noun', 'Contact'))?.['alsoRecordedAs']).toBe('Lead')
      expect((await p.get('Noun', 'Lead'))?.['mergedInto']).toBe('Contact')
      const logged = (await p.get(MERGE_TYPE, merge.$id)) as unknown as MergeRecord
      expect(logged).toMatchObject({
        from: 'Lead',
        into: 'Contact',
        decidedBy: 'review:2026-11-15',
      })

      const undone = await undoMerge(p, merge.$id, { by: 'review:2026-11-16' })
      expect(undone.status).toBe('undone')
      expect(await graph(p)).toEqual(before)
      expect((await p.get('Noun', 'Contact'))?.['alsoRecordedAs']).toBe('')
      expect((await p.get('Noun', 'Lead'))?.['mergedInto']).toBe('')
      await expect(undoMerge(p, merge.$id, { by: 'x' })).rejects.toThrow(/undone/)
    })
  })
}
