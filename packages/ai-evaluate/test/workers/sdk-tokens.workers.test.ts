/** The tokens of `sdk` stay on the host, with the real `worker_loaders` binding inside workerd. */
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { evaluate } from '../../src/evaluate.js'
import type { SDKConfig } from '../../src/types.js'
import { ATTEMPTS, TOKEN } from '../fixtures/token-attempts.js'

const calls: { url: string; headers: Record<string, string> }[] = []
/** Answers for the gateway, and repeats the request */
const outboundRpc = async (url: string, request: Request) => {
  const headers = Object.fromEntries(request.headers)
  calls.push({ url, headers })
  const text = JSON.stringify(headers)
  const fails = (await request.text()).includes('please fail')
  return fails
    ? new Response(text, { status: 500, headers })
    : Response.json({ output: { message: { content: [{ text }] } }, headers }, { headers })
}
beforeEach(() => void (calls.length = 0))

describe.each<[string, SDKConfig, string]>([
  [
    'ai',
    { aiGatewayUrl: 'https://gate.test/v1', aiGatewayToken: TOKEN },
    'https://gate.test/v1/aws-bedrock/model/anthropic.claude-opus-4-5-20251101-v1:0/converse',
  ],
  [
    'rpc',
    { context: 'remote', rpcUrl: 'https://gate.test/v1', token: TOKEN },
    'https://gate.test/v1/rpc',
  ],
])('%s', (name, sdk, address) => {
  it('the host gets the token', async () => {
    const script = name === 'ai' ? "return ai.generate('Hi')" : "return db.get('Hi')"
    const { error } = await evaluate({ sdk, script, outboundRpc, fetch: false }, env)
    expect(error).toBeUndefined()
    expect(calls.map(({ url }) => url)).toEqual([address])
    const { headers } = calls[0]!
    expect(headers[name === 'ai' ? 'cf-aig-authorization' : 'authorization']).toBe(
      `Bearer ${TOKEN}`
    )
  })

  it.each(ATTEMPTS)('the script does not get it from %s', async (_name, script) => {
    const result = await evaluate(
      {
        sdk,
        script: script.replaceAll('BASE', 'https://gate.test/v1'),
        outboundRpc,
        fetch: false,
        timeout: 20_000,
      },
      env
    )
    expect(result.error).toBeUndefined()
    expect(JSON.stringify(result)).not.toContain(TOKEN)
  })
})

it('an own request of the script gets no token', async () => {
  const sdk = { aiGatewayUrl: 'https://gate.test/v1', aiGatewayToken: TOKEN }
  const script = `return (await fetch('https://gate.test/v1/aws-bedrock/model/x/converse', { method: 'POST' })).status`
  expect((await evaluate({ sdk, script, outboundRpc }, env)).value).toBe(200)
  expect(JSON.stringify(calls)).not.toContain(TOKEN)
})
