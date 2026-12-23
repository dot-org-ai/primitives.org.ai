/** What the services require of every request today, by their documentation */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createGitHubProvider } from '../../src/providers/development/github.js'
import { createShopifyProvider } from '../../src/providers/ecommerce/shopify.js'
import { createResendProvider } from '../../src/providers/email/resend.js'
import { createSlackProvider } from '../../src/providers/messaging/slack.js'

const realFetch = globalThis.fetch
const fetch = vi.fn<(url: URL | string, init?: RequestInit) => Promise<Response>>()
beforeEach(() => {
  fetch.mockReset()
  fetch.mockImplementation(async () => Response.json({ ok: true, data: [] }))
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

it('Resend and GitHub get a user agent, without which they refuse a request', async () => {
  const resend = createResendProvider({ apiKey: 'test' })
  await resend.initialize({ apiKey: 'test' })
  await resend.healthCheck()
  await resend.send({ to: ['ann@acme.test'], from: 'bob@acme.test', subject: 'x', text: 'x' })
  await resend.listDomains!()
  const github = createGitHubProvider({ accessToken: 'test' })
  await github.initialize({ accessToken: 'test' })
  await github.healthCheck()
  await github.getRepo('acme', 'saw').catch(() => null)
  expect(fetch).toHaveBeenCalledTimes(5)
  for (const [, init] of fetch.mock.calls) {
    expect(new Headers(init!.headers).get('user-agent')).toBe('digital-tools')
  }
})

it('Shopify is asked for a version that it still serves', async () => {
  const config = { shopDomain: 'acme.myshopify.com', accessToken: 'test' }
  const provider = createShopifyProvider(config)
  await provider.initialize(config)
  await provider.healthCheck()
  expect(String(fetch.mock.calls[0]![0])).toBe(
    'https://acme.myshopify.com/admin/api/2026-10/shop.json'
  )
})

it('Slack gets a form where it ignores JSON', async () => {
  const provider = createSlackProvider({ accessToken: 'test' })
  await provider.initialize({ accessToken: 'test' })
  fetch.mockImplementation(async () => Response.json({ ok: false, error: 'x' }))
  const last = () => {
    const [url, init] = fetch.mock.lastCall!
    const type = new Headers(init!.headers).get('content-type')
    return [String(url).split('/').at(-1), type, String(init!.body)]
  }
  const form = 'application/x-www-form-urlencoded'
  await provider.getMember!('U1')
  expect(last()).toEqual(['users.info', form, 'user=U1'])
  await provider.getChannel('C1')
  expect(last()).toEqual(['conversations.info', form, 'channel=C1'])
  await provider.getPresence!('U1')
  expect(last()).toEqual(['users.getPresence', form, 'user=U1'])
  await provider.searchMessages!('a & b', { limit: 5 })
  expect(last()[1]).toBe(form)
  expect(Object.fromEntries(new URLSearchParams(last()[2]))).toMatchObject({
    query: 'a & b',
    count: '5',
  })
  await provider.listChannels({ limit: 5 })
  expect(last().slice(0, 2)).toEqual(['conversations.list', form])
  await provider.listMembers!({ limit: 5 })
  expect(last().slice(0, 2)).toEqual(['users.list', form])
  await provider.listMembers!({ limit: 5, channel: 'C1' })
  expect(last().slice(0, 2)).toEqual(['conversations.members', form])
  await provider.send({ channel: 'C1', text: 'x' })
  expect(last()[1]).toMatch('application/json')
})
