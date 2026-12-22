/** Every route of DatabaseDO that stores a JSON body rejects prototype keys at any level. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { DatabaseService } from '../../src/worker.js'
import { doJSON, doRequest, getStub } from './test-helpers.js'

const hostile = ['__proto__', 'constructor', 'prototype'].flatMap((key) => [
  `{"${key}":{"admin":true}}`,
  `{"a":[{"b":{"${key}":{}}}]}`,
])

describe('DatabaseDO', () => {
  it('answers 400 and stores nothing', async () => {
    const stub = getStub()
    const send = (method: string, path: string, body: string) =>
      doRequest(stub, path, { method, body })
    for (const id of ['a', 'b']) await doJSON(stub, '/data', { id, type: 'User', data: {} })
    await doJSON(stub, '/rels', { from_id: 'a', relation: 'knows', to_id: 'b' })
    const state = async () => [
      await (await doRequest(stub, '/data')).json(),
      await (await doRequest(stub, '/rels')).json(),
      await (await doRequest(stub, '/events')).json(),
      await (await doRequest(stub, '/schema')).json(),
    ]
    const before = await state()

    for (const data of hostile) {
      for (const [method, path, body] of [
        ['POST', '/data', `{"type":"User","data":${data}}`],
        ['PATCH', '/data/a', `{"data":${data}}`],
        ['POST', '/rels', `{"from_id":"b","relation":"knows","to_id":"a","metadata":${data}}`],
        ['PATCH', '/rels', `{"from_id":"a","relation":"knows","to_id":"b","metadata":${data}}`],
        ['POST', '/events', `{"event":"User.updated","object":"User/a","data":${data}}`],
        ['POST', '/schema', data],
        ['POST', '/schema', JSON.stringify({ User: { extra: `string? = ${data}` } })],
      ] as const) {
        const response = await send(method, path, body)
        expect(response.status, `${method} ${path} ${body}`).toBe(400)
        expect(await response.json()).toEqual({
          error: expect.stringMatching(/key "\w+" (is not allowed|cannot hold)/),
        })
      }
    }
    expect(await state()).toEqual(before)
  })

  it('stores the words as values, and removes a field with such a name', async () => {
    const stub = getStub()
    const data = { role: 'constructor', keys: ['__proto__', 'prototype'], prototype: 'v2' }
    expect((await doJSON(stub, '/data', { id: 'a', type: 'constructor', data })).status).toBe(200)
    const patch = await doJSON(stub, '/data/a', { data: {}, remove: ['constructor'] }, 'PATCH')
    expect(await patch.json()).toMatchObject({ data })
  })
})

describe('DatabaseService over RPC', () => {
  it('rejects prototype keys that RPC delivers', async () => {
    const service = (SELF as unknown as Pick<DatabaseService, 'open'>).open()
    for (const key of ['constructor', 'prototype']) {
      const data = JSON.parse(`{"a":[{"${key}":{}}]}`)
      await expect((async () => service.create('User', data))()).rejects.toThrow('cannot hold')
    }
  })
})
