/** A provider neither sends nor returns a value that nobody gave, such as the address of a guest */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMixpanelProvider, createShopifyProvider } from '../src/providers/index.js'
import { createCalComProvider } from '../src/providers/calendar/cal-com.js'
import { createHubSpotProvider } from '../src/providers/crm/hubspot.js'
import { createStripeProvider } from '../src/providers/finance/stripe.js'
import { createGoogleMeetProvider } from '../src/providers/video-conferencing/google-meet.js'
import { createJitsiProvider } from '../src/providers/video-conferencing/jitsi.js'
import { createTeamsProvider } from '../src/providers/video-conferencing/teams.js'
import { createZoomProvider } from '../src/providers/video-conferencing/zoom.js'
import { createS3Provider } from '../src/providers/storage/s3.js'
import { createZendeskProvider } from '../src/providers/support/zendesk.js'
import { createGitHubProvider } from '../src/providers/development/github.js'
import { createResendProvider } from '../src/providers/email/resend.js'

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
    // The type needs a currency, but not every caller is checked
    const invoice = { customerId: 'c', lineItems, currency: currency as string }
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

/** No date is there, and none is 1970 or invalid */
function expectNoDates(record: object | null | undefined, ...names: string[]) {
  expect(record).toBeTruthy()
  for (const name of names) expect(record).not.toHaveProperty(name)
}

it('Stripe does not date what has not happened, and names no tax', async () => {
  const provider = createStripeProvider({ apiKey: 'sk_test_1' })
  await provider.initialize({ apiKey: 'sk_test_1' })
  const amounts = { subtotal: 500, total: 500, amount_due: 500, amount_paid: 0, tax: null }
  const base = { id: 'in', customer: 'c', status: 'draft', currency: 'eur', created: 1, ...amounts }
  const read = async (invoice: object) => {
    fetch.mockImplementation(async (url, init) =>
      Response.json(
        /invoices(\?|$)/.test(String(url)) && init?.method !== 'POST'
          ? { data: [invoice], has_more: false }
          : invoice
      )
    )
    const lineItems = [{ description: 'Saw', quantity: 1, unitPrice: 5 }]
    return [
      await provider.createInvoice({ customerId: 'c', currency: 'eur', lineItems }),
      await provider.getInvoice('in'),
      await provider.updateInvoice('in', { memo: 'x' }),
      (await provider.listInvoices()).items[0],
    ]
  }
  for (const nothing of [{ due_date: null, status_transitions: { paid_at: null } }, {}]) {
    for (const invoice of await read({ ...base, ...nothing })) {
      expectNoDates(invoice, 'dueDate', 'paidAt', 'tax')
    }
  }
  const dates = { due_date: start.getTime() / 1000, status_transitions: { paid_at: 1.5 } }
  for (const invoice of await read({ ...base, ...dates })) {
    expect(invoice).toMatchObject({ dueDate: start, paidAt: new Date(1500) })
  }
})

it('HubSpot does not say that an open deal is won or lost', async () => {
  const provider = createHubSpotProvider({ accessToken: 'test' })
  await provider.initialize({ accessToken: 'test' })
  const read = async (value: string | null) => {
    const names = ['closedate', 'hs_date_entered_closedwon', 'hs_date_entered_closedlost']
    const properties = Object.fromEntries(names.map((name) => [name, value]))
    const numbers = { amount: null, hs_deal_stage_probability: null }
    fetch.mockImplementation(async () =>
      Response.json({ id: '1', properties: { ...properties, ...numbers } })
    )
    return provider.getDeal!('1')
  }
  for (const value of [null, '']) {
    expectNoDates(await read(value), 'closeDate', 'wonAt', 'lostAt', 'value', 'probability')
  }
  expect(await read(start.toISOString())).toMatchObject({
    closeDate: start,
    wonAt: start,
    lostAt: start,
  })
})

it('HubSpot does not say that an open task is completed', async () => {
  const provider = createHubSpotProvider({ accessToken: 'test' })
  await provider.initialize({ accessToken: 'test' })
  const properties = { hs_task_due_date: null, hs_engagement_completed_at: null }
  fetch.mockImplementation(async () =>
    Response.json({ id: '1', properties, results: [{ id: '1', properties }] })
  )
  const activity = await provider.logActivity!('c', { type: 'task', subject: 'Call' })
  expectNoDates(activity, 'dueDate', 'completedAt')
})

it('Zoom, GitHub, Zendesk and Resend give no date for an empty one', async () => {
  const answer = (body: object) => fetch.mockImplementation(async () => Response.json(body))

  const account = { accountId: 'a', clientId: 'b', clientSecret: 'c' }
  const zoom = createZoomProvider(account)
  answer({ access_token: 'test', expires_in: 3600 })
  await zoom.initialize(account)
  await zoom.healthCheck()
  answer({ id: 1, topic: 'Call', start_time: null, created_at: start })
  expectNoDates(await zoom.getMeeting('1'), 'startTime')
  answer({ participants: [{ id: '1', name: 'Ann', join_time: start, leave_time: '' }] })
  expectNoDates((await zoom.getParticipants!('1'))[0], 'leaveTime')

  const github = createGitHubProvider({ accessToken: 'test' })
  await github.initialize({ accessToken: 'test' })
  const user = { login: 'ann' }
  const pull = { number: 1, user, labels: [], assignees: [], head: {}, base: {}, created_at: start }
  answer(pull)
  expectNoDates(await github.getIssue('ann', 'saw', 1), 'closedAt')
  expectNoDates(await github.getPullRequest('ann', 'saw', 1), 'closedAt', 'mergedAt')

  const zendesk = createZendeskProvider({ subdomain: 'acme', email: 'a@acme.test', apiKey: 'test' })
  await zendesk.initialize({ subdomain: 'acme', email: 'a@acme.test', apiKey: 'test' })
  // A ticket of Zendesk has no such field
  const people = { requester_id: null, assignee_id: null }
  answer({ ticket: { id: 1, status: 'open', ...people, created_at: start, updated_at: start } })
  expectNoDates(await zendesk.getTicket('1'), 'solvedAt')
  expectNoDates(await zendesk.addTicketComment!('1', 'Hi'), 'createdAt')

  const resend = createResendProvider({ apiKey: 'test' })
  await resend.initialize({ apiKey: 'test' })
  answer({ id: '1', last_event: 'sent', created_at: null })
  expectNoDates(await resend.get!('1'), 'sentAt')
})

it('S3 gives a file no date of its own', async () => {
  const config = { accessKeyId: 'a', secretAccessKey: 'b', bucket: 'c', region: 'us-east-1' }
  const provider = createS3Provider(config)
  await provider.initialize(config)
  fetch.mockImplementation(async () => new Response(null))
  expectNoDates(await provider.getMetadata('a.txt'), 'lastModified')
  expectNoDates(await provider.upload('a.txt', Buffer.from('a')), 'lastModified')
  const file = '<Contents><Key>a.txt</Key></Contents>'
  const folder = '<CommonPrefixes><Prefix>b/</Prefix></CommonPrefixes>'
  fetch.mockImplementation(async () => new Response(file + folder))
  const { items } = await provider.list()
  expect(items).toHaveLength(2)
  for (const item of items) expectNoDates(item, 'lastModified')
})

it('Shopify names no currency for an order without one', async () => {
  const config = { shopDomain: 'acme.myshopify.com', accessToken: 'test' }
  const provider = createShopifyProvider(config)
  await provider.initialize(config)
  const read = async (order: object) => {
    fetch.mockImplementation(async () =>
      Response.json({ order: { id: 1, created_at: start, updated_at: start, ...order } })
    )
    return provider.getOrder('1')
  }
  expectNoDates(await read({}), 'currency')
  expect(await read({ currency: 'EUR' })).toMatchObject({ currency: 'EUR' })
})

it('Google Meet leaves the time zone to the calendar', async () => {
  const provider = createGoogleMeetProvider({})
  await provider.initialize({ accessToken: 'test' })
  const times = { start: { dateTime: start }, end: { dateTime: end } }
  fetch.mockImplementation(async () => Response.json({ id: 'e', summary: 'Call', ...times }))
  await provider.createMeeting({ topic: 'Call', startTime: start, duration: 30 })
  expect(sent()).toMatchObject({ start: { dateTime: start.toISOString() } })
  expect(sent()).not.toHaveProperty('start.timeZone')
  expect(sent()).not.toHaveProperty('end.timeZone')
})

it('Shopify gives no price, total or count that it does not have', async () => {
  const provider = createShopifyProvider({})
  await provider.initialize({ shopDomain: 'a', accessToken: 'test' })
  const times = { created_at: '2026-01-02', updated_at: '2026-01-02' }
  const read = async (more: object, variant?: object) => {
    fetch.mockImplementation(async () =>
      Response.json({
        product: { id: 1, title: 'Saw', ...times, variants: variant && [variant] },
        order: { id: 1, ...times, ...more },
        customer: { id: 1, ...times, ...more },
      })
    )
    return Object.assign(
      {},
      await provider.getProduct('1'),
      await provider.getOrder('1'),
      await provider.getEcommerceCustomer!('1')
    )
  }
  const names = ['price', 'subtotal', 'tax', 'shipping', 'total', 'totalSpent', 'ordersCount']
  const none = await read({ total_price: null }, { id: 2, title: 'Small', price: null })
  for (const name of names) expect(none).not.toHaveProperty(name)
  const zero = {
    subtotal_price: '0.00',
    total_tax: '0.00',
    total_shipping_price_set: { shop_money: { amount: '0.00' } },
    total_price: '0.00',
    total_spent: '0.00',
    orders_count: 0,
  }
  const free = await read(zero, { id: 2, title: 'Small', price: '0.00' })
  expect(free).toMatchObject(Object.fromEntries(names.map((name) => [name, 0])))
})

it('Shopify refuses the inventory of a new product, because it ignores it', async () => {
  const provider = createShopifyProvider({})
  await provider.initialize({ shopDomain: 'a', accessToken: 'test' })
  const product = { title: 'Saw', price: 5 }
  await expect(provider.createProduct({ ...product, inventory: 3 })).rejects.toThrow('inventory')
  const variants = [{ title: 'Small', price: 5, inventory: 0 }]
  await expect(provider.createProduct({ ...product, variants })).rejects.toThrow('inventory')
  expect(fetch).not.toHaveBeenCalled()

  const made = { id: 1, title: 'Saw', created_at: '2026-01-02', updated_at: '2026-01-02' }
  fetch.mockResolvedValue(Response.json({ product: made }))
  await provider.createProduct({ ...product, variants: [{ title: 'Small', price: 5 }] })
  expect(sent()).toMatchObject({ product: { variants: [{ title: 'Small', price: '5' }] } })
  expect(JSON.stringify(sent())).not.toContain('inventory')
})

it('Teams and Google Meet give no link if the service gives none', async () => {
  const dates = { startDateTime: start, endDateTime: end, creationDateTime: start }
  const event = { start: { dateTime: start }, end: { dateTime: end }, created: start }
  for (const [create, link] of [
    [createTeamsProvider, { joinWebUrl: 'https://meet.test/1' }],
    [createGoogleMeetProvider, { hangoutLink: 'https://meet.test/1' }],
  ] as const) {
    const provider = create({ accessToken: 'test' })
    await provider.initialize({ accessToken: 'test' })
    fetch.mockImplementation(async () => Response.json({ id: 'm', ...dates, ...event }))
    expect(await provider.getMeeting('m')).not.toHaveProperty('joinUrl')
    fetch.mockImplementation(async () => Response.json({ id: 'm', ...dates, ...event, ...link }))
    expect(await provider.getMeeting('m')).toMatchObject({ joinUrl: 'https://meet.test/1' })
  }
})
