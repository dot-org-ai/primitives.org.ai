/** Which key reaches which host. The keys are made up, and `fetch` is a stub. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCalComProvider } from '../src/providers/calendar/cal-com.js'
import { createShopifyProvider } from '../src/providers/ecommerce/shopify.js'
import { builtinProviders } from '../src/providers/index.js'
import { createMailchimpProvider } from '../src/providers/marketing/mailchimp.js'
import { createZendeskProvider } from '../src/providers/support/zendesk.js'
import { createTeamsProvider } from '../src/providers/video-conferencing/teams.js'

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>()
const hosts = () => [...new Set(fetchMock.mock.calls.map(([url]) => new URL(url).host))]

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () => Response.json({}))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

/** The host that each provider asks with its credentials */
const HOSTS: Record<string, string[]> = {
  'analytics.mixpanel': ['api.mixpanel.com'],
  'calendar.cal-com': ['api.cal.com'],
  'calendar.google-calendar': ['www.googleapis.com'],
  'crm.hubspot': ['api.hubapi.com'],
  'development.github': ['api.github.com'],
  'ecommerce.shopify': ['made-up.myshopify.com'],
  'email.resend': ['api.resend.com'],
  'email.sendgrid': ['api.sendgrid.com'],
  'finance.stripe': ['api.stripe.com'],
  'forms.typeform': ['api.typeform.com'],
  'knowledge.notion': ['api.notion.com'],
  'marketing.mailchimp': ['made-up.api.mailchimp.com'],
  'media.cloudinary': ['api.cloudinary.com'],
  'messaging.slack': ['slack.com'],
  'messaging.twilio-sms': ['api.twilio.com'],
  'meeting.google-meet': ['www.googleapis.com'],
  'meeting.jitsi': ['meet.jit.si'],
  'meeting.teams': ['graph.microsoft.com'],
  'project-management.linear': ['api.linear.app'],
  'spreadsheet.google-sheets': ['www.googleapis.com'],
  'spreadsheet.xlsx': [],
  'storage.s3': ['made-up.s3.made-up.amazonaws.com'],
  'support.zendesk': ['made-up.zendesk.com'],
  'tasks.todoist': ['api.todoist.com'],
  'video-conferencing.zoom': ['zoom.us', 'api.zoom.us'],
}

it('each provider asks only its own host', async () => {
  const asked: Record<string, string[]> = {}
  for (const { info, factory } of builtinProviders) {
    fetchMock.mockClear()
    // Zendesk takes this or an API key, so it requires neither
    const names = [
      ...info.requiredConfig,
      ...(info.id === 'support.zendesk' ? ['accessToken'] : []),
    ]
    const config = Object.fromEntries(names.map((name) => [name, 'made-up']))
    const provider = await factory(config)
    await provider.initialize(config)
    await provider.healthCheck()
    asked[info.id] = hosts()
  }
  expect(asked).toEqual(HOSTS)
})

describe('Teams', () => {
  const teams = async () => {
    const provider = createTeamsProvider({})
    await provider.initialize({ accessToken: 'made-up-token', userId: 'me' })
    return provider
  }

  it.each([
    'https://evil.test/v1.0/me',
    'http://graph.microsoft.com/v1.0/me',
    'https://graph.microsoft.com.evil.test/v1.0/me',
    'https://graph.microsoft.com@evil.test/v1.0/me',
    '.evil.test/me',
  ])('sends its token to no other host for the cursor %s', async (cursor) => {
    const provider = await teams()
    fetchMock.mockClear()
    await expect(provider.listMeetings({ cursor })).rejects.toThrow('cursor')
    expect(hosts().filter((host) => host !== 'graph.microsoft.com')).toEqual([])
  })

  it('follows the cursor that Graph gave', async () => {
    const next = 'https://graph.microsoft.com/v1.0/users/me/onlineMeetings?$skiptoken=1'
    fetchMock.mockImplementation(async () =>
      Response.json({ id: 'me', value: [], '@odata.nextLink': next })
    )
    const provider = await teams()
    const { nextCursor } = await provider.listMeetings()
    await provider.listMeetings({ cursor: nextCursor! })
    expect(fetchMock.mock.lastCall![0]).toBe(next)
  })
})

describe('a host made from the config', () => {
  it.each([
    ['Shopify', 'shop.myshopify.com.evil.test', 'shopDomain', createShopifyProvider],
    ['Shopify', 'evil.test/.myshopify.com', 'shopDomain', createShopifyProvider],
    ['Zendesk', 'evil.test/', 'subdomain', createZendeskProvider],
    ['Mailchimp', 'evil.test#', 'serverPrefix', createMailchimpProvider],
  ])('%s refuses %s', async (_, value, field, create) => {
    const config = { accessToken: 'made-up', apiKey: 'made-up', email: 'a@example.com' }
    await expect(create({}).initialize({ ...config, [field]: value })).rejects.toThrow(field)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['shop', 'shop.myshopify.com', 'Shop.myshopify.com'])(
    'Shopify accepts %s',
    async (shopDomain) => {
      const provider = createShopifyProvider({})
      await provider.initialize({ shopDomain, accessToken: 'made-up' })
      await provider.healthCheck()
      expect(hosts()).toEqual(['shop.myshopify.com'])
    }
  )
})

// fetch() would send X-Shopify-Access-Token on to the other host
describe('a redirect of Shopify', () => {
  type Shopify = ReturnType<typeof createShopifyProvider>

  async function redirected(location: string, status = 301): Promise<Shopify> {
    fetchMock.mockImplementation(async (_, init) =>
      init?.redirect === 'manual' && fetchMock.mock.calls.length === 1
        ? new Response(null, { status, headers: { location } })
        : Response.json({ product: { id: 1, title: 'followed' } })
    )
    const provider = createShopifyProvider({})
    await provider.initialize({ shopDomain: 'old', accessToken: 'made-up' })
    return provider
  }

  // Also the calls that answer null for a missing record, or false for an error
  it.each<[string, (shop: Shopify) => Promise<unknown>]>([
    ['createProduct', (shop) => shop.createProduct({ title: 'a', price: 1 })],
    ['getProduct', (shop) => shop.getProduct('1')],
    ['deleteProduct', (shop) => shop.deleteProduct('1')],
    ['listProducts', (shop) => shop.listProducts()],
    ['getOrder', (shop) => shop.getOrder('1')],
    ['getEcommerceCustomer', (shop) => shop.getEcommerceCustomer('1')],
    ['updateInventory', (shop) => shop.updateInventory!('1', '2', 3)],
  ])('to a renamed shop stops %s with its new host', async (_, call) => {
    const shop = await redirected('https://new.myshopify.com/admin/x.json')
    await expect(call(shop)).rejects.toThrow(/shopDomain.*new\.myshopify\.com/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('makes the shop unhealthy, with its new host', async () => {
    const shop = await redirected('https://new.myshopify.com/admin/x.json')
    const { healthy, message } = await shop.healthCheck()
    expect(healthy).toBe(false)
    expect(message).toContain('new.myshopify.com')
  })

  it('to a host that is not of Shopify asks for the permanent name', async () => {
    const shop = await redirected('https://www.example.com/')
    await expect(shop.getProduct('1')).rejects.toThrow(/www\.example\.com.*permanent/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('to http on the same host is not blamed on shopDomain', async () => {
    const shop = await redirected('http://old.myshopify.com/admin/x.json')
    const error: Error = await shop.getProduct('1').then(
      () => expect.fail('It was followed'),
      (error) => error
    )
    expect(error.message).toContain('to http://old.myshopify.com')
    expect(error.message).not.toMatch(/set shopDomain/i)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    [303, 'GET'],
    [307, 'POST'],
  ])('with status %i on the same host is followed with %s', async (status, method) => {
    const shop = await redirected('/admin/other.json', status)
    await shop.createProduct({ title: 'a', price: 1 })
    const [url, init] = fetchMock.mock.calls[1]!
    expect(url).toBe('https://old.myshopify.com/admin/other.json')
    expect(init?.method).toBe(method)
    expect(init?.body !== undefined).toBe(method === 'POST')
    expect(new Headers(init?.headers).get('x-shopify-access-token')).toBe('made-up')
  })
})

// Cal.com's API v2 takes the key in a header, which an error of fetch() can quote
describe('Cal.com', () => {
  const apiKey = 'made-up/key+1'

  it.each([
    [
      'an error of fetch()',
      async (_url: string, init?: RequestInit) => {
        throw new TypeError(`Bad header ${new Headers(init?.headers).get('authorization')}`)
      },
    ],
    [
      'an answer that repeats the key',
      async () => Response.json({ message: `No such key: ${apiKey}` }, { status: 401 }),
    ],
  ])('leaves the key out of the message for %s', async (_, answer) => {
    fetchMock.mockImplementation(answer)
    const provider = createCalComProvider({})
    await provider.initialize({ apiKey })
    const { healthy, message } = await provider.healthCheck()
    expect(healthy).toBe(false)
    expect(message).toMatch(/^(Bad header Bearer|Cal\.com: No such key)/)
    expect(message).not.toContain(apiKey)
    expect(message).not.toContain(encodeURIComponent(apiKey))
  })
})
