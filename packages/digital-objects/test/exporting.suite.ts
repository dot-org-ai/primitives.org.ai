/** What an export must hold, on every provider. */
import { expect, it } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import { exportJSONL, exportLines, createSnapshot, importJSONL } from '../src/r2-persistence.js'
import type { DigitalObjectsProvider, ExportFilter, Thing } from '../src/types.js'

type Run = (work: (source: DigitalObjectsProvider) => Promise<void>) => Promise<void>

const COUNT = 1_250
const count = (length: number) => Array.from({ length }, (_, index) => index)

/** Reads by page through the ordinary methods, so that the export does not check itself */
async function everyPage<T>(read: (page: { limit: number; offset: number }) => Promise<T[]>) {
  const all: T[] = []
  for (;;) {
    const page = await read({ limit: 500, offset: all.length })
    all.push(...page)
    if (page.length < 500) return all
  }
}

const byText = (values: unknown[]) => values.map((value) => JSON.stringify(value)).sort()

async function contents(provider: DigitalObjectsProvider, nouns: string[], verbs: string[]) {
  const things = await Promise.all(
    nouns.map((noun) => everyPage((page) => provider.list(noun, page)))
  )
  const actions = await Promise.all(
    verbs.map((verb) => everyPage((page) => provider.listActions({ verb, ...page })))
  )
  const names = (defined: { name: string }[], prefix: string) =>
    defined.map(({ name }) => name).filter((name) => name.startsWith(prefix))
  return {
    nouns: names(await provider.listNouns(), nouns[0]!).sort(),
    verbs: names(await provider.listVerbs(), verbs[0]!).sort(),
    things: byText(things.flat().map(({ id, noun, data }) => ({ id, noun, data }))),
    // Importing gives an action a new id
    actions: byText(
      actions.flat().map(({ verb, subject, object, data }) => ({ verb, subject, object, data }))
    ),
  }
}

/** `open` runs `work` on a provider. Another test may have left records in it. */
export function exportsEverything(open: () => Promise<Run> | Run, { find = true } = {}) {
  it('keeps every record through export, import and snapshot', async () => {
    const run = `${crypto.randomUUID().slice(0, 8)}`
    // Nothing requires a noun or a verb to be defined, so the second of each is not
    const nouns = [`Kept${run}`, `Undefined${run}`]
    const verbs = [`keep${run}`, `undefined${run}`]
    await (
      await open()
    )(async (source) => {
      const add = async (n: number) => {
        await source.defineNoun({ name: n ? `${nouns[0]}${n}` : nouns[0]! })
        await source.defineVerb({ name: n ? `${verbs[0]}${n}` : verbs[0]! })
        for (const i of [0, 1]) {
          await source.create(nouns[i]!, { n, text: 'line\nbreak' }, `${run}-${i}-${n}`)
          await source.perform(verbs[i]!, `${run}-0-${n}`, `${run}-1-0`, { n })
        }
      }
      // Thousands of requests in a row would take too long on a busy machine
      const all = count(COUNT)
      while (all.length) await Promise.all(all.splice(0, 50).map(add))
      const expected = await contents(source, nouns, verbs)
      expect(Object.values(expected).map((all) => all.length)).toEqual([
        COUNT,
        COUNT,
        2 * COUNT,
        2 * COUNT,
      ])

      const imported = new MemoryProvider()
      const jsonl = await exportJSONL(source)
      const stats = await importJSONL(imported, jsonl)
      expect(stats.things).toBeGreaterThanOrEqual(2 * COUNT)
      expect(await contents(imported, nouns, verbs)).toEqual(expected)
      expect(await imported.edges(`${run}-1-0`, verbs[0], 'in', { limit: 1000 })).toHaveLength(1000)

      const streamed = new MemoryProvider()
      expect(await importJSONL(streamed, exportLines(source))).toEqual(stats)
      expect(await contents(streamed, nouns, verbs)).toEqual(expected)

      let stored = ''
      const bucket = {
        put: async (_: string, value: string) => void (stored = value),
        list: async () => ({ objects: [] }),
      }
      await createSnapshot(source, bucket as never, 'shop')
      const snapshot = JSON.parse(stored) as { things: unknown[]; actions: unknown[] }
      expect([snapshot.things.length, snapshot.actions.length]).toEqual([
        stats.things,
        stats.actions,
      ])
    })
  }, 180_000)

  it('finds every match, and exports only what a filter asks for', async () => {
    const noun = `Found${crypto.randomUUID().slice(0, 8)}`
    await (
      await open()
    )(async (source) => {
      for (const n of count(COUNT)) {
        await source.create(noun, { n, even: n % 2 === 0, text: `Item ${n}` }, `${noun}-${n}`)
        if (n < 5) await source.create(`${noun}Other`, { even: true, text: 'item' })
      }
      const numbers = (things: { data: unknown }[]) =>
        things.map(({ data }) => (data as { n: number }).n)
      const even = count(COUNT).filter((n) => n % 2 === 0)
      if (find) {
        expect(numbers(await source.find(noun, {}))).toEqual(count(COUNT))
        expect(numbers(await source.find(noun, { even: true }))).toEqual(even)
        expect(await source.find(noun, { even: 'true' })).toEqual([])
      }

      const exported = async (filter: ExportFilter) => {
        const all: Thing<unknown>[] = []
        for (let after: number | undefined; ; ) {
          const page = await source.exportPage!('things', after, filter)
          all.push(...page.items)
          if (page.next === undefined) return numbers(all)
          after = page.next
        }
      }
      expect(await exported({ noun })).toEqual(count(COUNT))
      expect(await exported({ noun, where: { even: true } })).toEqual(even)
      expect(await exported({ noun, query: 'ITEM 12', where: { even: true } })).toEqual(
        even.filter((n) => String(n).startsWith('12'))
      )
    })
  }, 180_000)

  it('refuses to export another kind', async () => {
    await (
      await open()
    )(async (source) => {
      for (const kind of ['nouns', 'Things', '', undefined])
        await expect(
          (async () => source.exportPage!(kind as 'things'))(),
          String(kind)
        ).rejects.toThrow('Export things or actions')
    })
  })

  it('keeps action data that is false, zero, empty or null', async () => {
    await (
      await open()
    )(async (source) => {
      const verb = `falsy${crypto.randomUUID().slice(0, 8)}`
      const values = [false, 0, '', null]
      for (const value of values) await source.perform(verb, 'a', 'b', value)
      const target = new MemoryProvider()
      await importJSONL(target, exportLines(source))
      for (const provider of [source, target])
        expect((await provider.listActions({ verb })).map(({ data }) => data)).toEqual(values)
    })
  })

  it('misses no record that stays while others come and go', async () => {
    const run = `Busy${crypto.randomUUID().slice(0, 8)}`
    await (
      await open()
    )(async (source) => {
      const actions: string[] = []
      for (const n of count(1_100)) {
        await source.create(run, { n }, `${run}-${n}`)
        actions.push((await source.perform(run, `${run}-${n}`)).id)
      }
      const gone = new Set<string>()
      let writes = 0
      const lines: string[] = []
      for await (const line of exportLines(source)) {
        const { type, data } = JSON.parse(line) as { type: string; data: { id: string } }
        if (data.id?.startsWith(run) || actions.includes(data.id)) lines.push(data.id)
        // After the first record of each kind, the first page has been read and the second has not
        if (type !== ['thing', 'action'][writes]) continue
        writes++
        for (const n of [0, 1, 2, 1_050]) {
          const id = type === 'thing' ? `${run}-${n}` : actions[n]!
          gone.add(id)
          await (type === 'thing' ? source.delete(id) : source.deleteAction(id))
        }
        await source.create(run, { n: 'new' }, `${run}-new-${type}`)
      }
      const kept = [...count(1_100).map((n) => `${run}-${n}`), ...actions]
      for (const id of kept.filter((id) => !gone.has(id)))
        expect(
          lines.filter((line) => line === id),
          id
        ).toHaveLength(1)
    })
  }, 180_000)
}
