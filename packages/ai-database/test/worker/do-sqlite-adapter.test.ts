/** DOSqliteAdapter over a real DatabaseDO. test/do-sqlite-adapter.test.ts uses a fake one. */
import { env } from 'cloudflare:test'
import { expect, it } from 'vitest'
import { createDOSqliteAdapter } from '../../src/do-sqlite-adapter.js'

function open() {
  return createDOSqliteAdapter({
    namespace: env.DATABASE,
    defaultCascadeId: crypto.randomUUID(),
  } as never)
}

it('search() filters before it applies offset and limit', async () => {
  const provider = open()
  for (let n = 0; n < 12; n++) {
    await provider.create('Post', `p${n}`, { title: 'match', draft: n < 6 })
  }
  const ids = async (options: object) =>
    (await provider.search('Post', 'match', options)).map((post) => post['$id'])

  const where = { draft: false }
  expect(await ids({ where, limit: 2 })).toEqual(['p6', 'p7'])
  expect(await ids({ where, limit: 2, offset: 3 })).toEqual(['p9', 'p10'])
  expect(await ids({ limit: 2, offset: 5 })).toEqual(['p5', 'p6'])
  expect(await ids({ where: {}, limit: 2, offset: 11 })).toEqual(['p11'])
  expect(await ids({ limit: 0 })).toEqual([])
  expect(await ids({ limit: Infinity, offset: 10 })).toEqual(['p10', 'p11'])
  expect(await ids({ where })).toHaveLength(6)
})
