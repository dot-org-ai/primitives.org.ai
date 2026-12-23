/** A provider does not send a value that nobody gave, such as the address of a guest */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMixpanelProvider, createShopifyProvider } from '../src/providers/index.js'
import { createCalComProvider } from '../src/providers/calendar/cal-com.js'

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
