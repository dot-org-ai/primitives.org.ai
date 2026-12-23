/** What the services require of every request today, by their documentation */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createHubSpotProvider } from '../../src/providers/crm/hubspot.js'
import { createGitHubProvider } from '../../src/providers/development/github.js'
import { createShopifyProvider } from '../../src/providers/ecommerce/shopify.js'
import { createResendProvider } from '../../src/providers/email/resend.js'
import { createStripeProvider } from '../../src/providers/finance/stripe.js'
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
  await provider.getMember!('U1').catch(() => null)
  expect(last()).toEqual(['users.info', form, 'user=U1'])
  await provider.getChannel('C1').catch(() => null)
  expect(last()).toEqual(['conversations.info', form, 'channel=C1'])
  await provider.getPresence!('U1').catch(() => null)
  expect(last()).toEqual(['users.getPresence', form, 'user=U1'])
  await provider.searchMessages!('a & b', { limit: 5 }).catch(() => null)
  expect(last()[1]).toBe(form)
  expect(Object.fromEntries(new URLSearchParams(last()[2]))).toMatchObject({
    query: 'a & b',
    count: '5',
  })
  await provider.listChannels({ limit: 5 }).catch(() => null)
  expect(last().slice(0, 2)).toEqual(['conversations.list', form])
  await provider.listMembers!({ limit: 5 }).catch(() => null)
  expect(last().slice(0, 2)).toEqual(['users.list', form])
  await provider.listMembers!({ limit: 5, channel: 'C1' }).catch(() => null)
  expect(last().slice(0, 2)).toEqual(['conversations.members', form])
  await provider.send({ channel: 'C1', text: 'x' })
  expect(last()[1]).toMatch('application/json')
})

it('Stripe gets the version that the provider is written for, and what that version needs', async () => {
  const stripe = createStripeProvider({ apiKey: 'sk_test_1' })
  await stripe.initialize({ apiKey: 'sk_test_1' })
  const calls: [path: string, version: string | null, body: URLSearchParams][] = []
  fetch.mockImplementation(async (url, init) => {
    const version = new Headers(init?.headers).get('Stripe-Version')
    calls.push([
      new URL(String(url)).pathname,
      version,
      new URLSearchParams(String(init?.body ?? '')),
    ])
    return Response.json({ id: 'x', currency: 'eur', created: 1 })
  })
  const bodyOf = (path: string) => calls.find(([called]) => called === path)![2]

  // Only an invoice that is sent to the customer can have a date on which it is due
  const lineItems = [{ description: 'Saw', quantity: 1, unitPrice: 5 }]
  const dueDate = new Date('2027-01-01T00:00:00Z')
  await stripe.createInvoice({ customerId: 'c', currency: 'eur', lineItems, dueDate })
  expect(bodyOf('/v1/invoices').get('collection_method')).toBe('send_invoice')
  expect(bodyOf('/v1/invoices').get('due_date')).toBe(String(dueDate.getTime() / 1000))
  await stripe.updateInvoice('x', { dueDate })
  expect(calls.at(-1)![2].get('collection_method')).toBe('send_invoice')
  await stripe.updateInvoice('x', { memo: 'Thanks' })
  expect(calls.at(-1)![2].get('collection_method')).toBeNull()

  // A method that sends the customer to another page would need a URL to come back to
  await stripe.createPayment({ amount: 5, currency: 'eur', paymentMethod: 'pm_1' })
  const payment = bodyOf('/v1/payment_intents')
  expect(payment.get('automatic_payment_methods[enabled]')).toBe('true')
  expect(payment.get('automatic_payment_methods[allow_redirects]')).toBe('never')

  await stripe.getCustomer('c')
  expect(new Set(calls.map(([, version]) => version))).toEqual(new Set(['2025-02-24.acacia']))
})

it('HubSpot takes no activity of a type that nobody gave, and names none', async () => {
  const hubspot = createHubSpotProvider({ accessToken: 'test' })
  await hubspot.initialize({ accessToken: 'test' })
  fetch.mockImplementation(async () => Response.json({ id: '1', properties: {} }))
  for (const type of [undefined, 'lunch']) {
    const activity = { type: type as 'note', subject: 'Hi' }
    await expect(hubspot.logActivity!('c', activity)).rejects.toThrow('type')
  }
  expect(fetch).not.toHaveBeenCalled()
  const logged = await hubspot.logActivity!('c', { type: 'note', subject: 'Hi' })
  expect(logged).not.toHaveProperty('type')
})
