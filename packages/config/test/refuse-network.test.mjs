// packages/digital-workers/test/refuse-network.test.ts tests the guard in workerd, this in Node.js
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { refuseNetwork } from '../testing/refuse-network.ts'

test('a redirect of a local server is followed on this machine only', async (t) => {
  const asked = []
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const part of request) body += part
    asked.push(`${request.method} ${request.url} ${body}`)
    const to = { '/away': 'https://model.example/v1?key=secret', '/a': '/b' }[request.url]
    response.writeHead(to ? 307 : 200, to && { Location: to }).end('local')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const realFetch = globalThis.fetch
  t.after(() => {
    globalThis.fetch = realFetch
    server.close()
  })
  let endTest
  refuseNetwork((check) => (endTest = check))

  const origin = `http://127.0.0.1:${server.address().port}`
  const post = { method: 'POST', body: 'x' }
  assert.equal(await (await fetch(`${origin}/a`, post)).text(), 'local')
  assert.deepEqual(asked, ['POST /a x', 'POST /b x'])
  endTest()

  await assert.rejects(fetch(`${origin}/away`), /This suite is offline/)
  assert.throws(endTest, /fetch\('https:\/\/model\.example\/v1'\)/)
})
