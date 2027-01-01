/** The clients of the SDK in the sandbox send their token to no other host than the configured one. */
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createLocalRuntime, type LocalRuntime } from '../src/node.js'
import { generateSDKCode } from '../src/worker-template/sdk-generator.js'

interface Call {
  method: string | undefined
  url: string | undefined
  token: string | undefined
  body: string
}

/** What the configured host and the other one got */
const calls: Call[] = []
const otherCalls: Call[] = []
/** Where the configured host redirects a path that starts with /from, and how */
let redirect = { status: 307, location: '' }
let host: Server
let other: Server
let hostUrl: string
let otherUrl: string
let runtime: LocalRuntime

const readCall = async (request: IncomingMessage): Promise<Call> => {
  let body = ''
  for await (const chunk of request) body += chunk
  const { headers, method, url } = request
  const token = [headers['cf-aig-authorization'], headers.authorization].flat().find(Boolean)
  return { method, url, token, body }
}
const answer = JSON.stringify({
  output: { message: { content: [{ text: 'Hello' }] } },
  embedding: { values: [1, 2] },
})
const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

beforeAll(async () => {
  host = createServer(async (request, response) => {
    calls.push(await readCall(request))
    if (!request.url?.startsWith('/from')) return void response.end(answer)
    response.writeHead(redirect.status, { location: redirect.location }).end()
  })
  other = createServer(async (request, response) => {
    otherCalls.push(await readCall(request))
    response.end(answer)
  })
  hostUrl = await listen(host)
  otherUrl = await listen(other)
  runtime = createLocalRuntime()
})
afterAll(async () => {
  await runtime.dispose()
  host.close()
  other.close()
})
beforeEach(() => {
  calls.length = 0
  otherCalls.length = 0
})

const clients = [
  ['ai.generate()', "return ai.generate('Hi')", 'local'],
  ['ai.embed()', "return ai.embed('Hi')", 'local'],
  ['the RPC client', "return db.get('Hi')", 'remote'],
] as const

const run = (script: string, context: 'local' | 'remote') =>
  runtime.evaluate({
    script,
    sdk:
      context === 'local'
        ? { aiGatewayUrl: `${hostUrl}/from`, aiGatewayToken: 'made-up' }
        : { context, rpcUrl: `${hostUrl}/from`, token: 'made-up' },
  })

it.each(clients)('%s refuses a redirect to another host', async (_name, script, context) => {
  for (const status of [301, 302, 303, 307, 308]) {
    redirect = { status, location: `${otherUrl}/to` }
    const { success, error } = await run(script, context)
    expect(otherCalls).toEqual([])
    expect(success).toBe(false)
    expect(error).toBe(
      `${new URL(hostUrl).host} redirects to ${otherUrl}, which must not get the token. ` +
        `Set the final address as sdk.${context === 'local' ? 'aiGatewayUrl' : 'rpcUrl'}.`
    )
  }
})

it.each(clients)('%s follows a redirect on the same host', async (_name, script, context) => {
  redirect = { status: 307, location: '/to' }
  expect((await run(script, context)).error).toBeUndefined()
  expect(calls.map(({ method, token }) => [method, token])).toEqual([
    ['POST', 'Bearer made-up'],
    ['POST', 'Bearer made-up'],
  ])
  expect(calls[1]).toMatchObject({ url: '/to', body: calls[0]!.body })
})

it('goes on with a GET without a body where fetch() does', async () => {
  for (const status of [301, 302, 303]) {
    calls.length = 0
    redirect = { status, location: '/to' }
    expect((await run("return ai.generate('Hi')", 'local')).error).toBeUndefined()
    expect(calls[1]).toMatchObject({ method: 'GET', url: '/to', body: '' })
  }
})

it('ends when a host redirects in a circle', async () => {
  redirect = { status: 307, location: '/from' }
  const { error } = await run("return ai.generate('Hi')", 'local')
  expect(error).toContain(`${new URL(hostUrl).host} redirects too many times`)
  expect(calls).toHaveLength(6)
})

it.each([
  ['http://gateway.test/a', 'https://gateway.test/b', true],
  ['https://gateway.test/a', 'http://gateway.test/b', false],
  ['http://gateway.test/a', 'https://gateway.test:8443/b', false],
  ['https://gateway.test/a', 'https://gateway.test:8443/b', false],
  ['https://gateway.test/a', 'https://gateway.test.example/b', false],
  ['https://gateway.test/a', '//other.test/b', false],
])('from %s to %s: followed is %s', async (from, location, followed) => {
  for (const context of ['local', 'remote'] as const) {
    const code = generateSDKCode({ context })
    const start = code.indexOf('const __sameHostFetch__')
    const helper = code.slice(start, code.indexOf('\n};\n', start) + 4)
    const send = vi.fn(async (url: string) =>
      url === from ? new Response(null, { status: 307, headers: { location } }) : new Response('ok')
    )
    const make = new Function('fetch', `${helper}return __sameHostFetch__`)
    const result = make(send)(from, { method: 'POST', headers: {} }, 'aiGatewayUrl')
    if (followed) expect(await (await result).text()).toBe('ok')
    else await expect(result).rejects.toThrow('must not get the token')
    expect(send).toHaveBeenCalledTimes(followed ? 2 : 1)
  }
})
