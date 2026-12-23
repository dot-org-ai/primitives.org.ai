/** Runs the example API in workerd: what one anonymous caller sends must not reach another. */
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import example from '../../example/src/index.js'
import { servePackages, tarballUrl } from '../support/packages.js'

const post = async (body: object) => {
  const response = await example.fetch(
    new Request('https://eval.example.com/', { method: 'POST', body: JSON.stringify(body) }),
    { loader: env.loader! }
  )
  return { status: response.status, body: await response.text() }
}

describe('the example worker (workerd)', () => {
  const { requests } = servePackages()

  it("does not give an attacker the victim's env through a cached isolate", async () => {
    const victim = {
      script: 'return env',
      isolation: 'cached',
      env: { TOKEN: 'victim-secret' },
    }
    const attacker = { script: 'return env', isolation: 'cached' }

    expect((await post(victim)).status).toBe(400)
    const attack = await post(attacker)
    expect(attack.status).toBe(400)
    expect(attack.body).not.toContain('victim-secret')
  })

  it('keeps neither env nor module state between the same two requests', async () => {
    const request = {
      module: 'let calls = 0; export const count = () => ++calls',
      script: 'return { token: env.TOKEN ?? null, calls: count() }',
    }
    const first = await post({ ...request, env: { TOKEN: 'victim-secret' } })
    const second = await post(request)

    expect(JSON.parse(first.body).value).toEqual({ token: 'victim-secret', calls: 1 })
    expect(JSON.parse(second.body).value).toEqual({ token: null, calls: 1 })
  })

  it('neither requests a path as a version nor falls back to esm.sh for a syntax error', async () => {
    const path = await post({
      script: 'return 1',
      dependencies: { 'is-number': '7.0.0/evil.js?raw' },
    })
    expect(path).toMatchObject({ status: 400, body: expect.stringContaining('must be a version') })
    expect(requests).toEqual([])

    const mistake = await post({
      script: 'import n from "is-number"; const = n',
      dependencies: { 'is-number': '7.0.0' },
    })
    expect(mistake.status).toBe(400)
    expect(JSON.parse(mistake.body)).toMatchObject({
      error: expect.stringMatching(/^SyntaxError: /),
      logs: [],
    })
    expect(requests).toEqual([
      'https://registry.npmjs.org/is-number',
      tarballUrl('is-number', '7.0.0'),
    ])
  }, 60000)

  it('has no network access', async () => {
    const { status, body } = await post({
      script: 'return (await fetch("https://example.com")).status',
    })
    expect(status).toBe(400)
    expect(body).toMatch(/not permitted/)
  })
})
