/** What unrelate() may delete, for every way to call it. */
import { expect, it } from 'vitest'
import { createDBProviderAdapter } from '../src/ai-database-adapter.js'
import type { DigitalObjectsProvider } from '../src/types.js'

type Run = (work: (source: DigitalObjectsProvider) => Promise<void>) => Promise<void>
type Unrelate = (subject: string, verb: string, object: string) => Promise<unknown>

const throughAdapter =
  (source: DigitalObjectsProvider): Unrelate =>
  (subject, verb, object) =>
    createDBProviderAdapter(source).unrelate('User', subject, verb, 'Post', object)

/** `run` calls `work` with a provider. Another test may have left records in it. */
export function unrelatesExactly(
  run: Run,
  unrelateOf: (source: DigitalObjectsProvider) => Unrelate = throughAdapter
) {
  const left = async (source: DigitalObjectsProvider, verb: string) => {
    const all: string[] = []
    for (;;) {
      const page = await source.listActions({ verb, limit: 1000, offset: all.length })
      all.push(...page.map(({ subject, object }) => `${subject}>${object}`))
      if (page.length < 1000) return all.sort()
    }
  }

  it('removes only the relation whose ids are equal, also empty ones', async () => {
    await run(async (source) => {
      const unrelate = unrelateOf(source)
      const verb = `like${crypto.randomUUID()}`
      // More than a page of others comes first
      const others = Array.from({ length: 600 }, (_, n) => `u${n}`)
      while (others.length)
        await Promise.all(others.splice(0, 50).map((id) => source.perform(verb, id, 'b1')))
      const pairs = [
        ['', 'b1'],
        ['', 'b1'],
        ['', 'b2'],
        ['u0', ''],
        ['', ''],
      ] as const
      for (const [subject, object] of pairs) await source.perform(verb, subject, object)
      let expected = await left(source, verb)
      const total = expected.length
      for (const [subject, object] of [
        ['', 'b1'],
        ['u0', ''],
        ['', ''],
        ['none', ''],
      ] as const) {
        await unrelate(subject, verb, object)
        expected = expected.filter((edge) => edge !== `${subject}>${object}`)
        expect(await left(source, verb)).toEqual(expected)
      }
      expect(expected).toHaveLength(total - 4)

      // An empty verb is no relation that exists
      for (const args of [
        ['', '', ''],
        ['', '', 'b2'],
        ['u1', '', 'b1'],
      ] as const)
        await unrelate(...args)
      expect(await left(source, verb)).toEqual(expected)
    })
  })

  it('refuses a missing id or verb, and deletes nothing', async () => {
    await run(async (source) => {
      const unrelate = unrelateOf(source)
      const verb = `like${crypto.randomUUID()}`
      await source.perform(verb, 'a', 'b')
      await source.perform(verb)
      for (const missing of [undefined, null, 0, {}])
        for (const place of [0, 1, 2]) {
          const args = ['a', verb, 'b'].map((value, i) => (i === place ? missing : value))
          const call = async () => unrelate(...(args as [string, string, string]))
          await expect(call(), `${place}: ${missing}`).rejects.toThrow('must be a string')
        }
      expect(await left(source, verb)).toHaveLength(2)
    })
  })
}
