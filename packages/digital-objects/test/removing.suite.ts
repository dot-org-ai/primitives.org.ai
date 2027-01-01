/** What update() must do with a field that is set to undefined, on every provider. */
import { expect, it } from 'vitest'
import type { DigitalObjectsProvider } from '../src/types.js'

type Data = Record<string, unknown>

export function removesFields(
  run: (work: (provider: DigitalObjectsProvider) => Promise<void>) => Promise<void>,
  { batch = true } = {}
) {
  const stored = async (provider: DigitalObjectsProvider, id: string) =>
    (await provider.get<Data>(id))!.data

  it('removes a field that is set to undefined', () =>
    run(async (provider) => {
      const id = crypto.randomUUID()
      const nested = { a: 1, b: 2 }
      await provider.create<Data>('Person', { name: 'Ann', ssn: 'secret', nested, n: 0 }, id)
      const change = {
        name: 'Bo',
        ssn: undefined,
        never: undefined,
        nested: { a: undefined, b: 3 },
      }
      const updated = await provider.update<Data>(id, change)
      for (const data of [updated.data, await stored(provider, id)]) {
        expect(data).toEqual({ name: 'Bo', nested: { b: 3 }, n: 0 })
        expect(data['ssn']).toBeUndefined()
      }
      await provider.update<Data>(id, { n: undefined })
      expect(await stored(provider, id)).toEqual({ name: 'Bo', nested: { b: 3 } })
      await provider.update<Data>(id, { name: null })
      expect(await stored(provider, id)).toEqual({ name: null, nested: { b: 3 } })
    }))

  if (batch)
    it('removes fields of many', () =>
      run(async (provider) => {
        const ids = [crypto.randomUUID(), crypto.randomUUID()]
        for (const id of ids) await provider.create<Data>('Person', { a: 1, b: 2 }, id)
        const changes = [{ a: undefined, b: 3 }, { b: undefined }]
        const updated = await provider.updateMany<Data>(
          ids.map((id, i) => ({ id, data: changes[i]! }))
        )
        expect(updated.map(({ data }) => data)).toEqual([{ b: 3 }, { a: 1 }])
        expect(await Promise.all(ids.map((id) => stored(provider, id)))).toEqual([
          { b: 3 },
          { a: 1 },
        ])
      }))
}
