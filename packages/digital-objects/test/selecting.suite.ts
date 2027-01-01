/** What `where`, `orderBy`, `offset` and `limit` give for actions and relations, on every provider */
import { expect, it } from 'vitest'
import type { ActionOptions, DigitalObjectsProvider, ListOptions } from '../src/types.js'

const DATA = [
  { rank: 3, kind: 'a' },
  { rank: 1, kind: 'b' },
  undefined,
  { rank: 2, kind: 'a', note: null },
  { rank: '2', kind: 'a' },
]

const CASES: [options: ListOptions, expected: number[]][] = [
  [{ where: { kind: 'a' } }, [0, 3, 4]],
  [{ where: { kind: 'a', rank: 2 } }, [3]],
  [{ where: { rank: '2' } }, [4]],
  [{ where: { note: null } }, [3]],
  [{ where: { rank: undefined } }, [2]],
  [{ where: { toString: undefined, kind: 'b' } }, [1]],
  [{ where: {} }, [0, 1, 2, 3, 4]],
  [{ where: { kind: 'a' }, limit: 1 }, [0]],
  [{ where: { kind: 'a' }, offset: 1, limit: 5 }, [3, 4]],
  [{ orderBy: 'rank' }, [1, 3, 0, 4, 2]],
  [{ orderBy: 'rank', order: 'desc' }, [2, 4, 0, 3, 1]],
  [{ orderBy: 'rank', offset: 1, limit: 2 }, [3, 0]],
  [{ orderBy: 'rank', limit: 1 }, [1]],
  [{ where: { kind: 'a' }, orderBy: 'rank', limit: 2 }, [3, 0]],
  [{ limit: 0 }, []],
  [{ orderBy: 'rank', limit: 0 }, []],
  [{ offset: 3 }, [3, 4]],
  [{ limit: Infinity }, [0, 1, 2, 3, 4]],
]

/** What every read refuses, and the field that the error names */
const REFUSED: [options: ListOptions, field: string][] = [
  ...['a.b', 'a b', '1a', "a'"].map((orderBy): [ListOptions, string] => [{ orderBy }, 'orderBy']),
  ...[2.5, NaN, -1].flatMap((n): [ListOptions, string][] => [
    [{ limit: n }, 'limit'],
    [{ offset: n }, 'offset'],
    [{ limit: n, orderBy: 'rank' }, 'limit'],
    [{ offset: n, where: { kind: 'a' } }, 'offset'],
  ]),
  [{ offset: Infinity }, 'offset'],
]

export function selectsRecords(
  run: (work: (provider: DigitalObjectsProvider) => Promise<void>) => Promise<void>
) {
  it('applies the options to actions and relations', () =>
    run(async (provider) => {
      const name = crypto.randomUUID()
      const hub = `hub-${name}`
      await provider.create('Hub', {}, hub)
      const things: string[] = []
      const actions: string[] = []
      for (const [i, data] of DATA.entries()) {
        const thing = await provider.create('Spoke', data ?? {}, `spoke-${i}-${name}`)
        things.push(thing.id)
        actions.push((await provider.perform('link', hub, thing.id, data)).id)
        // Actions that must not be among them
        await provider.perform('other', thing.id, undefined, data)
      }

      const reads: [string, string[], (o: ListOptions) => Promise<{ id: string }[]>][] = [
        ['listActions', actions, (o) => provider.listActions({ subject: hub, verb: 'link', ...o })],
        ['edges out', actions, (o) => provider.edges(hub, 'link', 'out', o)],
        ['edges both', actions, (o) => provider.edges(hub, undefined, 'both', o)],
        ['related out', things, (o) => provider.related(hub, 'link', 'out', o)],
        ['related both', things, (o) => provider.related(hub, undefined, 'both', o)],
      ]
      for (const [read, ids, call] of reads) {
        for (const [options, expected] of CASES) {
          const found = (await call(options)).map(({ id }) => ids.indexOf(id))
          expect({ read, options, found }).toEqual({ read, options, found: expected })
        }
        await expect(call({ where: { 'a.b': 1 } })).rejects.toThrow()
      }

      const all: typeof reads = [
        ...reads,
        ['list', things, (o) => provider.list('Spoke', o)],
        ['search', things, (o) => provider.search('a', o)],
        ['list of a type without things', [], (o) => provider.list('Nothing', o)],
      ]
      for (const [read, , call] of all) {
        for (const [options, field] of REFUSED) {
          const error = await call(options).then(
            () => undefined,
            (error: Error) => error
          )
          const label = `${read} ${Object.entries(options).join(' ')}: ${error?.message}`
          expect(error, label).toMatchObject({ code: 'VALIDATION_ERROR' })
          expect(error?.message, label).toContain(`Invalid ${field}`)
        }
      }
    }))

  it('lists actions with any of several statuses', () =>
    run(async (provider) => {
      const subject = `s-${crypto.randomUUID()}`
      await provider.perform('done', subject)
      const count = async (status: NonNullable<ActionOptions['status']>) =>
        (await provider.listActions({ subject, status })).length
      expect(await count(['failed', 'completed'])).toBe(1)
      expect(await count(['completed', 'failed'])).toBe(1)
      expect(await count(['failed', 'active'])).toBe(0)
      expect(await count([])).toBe(0)
    }))
}
