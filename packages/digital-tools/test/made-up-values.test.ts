/** A provider neither sends nor returns a value that nobody gave, such as the address of a guest */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMixpanelProvider, createShopifyProvider } from '../src/providers/index.js'
import { createCalComProvider } from '../src/providers/calendar/cal-com.js'
import { createHubSpotProvider } from '../src/providers/crm/hubspot.js'
import { createStripeProvider } from '../src/providers/finance/stripe.js'
import { createJitsiProvider } from '../src/providers/video-conferencing/jitsi.js'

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

it('Cal.com books for the attendees, and refuses a booking without any', async () => {
  const provider = createCalComProvider({ apiKey: 'test' })
  await provider.initialize({ apiKey: 'test' })
  for (const attendees of [undefined, [], ['']]) {
    const event = { summary: 'Call', start, end, ...(attendees && { attendees }) }
    await expect(provider.createEvent('1', event)).rejects.toThrow('attendees')
  }
  expect(fetch).not.toHaveBeenCalled()

  const booking = { uid: 'b', title: 'Call', startTime: start, endTime: end, attendees: [] }
  fetch.mockImplementation(async () =>
    Response.json({ booking: { ...booking, status: 'ACCEPTED' } })
  )
  const attendees = ['ann@acme.test', 'bob@acme.test']
  await provider.createEvent('1', { summary: 'Call', start, end, attendees })
  expect(sent()).toMatchObject({ responses: { email: attendees[0], guests: [attendees[1]] } })
  // The guest is not called "Call"
  expect(sent()).toMatchObject({ title: 'Call', responses: { name: attendees[0] } })
})

it('Cal.com names no time zone for a calendar, because it gives none', async () => {
  const provider = createCalComProvider({ apiKey: 'test' })
  await provider.initialize({ apiKey: 'test' })
  const type = { id: 1, title: 'Intro', position: 0 }
  fetch.mockImplementation(async () => Response.json({ event_type: type, event_types: [type] }))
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

it('Mixpanel gets no user for an event of nobody', async () => {
  const provider = createMixpanelProvider({ projectToken: 'test' })
  await provider.initialize({ projectToken: 'test' })
  fetch.mockImplementation(async () => Response.json({ status: 1 }))
  expect(await provider.track({ event: 'Deployed' })).toBe(true)
  // Mixpanel keeps such an event out of the behaviour of users. Any other text is one user.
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
