/** `null` stands for a record that does not exist, and for nothing else */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMixpanelProvider } from '../../src/providers/analytics/mixpanel.js'
import { createGoogleCalendarProvider } from '../../src/providers/calendar/google-calendar.js'
import { createHubSpotProvider } from '../../src/providers/crm/hubspot.js'
import { createShopifyProvider } from '../../src/providers/ecommerce/shopify.js'
import { createResendProvider } from '../../src/providers/email/resend.js'
import { createStripeProvider } from '../../src/providers/finance/stripe.js'
import { createCloudinaryProvider } from '../../src/providers/media/cloudinary.js'
import { createSlackProvider } from '../../src/providers/messaging/slack.js'
import { createLinearProvider } from '../../src/providers/project-management/linear.js'
import { createGoogleSheetsProvider } from '../../src/providers/spreadsheet/google-sheets.js'
import { createZendeskProvider } from '../../src/providers/support/zendesk.js'

const realFetch = globalThis.fetch
const fetch = vi.fn<(url: URL | string, init?: RequestInit) => Promise<Response>>()
beforeEach(() => {
  fetch.mockReset()
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})
const answer = (body: unknown, status = 200) =>
  fetch.mockImplementation(async () => Response.json(body, { status }))

/** Makes a provider that is ready */
async function ready<P extends { initialize(config: object): Promise<void> }>(
  create: (config: never) => P,
  config: object
): Promise<P> {
  const provider = create(config as never)
  await provider.initialize(config)
  return provider
}
const stripe = () => ready(createStripeProvider, { apiKey: 'sk_test_1' })
const shopify = () =>
  ready(createShopifyProvider, { shopDomain: 'a.myshopify.com', accessToken: 'test' })
const zendesk = () => ready(createZendeskProvider, { subdomain: 'acme', accessToken: 'test' })
const calendar = () => ready(createGoogleCalendarProvider, { accessToken: 'test' })
const sheets = () => ready(createGoogleSheetsProvider, { accessToken: 'test' })
const resend = () => ready(createResendProvider, { apiKey: 'test' })
const mixpanel = () => ready(createMixpanelProvider, { projectToken: 'test', apiSecret: 'test' })
const cloudinary = () =>
  ready(createCloudinaryProvider, { cloudName: 'a', apiKey: 'b', apiSecret: 'c' })
const linear = () => ready(createLinearProvider, { apiKey: 'test' })
const slack = () => ready(createSlackProvider, { accessToken: 'xoxb-test' })

const reads: [name: string, read: () => Promise<unknown>][] = [
  ['Stripe getInvoice', async () => (await stripe()).getInvoice('1')],
  ['Stripe getPayment', async () => (await stripe()).getPayment('1')],
  ['Stripe getCustomer', async () => (await stripe()).getCustomer!('1')],
  ['Shopify getProduct', async () => (await shopify()).getProduct('1')],
  ['Shopify getOrder', async () => (await shopify()).getOrder('1')],
  ['Shopify getEcommerceCustomer', async () => (await shopify()).getEcommerceCustomer!('1')],
  ['Zendesk getTicket', async () => (await zendesk()).getTicket('1')],
  ['Zendesk getUser', async () => (await zendesk()).getUser!('1')],
  ['Google Calendar getCalendar', async () => (await calendar()).getCalendar('1')],
  ['Google Calendar getEvent', async () => (await calendar()).getEvent('1', '1')],
  ['Google Sheets get', async () => (await sheets()).get('1')],
  ['Google Sheets getSheet', async () => (await sheets()).getSheet('1', 1)],
  ['Resend get', async () => (await resend()).get!('1')],
  ['Mixpanel getReport', async () => (await mixpanel()).getReport!('1')],
  ['Cloudinary get', async () => (await cloudinary()).get('1')],
]

it.each(reads)('%s: null for 404 only', async (_name, read) => {
  answer({ error: { message: 'No such record' } }, 404)
  expect(await read()).toBeNull()

  answer({ error: { message: 'No access' } }, 403)
  await expect(read()).rejects.toThrow()
  // An answer that cannot be read is no missing record either
  answer(null)
  await expect(read()).rejects.toThrow()
  fetch.mockRejectedValue(new Error('The network is down'))
  await expect(read()).rejects.toThrow('The network is down')
})

it('Linear: null only if it does not know the record', async () => {
  const provider = await linear()
  for (const read of [() => provider.getProject('1'), () => provider.getIssue('1')]) {
    answer({ errors: [{ message: 'Entity not found: Issue' }] })
    expect(await read()).toBeNull()
    answer({ data: { issue: null, project: null } })
    expect(await read()).toBeNull()
    answer({ errors: [{ message: 'Authentication required' }] })
    await expect(read()).rejects.toThrow('Authentication required')
  }
})

it('Slack: null only if it does not know the record', async () => {
  const provider = await slack()
  const cases: [() => Promise<unknown>, string][] = [
    [() => provider.getMessage!('1.1', 'C1'), 'channel_not_found'],
    [() => provider.getChannel!('C1'), 'channel_not_found'],
    [() => provider.getMember!('U1'), 'user_not_found'],
  ]
  for (const [read, error] of cases) {
    answer({ ok: false, error })
    expect(await read()).toBeNull()
    answer({ ok: false, error: 'missing_scope' })
    await expect(read()).rejects.toThrow('missing_scope')
  }
  // Slack answers with the message before it if there is none with this ts
  answer({ ok: true, messages: [{ ts: '1.0', text: 'Another' }] })
  expect(await provider.getMessage!('1.1', 'C1')).toBeNull()
})

const at = '2026-01-02T03:00:00.000Z'
const times = { created_at: at, updated_at: at }

it('Shopify gives an order whose product is gone, and no price that is not a number', async () => {
  const provider = await shopify()
  const line = { title: 'Saw', quantity: 1, price: '5.00', variant_id: null, product_id: null }
  answer({ order: { id: 1, ...times, customer: null, line_items: [line, { title: 'Axe' }] } })
  const order = await provider.getOrder('1')
  expect(order!.lineItems).toMatchObject([{ title: 'Saw', price: 5 }, { title: 'Axe' }])
  expect(order!.lineItems[0]).not.toHaveProperty('variantId')
  expect(order!.lineItems[1]).not.toHaveProperty('price')

  const variant = { id: 2, title: 'Small', price: null, sku: null, inventory_quantity: null }
  answer({ product: { id: 1, title: 'Saw', body_html: null, ...times, variants: [variant] } })
  const product = await provider.getProduct('1')
  expect(product!.variants![0]).toEqual({ id: '2', title: 'Small' })
  for (const name of ['description', 'sku', 'inventory']) expect(product).not.toHaveProperty(name)
})

it('Zendesk gives a ticket of nobody', async () => {
  const provider = await zendesk()
  answer({ ticket: { id: 1, status: 'open', ...times } })
  const ticket = await provider.getTicket('1')
  expect(ticket).toMatchObject({ id: '1' })
  for (const name of ['requesterId', 'assigneeId', 'type']) expect(ticket).not.toHaveProperty(name)
})

it('Stripe keeps a balance of 0 in a list', async () => {
  answer({ data: [{ id: 'c', name: 'Ann', balance: 0, created: 1 }], has_more: false })
  expect((await (await stripe()).listCustomers!()).items[0]).toMatchObject({ balance: 0 })
})

it('HubSpot leaves out a text that is empty at the service', async () => {
  const provider = await ready(createHubSpotProvider, { accessToken: 'test' })
  const empty = { deal_currency_code: null, hubspot_owner_id: null, associatedcontactid: null }
  answer({ id: '1', properties: { ...empty, email: null, phone: null } })
  const deal = await provider.getDeal!('1')
  for (const name of ['currency', 'ownerId', 'contactId']) expect(deal).not.toHaveProperty(name)
  const contact = await provider.getContact('1')
  for (const name of ['email', 'phone', 'ownerId']) expect(contact).not.toHaveProperty(name)
})

it('Stripe: null for a deleted customer', async () => {
  answer({ id: 'cus_1', object: 'customer', deleted: true })
  expect(await (await stripe()).getCustomer!('cus_1')).toBeNull()
})
