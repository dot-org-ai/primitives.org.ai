/** A provider neither sends nor returns a value that nobody gave, such as the address of a guest */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMixpanelProvider, createShopifyProvider } from '../src/providers/index.js'
import { createCalComProvider } from '../src/providers/calendar/cal-com.js'
import { createHubSpotProvider } from '../src/providers/crm/hubspot.js'
import { createStripeProvider } from '../src/providers/finance/stripe.js'
import { createGoogleMeetProvider } from '../src/providers/video-conferencing/google-meet.js'
import { createJitsiProvider } from '../src/providers/video-conferencing/jitsi.js'
import { createTeamsProvider } from '../src/providers/video-conferencing/teams.js'

const realFetch = globalThis.fetch
const fetch = vi.fn<(url: URL | string, init?: RequestInit) => Promise<Response>>()
beforeEach(() => {
  fetch.mockReset()
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})
const sent = () => JSON.parse(String(fetch.mock.calls[0]![1]!.body)) as unknown

const start = new Date('2026-01-02T03:00:00.000Z')
const end = new Date('2026-01-02T03:30:00.000Z')

it('Cal.com refuses a booking without any', async () => {
  const provider = createCalComProvider({ apiKey: 'test' })
  await provider.initialize({ apiKey: 'test' })
  for (const attendees of [undefined, [], ['']]) {
    const event = { summary: 'Call', start, end, ...(attendees && { attendees }) }
    await expect(provider.createEvent('1', event)).rejects.toThrow('attendees')
  }
  expect(fetch).not.toHaveBeenCalled()
})

it('Cal.com names no time zone for a calendar, because it gives none', async () => {
  const provider = createCalComProvider({ apiKey: 'test' })
  await provider.initialize({ apiKey: 'test' })
  const type = { id: 1, title: 'Intro', lengthInMinutes: 30 }
  fetch.mockImplementation(async (url) =>
    Response.json({ data: String(url).endsWith('/1') ? type : [type] })
  )
  const calendar = await provider.getCalendar('1')
  expect(calendar).toMatchObject({ id: '1', name: 'Intro' })
  expect(calendar).not.toHaveProperty('timeZone')
  expect((await provider.listCalendars()).items).toEqual([calendar])
})

it('Stripe makes no invoice in a currency that nobody named', async () => {
  const provider = createStripeProvider({ apiKey: 'sk_test_1' })
  await provider.initialize({ apiKey: 'sk_test_1' })
  const lineItems = [{ description: 'Saw', quantity: 1, unitPrice: 5 }]
  for (const currency of [undefined, '']) {
    const invoice = { customerId: 'c', lineItems, ...(currency !== undefined && { currency }) }
    await expect(provider.createInvoice(invoice)).rejects.toThrow('currency')
  }
  expect(fetch).not.toHaveBeenCalled()
})

it('Stripe names no payment method for a payment without one', async () => {
  const provider = createStripeProvider({ apiKey: 'sk_test_1' })
  await provider.initialize({ apiKey: 'sk_test_1' })
  const intent = { id: 'pi', amount: 500, currency: 'eur', status: 'succeeded', created: 1 }
  const read = async (payment_method: string | null) => {
    const found = { ...intent, payment_method }
    fetch.mockImplementation(async (url) =>
      Response.json(String(url).includes('/pi') ? found : { data: [found], has_more: false })
    )
    return [await provider.getPayment('pi'), (await provider.listPayments()).items[0]]
  }
  for (const payment of await read(null)) {
    expect(payment).toMatchObject({ id: 'pi', currency: 'eur' })
    expect(payment).not.toHaveProperty('paymentMethod')
  }
  for (const payment of await read('pm_1')) expect(payment).toMatchObject({ paymentMethod: 'pm_1' })
})

it('HubSpot gives no date that a record does not have', async () => {
  const provider = createHubSpotProvider({ accessToken: 'test' })
  await provider.initialize({ accessToken: 'test' })
  fetch.mockImplementation(async () => Response.json({ id: '1', properties: {} }))
  for (const record of [await provider.getContact('1'), await provider.getDeal!('1')]) {
    expect(record).toMatchObject({ id: '1' })
    expect(record).not.toHaveProperty('createdAt')
    expect(record).not.toHaveProperty('updatedAt')
  }
  const [createdAt, updatedAt] = [start.toISOString(), end.toISOString()]
  fetch.mockImplementation(async () =>
    Response.json({ id: '1', properties: {}, createdAt, updatedAt })
  )
  expect(await provider.getContact('1')).toMatchObject({ createdAt: start, updatedAt: end })
})

it('Jitsi names a host only if it is configured', async () => {
  const meet = async (config: { hostId?: string }) => {
    const provider = createJitsiProvider(config)
    await provider.initialize(config)
    return provider.createMeeting({ topic: 'Call' })
  }
  expect(await meet({})).not.toHaveProperty('hostId')
  expect(await meet({ hostId: 'ann' })).toMatchObject({ hostId: 'ann' })
})

it('Teams and Google Meet give no host if the service gives none', async () => {
  const time = '2027-01-01T10:00:00Z'
  const ofTeams = { id: 'm', subject: 'x', startDateTime: time, endDateTime: time }
  const ofGoogle = { id: 'e', summary: 'x', start: { dateTime: time }, end: { dateTime: time } }
  const read = async (record: object, provider: 'teams' | 'meet') => {
    globalThis.fetch = vi.fn(async () => Response.json(record)) as typeof globalThis.fetch
    const meetings = provider === 'teams' ? createTeamsProvider({}) : createGoogleMeetProvider({})
    await meetings.initialize({ accessToken: 'token' })
    return meetings.getMeeting('m')
  }

  expect(await read(ofTeams, 'teams')).toMatchObject({ topic: 'x' })
  expect(await read(ofTeams, 'teams')).not.toHaveProperty('hostId')
  const participants = { organizer: { identity: { user: { id: 'ann' } } } }
  expect(await read({ ...ofTeams, participants }, 'teams')).toMatchObject({ hostId: 'ann' })

  expect(await read(ofGoogle, 'meet')).toMatchObject({ topic: 'x' })
  expect(await read(ofGoogle, 'meet')).not.toHaveProperty('hostId')
  const creator = { email: 'ann@acme.test' }
  expect(await read({ ...ofGoogle, creator }, 'meet')).toMatchObject({ hostId: 'ann@acme.test' })
})

it('Mixpanel gets no user for an event of nobody', async () => {
  const provider = createMixpanelProvider({ projectToken: 'test' })
  await provider.initialize({ projectToken: 'test' })
  fetch.mockImplementation(async () => Response.json({ status: 1 }))
  expect(await provider.track({ event: 'Deployed' })).toBe(true)
  // An empty text stands for no user. Mixpanel does not allow "unknown".
  expect(sent()).toMatchObject([{ properties: { distinct_id: '' } }])
})

it('Shopify names the vendor itself', async () => {
  const config = { shopDomain: 'acme.myshopify.com', accessToken: 'test' }
  const provider = createShopifyProvider(config)
  await provider.initialize(config)
  fetch.mockImplementation(async () => Response.json({ product: { id: 1, variants: [] } }))
  await provider.createProduct({ title: 'Saw', price: 5 })
  expect(sent()).not.toHaveProperty('product.vendor')
})
