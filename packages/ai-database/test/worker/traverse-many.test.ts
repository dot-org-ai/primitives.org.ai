/** Traversals reach more records than a query of a Durable Object can have parameters (100). */
import { expect, it } from 'vitest'
import { doJSON, doRequest, getStub, insertData, insertRel } from './test-helpers.js'

type Row = Record<string, unknown>

const MANY = 150

async function idsOf(response: Response): Promise<unknown[]> {
  const body = await response.json()
  expect([response.status, body]).toEqual([200, expect.any(Array)])
  return (body as Row[]).map((row) => row['id']).sort()
}

it('returns every record that is related', async () => {
  const stub = getStub()
  const middle = Array.from({ length: MANY }, (_, i) => `m${1000 + i}`)
  await insertData(stub, { id: 'root', type: 'Root', data: {} })
  for (const id of middle) await insertData(stub, { id, type: 'Middle', data: {} })
  await insertData(stub, { id: 'leaf', type: 'Leaf', data: {} })
  for (const [i, id] of middle.entries()) {
    await insertRel(stub, { from_id: 'root', relation: 'owns', to_id: id, metadata: { i } })
    await insertRel(stub, { from_id: id, relation: 'uses', to_id: 'leaf' })
  }

  const traverse = (query: string) => doRequest(stub, `/traverse?${query}`)
  for (const query of [
    'from_id=root&relation=owns',
    'from_id=root&relation=owns&type=Middle',
    'from_id=root',
    'to_id=leaf&relation=uses&direction=in',
    'id=root&relation=owns&direction=both',
  ]) {
    expect([query, await idsOf(await traverse(query))]).toEqual([query, middle])
  }
  // The second step starts from every record that the first one found
  expect(await idsOf(await traverse('from_id=root&relation=owns,uses'))).toEqual(['leaf'])

  const withMetadata = await traverse('from_id=root&relation=owns&includeMetadata=true')
  expect(await withMetadata.json()).toContainEqual(
    expect.objectContaining({ id: middle.at(-1), $rel: { i: MANY - 1 } })
  )

  const filter = (filter?: Row) =>
    doJSON(stub, '/traverse/filter', { from_id: 'root', relation: 'owns', filter })
  expect(await idsOf(await filter())).toEqual(middle)
  expect(await idsOf(await filter({ i: { $gte: 20 } }))).toEqual(middle.slice(20))
})

it('refuses a direction that it does not know', async () => {
  const stub = getStub()
  for (const id of ['a', 'b']) await insertData(stub, { id, type: 'Node', data: {} })
  await insertRel(stub, { from_id: 'a', relation: 'knows', to_id: 'b' })
  for (const direction of ['sideways', 'IN', 'incoming', '']) {
    for (const end of ['from_id=a', 'to_id=b', 'id=a']) {
      const response = await doRequest(
        stub,
        `/traverse?${end}&relation=knows&direction=${direction}`
      )
      const body = (await response.json()) as Row
      expect([direction, end, response.status, body['error']]).toEqual([
        direction,
        end,
        400,
        expect.stringContaining('direction'),
      ])
    }
  }
})
