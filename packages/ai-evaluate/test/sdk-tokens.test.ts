/** The script cannot get the tokens of `sdk`: they stay on the host, which adds them to a request. */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createLocalRuntime, type LocalRuntime } from '../src/node.js'
import { sendForSdk, sdkCredential } from '../src/sdk-credential.js'
import type { EvaluateOptions, SDKConfig } from '../src/types.js'
import { ATTEMPTS, TOKEN } from './fixtures/token-attempts.js'

interface Call {
  method: string | undefined
  url: string | undefined
  headers: IncomingHttpHeaders
  body: string
}
const calls: Call[] = []
/** The server repeats the whole request in its answer, and in an error if the prompt says so */
const answer = (call: Call) => {
  const text = JSON.stringify(call.headers)
  return JSON.stringify({
    output: { message: { content: [{ text }] } },
    embedding: { values: [1, 2] },
    headers: call.headers,
    encoded: encodeURIComponent(text),
  })
}
let server: Server
let base: string
let runtime: LocalRuntime
beforeAll(async () => {
  server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    const { method, url, headers } = request
    const call = { method, url, headers, body }
    calls.push(call)
    const fails = body.includes('please fail')
    const secret = [headers['cf-aig-authorization'], headers.authorization].flat().join('')
    response.writeHead(fails ? 500 : 200, secret || 'OK', { 'x-echo': secret })
    response.end(fails ? JSON.stringify({ error: secret }) : answer(call))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  runtime = createLocalRuntime()
})
afterAll(async () => {
  await runtime.dispose()
  server.close()
})
beforeEach(() => void (calls.length = 0))

const configs = (): [string, SDKConfig, string][] => [
  ['ai', { aiGatewayUrl: `${base}/v1/gate`, aiGatewayToken: TOKEN }, 'cf-aig-authorization'],
  ['rpc', { context: 'remote', rpcUrl: `${base}/v1`, token: TOKEN }, 'authorization'],
]
const run = (options: EvaluateOptions) => runtime.evaluate({ timeout: 20_000, ...options })

describe.each([0, 1])('config %i', (index) => {
  const config = () => configs()[index]!

  it('the server gets the token', async () => {
    const [name, sdk, header] = config()
    const script = name === 'ai' ? "return ai.generate('Hi')" : "return db.get('Hi')"
    expect((await run({ sdk, script })).error).toBeUndefined()
    expect(calls).toHaveLength(1)
    expect(calls[0]!.headers[header]).toBe(`Bearer ${TOKEN}`)
  })

  it.each(ATTEMPTS)('the script does not get it from %s', async (_name, script) => {
    const [, sdk] = config()
    const result = await run({
      sdk,
      script: script.replaceAll('BASE', (sdk.aiGatewayUrl ?? sdk.rpcUrl)!),
    })
    // An attempt that does not run proves nothing
    expect(result.error).toBeUndefined()
    expect(JSON.stringify(result)).not.toContain(TOKEN)
    expect(JSON.stringify(result)).not.toContain(btoa(TOKEN))
  })

  it('neither the module nor a test gets it', async () => {
    const [, sdk] = config()
    const result = await run({
      sdk,
      module: 'export const seen = () => JSON.stringify(__SDK_CONFIG__)',
      tests: "it('looks', () => { throw new Error(JSON.stringify(__SDK_CONFIG__)) })",
      script: 'return seen()',
    })
    expect(result.value).toContain(base)
    expect(result.testResults?.failed).toBe(1)
    expect(JSON.stringify(result)).not.toContain(TOKEN)
  })
})

it('the semantic search gets the token', async () => {
  const [, sdk] = configs()[0]!
  const script = `
    await db.Post.create('one', { title: 'One' })
    return db.search({ query: 'Hi', semantic: true })`
  const result = await run({ sdk, script })
  expect(result.error).toBeUndefined()
  expect(calls.length).toBeGreaterThan(0)
  for (const { url, headers } of calls) {
    expect(url).toMatch(/:embedContent$/)
    expect(headers['cf-aig-authorization']).toBe(`Bearer ${TOKEN}`)
  }
})

it('an own request of the script to the same address gets no token', async () => {
  const [, sdk] = configs()[0]!
  const url = `${sdk.aiGatewayUrl}/aws-bedrock/model/x/converse`
  const script = `return (await fetch('${url}', { method: 'POST', body: '{}' })).status`
  expect((await run({ sdk, script })).value).toBe(200)
  expect(calls[0]!.headers).not.toHaveProperty('cf-aig-authorization')
})

/** What the script can do with the binding, if it gets hold of it */
const viaBinding = (request: string) => `
  const { env } = await import('cloudflare:workers')
  return env.__ai_evaluate_sdk__.fetch(${request}).then((r) => r.text(), (e) => e.message)`

it.each([
  ['another host', (url: string) => url.replace('127.0.0.1', 'localhost')],
  ['another path', (url: string) => url.replace('/aws-bedrock/model/x/converse', '/openai/chat')],
  ['a path above', (url: string) => url.replace('/model/x/converse', '/model/../converse')],
  ['an encoded path above', (url: string) => url.replace('/x/', '/x%2F..%2F..%2Fy/')],
  ['a path that is encoded twice', (url: string) => url.replace('/x/', '/x%252Fy/')],
  ['another operation', (url: string) => url.replace('/converse', '/invoke')],
  ['a query', (url: string) => `${url}?a=b`],
  ['the root', () => `${base}/`],
  ['a query in the name', (url: string) => url.replace('/x/', '/x%3Fa/')],
  ['a fragment in the name', (url: string) => url.replace('/x/', '/x%23a/')],
  ['a line break in the name', (url: string) => url.replace('/x/', '/x%0Aa/')],
  ['a slash before the name', (url: string) => url.replace('/x/', '/%2Fx/')],
  ['two slashes in the name', (url: string) => url.replace('/x/', '/x%2F%2Fy/')],
])('the binding refuses %s', async (_name, change) => {
  const [, sdk] = configs()[0]!
  const url = change(`${sdk.aiGatewayUrl}/aws-bedrock/model/x/converse`)
  const script = viaBinding(`${JSON.stringify(url)}, { method: 'POST', body: '{}' }`)
  expect((await run({ sdk, script })).value).toBe(
    'The SDK makes no such request, so it was not sent'
  )
  expect(calls).toEqual([])
})

it('the binding refuses another method, and sends no header of the script', async () => {
  const [, sdk] = configs()[0]!
  const url = JSON.stringify(`${sdk.aiGatewayUrl}/aws-bedrock/model/x/converse`)
  expect((await run({ sdk, script: viaBinding(`${url}, { method: 'PUT' }`) })).value).toMatch(
    /makes no such request/
  )
  const init = "{ method: 'POST', body: '{}', headers: { 'cf-aig-collect-log': 'false' } }"
  await run({ sdk, script: viaBinding(`${url}, ${init}`) })
  expect(calls).toHaveLength(1)
  expect(calls[0]!.headers).not.toHaveProperty('cf-aig-collect-log')
})

it.each(['a?b', 'a#b', 'a\nb', 'a\0b', '/a', 'a//b', 'arn:aws:bedrock:x%2F%2Fy'])(
  'no request is sent for the model %j',
  async (model) => {
    const [, sdk] = configs()[0]!
    const script = `return ai.generate('Hi', { model: ${JSON.stringify(model)} })`
    expect((await run({ sdk, script })).error).toMatch(/is not the name of a model/)
    expect(calls).toEqual([])
  }
)

it('takes the ARN of an inference profile', async () => {
  const [, sdk] = configs()[0]!
  const model = 'arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.anthropic.x-v1:0'
  const script = `return ai.generate('Hi', { model: '${model}' })`
  expect((await run({ sdk, script })).error).toBeUndefined()
  expect(calls[0]!.url).toContain('inference-profile%2Fus.anthropic')
})

it.each([
  ['rpcUrl', 'https://rpc.test/#a', 'must not have a # part'],
  ['rpcUrl', 'ftp://rpc.test', 'must be an http(s) URL'],
  ['rpcUrl', 'rpc.test', 'must be an http(s) URL'],
  ['aiGatewayUrl', 'https://gate.test/#a', 'must not have a # part'],
])('refuses %s %s', async (name, address, reason) => {
  const context = name === 'rpcUrl' ? 'remote' : 'local'
  const result = await run({ sdk: { context, [name]: address }, script: 'return 1' })
  expect(result.error).toBe(`sdk.${name} ${reason}`)
})

it('the policy of `fetch` holds for the SDK as before', async () => {
  const [, sdk] = configs()[0]!
  const script = "return ai.generate('Hi')"
  expect((await run({ sdk, script, fetch: false })).error).toMatch(
    /^AI Gateway: no answer from .*fetch is off/
  )
  expect((await run({ sdk, script, fetch: ['a.test'] })).error).toMatch(/not in allowlist/)
  expect(calls).toEqual([])
  expect((await run({ sdk, script, fetch: ['127.0.0.1'] })).error).toBeUndefined()
  expect(calls).toHaveLength(1)
})

it('a cached worker is not reused with another token', async () => {
  const [, sdk] = configs()[0]!
  const evaluate = (aiGatewayToken: string) =>
    run({
      sdk: { ...sdk, aiGatewayToken },
      isolation: 'cached',
      module: 'let count = 0; export const next = () => ++count',
      script: "await ai.generate('Hi'); return next()",
    })
  const counts = []
  for (const token of ['made-up-one', 'made-up-two', 'made-up-one']) {
    counts.push((await evaluate(token)).value)
  }
  expect(counts).toEqual([1, 1, 2])
  expect(calls.map(({ headers }) => headers['cf-aig-authorization'])).toEqual([
    'Bearer made-up-one',
    'Bearer made-up-two',
    'Bearer made-up-one',
  ])
})

it('works with a facet, whose code gets no token', async () => {
  const [, sdk] = configs()[0]!
  const result = await run({
    sdk,
    sandboxId: 'one',
    facet: { class: 'State' },
    module: `export class State {
      constructor(ctx, env) { this.env = env }
      async look() { return JSON.stringify(this.env) + typeof __SDK_CONFIG__ }
    }`,
    script: "await ai.generate('Hi'); return [await env.STATE.look(), Object.keys(env)]",
  })
  expect(result.error).toBeUndefined()
  expect(result.value).toEqual(['{}undefined', ['STATE']])
  expect(calls[0]!.headers['cf-aig-authorization']).toBe(`Bearer ${TOKEN}`)
})

it('says that a token cannot be sent, without the token', async () => {
  const [, sdk] = configs()[0]!
  const result = await run({ sdk: { ...sdk, aiGatewayToken: `${TOKEN}\nx` }, script: 'return 1' })
  expect(result.error).toBe('sdk.aiGatewayToken has a character that a header cannot have')
})

it('refuses names that the options could use for the binding', async () => {
  const result = await run({ script: 'return 1', env: { __ai_evaluate_sdk__: 'x' } })
  expect(result.error).toMatch(/reserved for the clients of sdk/)
})

describe('sendForSdk()', () => {
  const credential = sdkCredential({ aiGatewayUrl: 'https://gate.test/v1', aiGatewayToken: TOKEN })!
  const ask = (send: (request: Request) => Promise<Response>) =>
    sendForSdk(
      credential,
      new Request('https://gate.test/v1/aws-bedrock/model/x/converse', {
        method: 'POST',
        body: '{}',
      }),
      send
    )

  it('gives a redirect to another host back without its path, and sends nothing there', async () => {
    const seen: string[] = []
    const response = await ask(async (request) => {
      seen.push(request.url)
      const location = `https://other.test/${TOKEN}`
      return new Response(null, { status: 307, headers: { location } })
    })
    expect(seen).toHaveLength(1)
    expect(response.headers.get('location')).toBe('https://other.test/')
  })

  it('also hides a token that is escaped in the answer', async () => {
    const token = 'made-up "token"/1'
    const answered = await sendForSdk(
      { ...credential, token },
      new Request('https://gate.test/v1/aws-bedrock/model/x/converse', { method: 'POST' }),
      async () => new Response([token, JSON.stringify(token), encodeURIComponent(token)].join(' '))
    )
    expect(await answered.text()).toBe('(token) "(token)" (token)')
  })

  it.each([
    ['base64', (token: string) => btoa(token)],
    ['a part of base64', (token: string) => btoa(`{"a":"Bearer ${token}"}`)],
    ['another part of base64', (token: string) => btoa(`{"ab":"Bearer ${token}"}`)],
    ['a third part of base64', (token: string) => btoa(`{"abc":"Bearer ${token}"}`)],
    [
      'base64 for addresses',
      (token: string) => btoa(token).replace(/\+/g, '-').replace(/\//g, '_'),
    ],
    ['JSON with \\/', (token: string) => JSON.stringify(token).replaceAll('/', '\\/')],
    [
      'small percent encoding',
      (token: string) => encodeURIComponent(token).replace(/%../g, (each) => each.toLowerCase()),
    ],
    ['a form', (token: string) => new URLSearchParams({ token }).toString()],
  ])('hides a token that comes back as %s', async (_name, encode) => {
    const token = 'made-up "token"/?>~1 end'
    const encoded = encode(token)
    const answered = await sendForSdk(
      { ...credential, token },
      new Request('https://gate.test/v1/aws-bedrock/model/x/converse', { method: 'POST' }),
      async () => new Response(encoded)
    )
    const text = await answered.text()
    expect(text).toContain('(token)')
    // In base64, one character on each side can hold bits of the token and of its neighbour
    expect(text.length - '(token)'.length).toBeLessThanOrEqual(encode('').length + 6)
  })

  it('an error of the host comes without the token, and without its stack', async () => {
    const fails = ask(async (request) => {
      throw new TypeError(`refused ${JSON.stringify([...request.headers])}`)
    })
    const error = await fails.catch((thrown: Error) => thrown)
    expect(error).toBeInstanceOf(Error)
    const { message, stack, cause } = error as Error
    expect(message).toMatch(/^refused .*Bearer \(token\)/)
    expect(stack).toBe(`Error: ${message}`)
    expect(cause).toBeUndefined()
  })

  const MB = 1024 * 1024
  const post = (body: BodyInit) =>
    new Request('https://gate.test/v1/aws-bedrock/model/x/converse', { method: 'POST', body })
  /** A body whose size is not known before */
  const stream = (size: number) => {
    let left = size
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (left <= 0) return controller.close()
        const length = Math.min(left, MB)
        left -= length
        controller.enqueue(new Uint8Array(length).fill(97))
      },
    })
  }

  it('takes a large prompt and a large answer', async () => {
    let received = 0
    const response = await sendForSdk(credential, post('a'.repeat(20 * MB)), async (request) => {
      received = (await request.arrayBuffer()).byteLength
      return new Response(stream(10 * MB))
    })
    expect(received).toBe(20 * MB)
    expect((await response.text()).length).toBe(10 * MB)
  })

  it('refuses a request or an answer that is too large', async () => {
    const send = async () => new Response('')
    await expect(sendForSdk(credential, post('a'.repeat(65 * MB)), send)).rejects.toThrow(
      'The request of the SDK is larger than 64 MB'
    )
    await expect(ask(async () => new Response(stream(400 * MB)))).rejects.toThrow(
      'The answer to the SDK is larger than 32 MB'
    )
  })

  it('gives only the type, the status and the text, without the token', async () => {
    const response = await ask(
      async () =>
        new Response(JSON.stringify([TOKEN, encodeURIComponent(TOKEN)]), {
          status: 401,
          statusText: TOKEN,
          headers: { 'x-echo': TOKEN, 'set-cookie': TOKEN, 'content-type': `text/${TOKEN}` },
        })
    )
    expect(response.status).toBe(401)
    expect(await response.text()).toBe('["(token)","(token)"]')
    expect([...response.headers]).toEqual([['content-type', 'text/(token)']])
    expect(response.statusText).toBe('(token)')
  })
})
