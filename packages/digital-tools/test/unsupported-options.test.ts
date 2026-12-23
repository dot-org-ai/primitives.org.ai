/** An option of a provider must do something, or be refused before a request goes out */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as exported from '../src/providers/index.js'
import { createCalComProvider } from '../src/providers/calendar/cal-com.js'
import { parseHtml } from '../src/index.js'

type Config = Record<string, unknown>
type Method = (...args: unknown[]) => Promise<unknown>
type Provider = { initialize(config: Config): Promise<void> } & Record<string, Method>

const now = new Date('2026-01-02T03:04:05.000Z')
const realFetch = globalThis.fetch
const fetch = vi.fn<(url: URL | string, init?: RequestInit) => Promise<Response>>()
beforeEach(() => {
  fetch.mockReset()
  fetch.mockImplementation(async () => Response.json({}))
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

const providers = { ...exported, createCalComProvider }
const create = (name: string, config: Config = {}) =>
  (providers as unknown as Record<string, (config: Config) => Provider>)[`create${name}Provider`]!(
    config
  )

const page = { offset: 20 }
const refused: [provider: string, method: string, args: unknown[], names: string][] = [
  [
    'Resend',
    'send',
    [{ to: ['a'], metadata: { a: 1 }, trackOpens: false }],
    'metadata, trackOpens',
  ],
  ['Resend', 'sendBatch', [[{ to: ['a'] }, { to: ['b'], trackOpens: true }]], 'trackOpens'],
  ['Slack', 'send', [{ text: 'x', attachments: [{ filename: 'a' }] }], 'attachments'],
  ['Slack', 'listMessages', ['C1', page], 'offset'],
  ['Slack', 'searchMessages', ['x', { users: ['U1'], since: now }], 'users, since'],
  ['Slack', 'listChannels', [page], 'offset'],
  ['Slack', 'listMembers', [page], 'offset'],
  ['TwilioSms', 'list', [page], 'offset'],
  ['Xlsx', 'create', ['x', { locale: 'de' }], 'locale'],
  ['Xlsx', 'list', [{ cursor: 'x' }], 'cursor'],
  ['Xlsx', 'addSheet', ['x', 'y', { rowCount: 5 }], 'rowCount'],
  ['GoogleSheets', 'list', [page], 'offset'],
  ['Mailchimp', 'listSubscribers', ['x', { cursor: 'x' }], 'cursor'],
  ['Mailchimp', 'createCampaign', [{ name: 'x', templateId: 't' }], 'templateId'],
  ['Mailchimp', 'listCampaigns', [{ cursor: 'x' }], 'cursor'],
  ['Cloudinary', 'list', [page], 'offset'],
  ['Todoist', 'listTasks', [page], 'offset'],
  ['Stripe', 'listInvoices', [page], 'offset'],
  ['Stripe', 'createPayment', [{ amount: 1, invoiceId: 'in_1' }], 'invoiceId'],
  ['Stripe', 'listPayments', [{ status: 'failed' }], 'status'],
  ['Stripe', 'listCustomers', [page], 'offset'],
  ['Zendesk', 'listTickets', [page], 'offset'],
  ['Linear', 'listProjects', [page], 'offset'],
  ['Linear', 'listIssues', ['x', { type: ['bug'] }], 'type'],
  ['Linear', 'searchIssues', ['x', { sprintId: 's' }], 'sprintId'],
  ['Notion', 'listPages', [page], 'offset'],
  ['Notion', 'searchPages', ['x', page], 'offset'],
  ['HubSpot', 'listContacts', [{ ownerId: 'o', company: 'c' }], 'ownerId, company'],
  ['HubSpot', 'listDeals', [{ stage: 'won', minValue: 5 }], 'stage, minValue'],
  ['HubSpot', 'logActivity', ['x', { type: 'call', duration: 5 }], 'duration'],
  ['Shopify', 'listProducts', [page], 'offset'],
  ['Shopify', 'listOrders', [page], 'offset'],
  ['Shopify', 'listEcommerceCustomers', [page], 'offset'],
  [
    'Shopify',
    'createProduct',
    [{ compareAtPrice: 9, variants: [{ price: 5 }] }],
    'compareAtPrice together with variants',
  ],
  [
    'Shopify',
    'createProduct',
    [{ variants: [{ price: 5, inventory: 1 }] }],
    'inventory in variants',
  ],
  [
    'HubSpot',
    'logActivity',
    ['x', { type: 'call', subject: 's', dueDate: now }],
    'dueDate for the type call',
  ],
  ['GitHub', 'listRepos', [page], 'offset'],
  ['GitHub', 'listIssues', ['o', 'r', page], 'offset'],
  ['GitHub', 'listPullRequests', ['o', 'r', page], 'offset'],
  ['Typeform', 'createForm', [{ title: 'x', fields: [], description: 'd' }], 'description'],
  ['Typeform', 'createForm', [{ fields: [], settings: { submitOnce: true } }], 'submitOnce'],
  ['Typeform', 'updateForm', ['x', { fields: [{ validation: { min: 1 } }] }], 'validation'],
  ['Typeform', 'getResponses', ['x', page], 'offset'],
  ['Mixpanel', 'runQuery', [{ metrics: [], filters: [{ dimension: 'a' }] }], 'filters'],
  ['Zoom', 'listMeetings', [page], 'offset'],
  ['GoogleMeet', 'listMeetings', [page], 'offset'],
  ['Teams', 'listMeetings', [{ type: 'live' }], 'type'],
  ['GoogleCalendar', 'listCalendars', [page], 'offset'],
  ['GoogleCalendar', 'listEvents', ['x', page], 'offset'],
  ['CalCom', 'listCalendars', [page], 'offset'],
  ['CalCom', 'createEvent', ['1', { recurrence: ['RRULE'] }], 'recurrence'],
  ['CalCom', 'listEvents', ['1', { orderBy: 'startTime' }], 'orderBy'],
  ['S3', 'list', ['', page], 'offset'],
  ['HubSpot', 'listDeals', [{ maxValue: 0 }], 'maxValue'],
  ['HubSpot', 'updateDeal', ['d', { contactId: 'c', companyId: 'o' }], 'contactId, companyId'],
  ['Shopify', 'updateProduct', ['p', { price: 0, variants: [{}] }], 'price, variants'],
  ['Stripe', 'updateInvoice', ['i', { lineItems: [{}] }], 'lineItems'],
  ['Mailchimp', 'updateCampaign', ['c', { templateId: 't' }], 'templateId'],
  ['Notion', 'updatePage', ['p', { content: 'x', parentId: 'q' }], 'content, parentId'],
  ['Todoist', 'updateTask', ['t', { projectId: 'p', parentId: 'q' }], 'projectId, parentId'],
  ['Linear', 'updateIssue', ['i', { type: 'bug' }], 'type'],
  ['Teams', 'createMeeting', [{ topic: 'x', agenda: 'a' }], 'agenda'],
  ['Teams', 'updateMeeting', ['m', { timezone: 'CET', password: 'p' }], 'timezone, password'],
  ['GoogleMeet', 'createMeeting', [{ topic: 'x', password: 'p' }], 'password'],
  ['GoogleMeet', 'updateMeeting', ['m', { settings: { waitingRoom: true } }], 'settings'],
  ['Jitsi', 'createMeeting', [{ topic: 'x', settings: { waitingRoom: true } }], 'settings'],
  ['Jitsi', 'updateMeeting', ['m', { settings: { waitingRoom: true } }], 'settings'],
  ['CalCom', 'updateEvent', ['1', 'b', { attendees: ['a'] }], 'attendees'],
]

describe('an option that a provider does not support', () => {
  it.each(refused)('%s.%s() refuses it before a request', async (name, method, args, names) => {
    const provider = create(name)
    await expect(provider[method]!(...args)).rejects.toThrow(`does not support ${names}, so`)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('may be there without asking for anything', async () => {
    const provider = create('Stripe', { apiKey: 'test' })
    await provider.initialize({})
    fetch.mockImplementation(async () => Response.json({ data: [], has_more: false }))
    const { items } = (await provider['listInvoices']!({ offset: 0 })) as { items: unknown[] }
    expect(items).toEqual([])
    const resend = create('Resend', { apiKey: 'test', defaultFrom: 'a@example.com' })
    await resend.initialize({})
    fetch.mockImplementation(async () => Response.json({ id: '1' }))
    expect(await resend['send']!({ to: ['b'], metadata: {} })).toMatchObject({ success: true })
  })
})

describe('an option that was ignored', () => {
  /** The request of one call: the parameters of its URL, and its body as text */
  const request = async (name: string, config: Config, method: string, ...args: unknown[]) => {
    const provider = create(name, config)
    await provider.initialize({})
    fetch.mockClear()
    // Only the request counts here. The answer is empty, which some providers refuse.
    await provider[method]!(...args).catch(() => {})
    expect(fetch).toHaveBeenCalled()
    const [url, init] = fetch.mock.calls[0]!
    return { url: new URL(String(url)), body: String(init?.body ?? '') }
  }
  const twilio = { accountSid: 'AC1', authToken: 'test', defaultFrom: '+1' }
  const s3 = { accessKeyId: 'k', secretAccessKey: 's', bucket: 'b', region: 'r' }
  const shopify = { shopDomain: 'x.myshopify.com', accessToken: 'test' }

  it('Stripe filters by time', async () => {
    const times = { since: new Date(1500), until: new Date(9500) }
    for (const method of ['listInvoices', 'listPayments']) {
      const { url } = await request('Stripe', { apiKey: 'test' }, method, times)
      expect(url.searchParams.get('created[gte]')).toBe('2')
      expect(url.searchParams.get('created[lte]')).toBe('9')
    }
  })

  it('Twilio sends the media, and reads the next page', async () => {
    const message = { to: '+2', body: 'x', mediaUrls: ['https://a.test/1', 'https://a.test/2'] }
    const { body } = await request('TwilioSms', twilio, 'send', message)
    expect(new URLSearchParams(body).getAll('MediaUrl')).toEqual(message.mediaUrls)
    const cursor = '/2010-04-01/Accounts/AC1/Messages.json?PageSize=5&Page=1&PageToken=PA1'
    const { url } = await request('TwilioSms', twilio, 'list', { cursor })
    expect(url.pathname + url.search).toBe(cursor)
  })

  it('Linear uses the sprint as a cycle', async () => {
    const config = { apiKey: 'test' }
    const issue = { title: 'x', sprintId: 's1' }
    const created = await request('Linear', config, 'createIssue', 'p', issue)
    expect(JSON.parse(created.body).variables.input).toMatchObject({ cycleId: 's1' })
    const listed = await request('Linear', config, 'listIssues', 'p', { sprintId: 's1' })
    expect(JSON.parse(listed.body).variables.filter).toMatchObject({ cycle: { id: { eq: 's1' } } })
  })

  it('Linear and Zendesk update all that they can', async () => {
    const updates = { sprintId: 's1', parentId: 'i2', labels: ['l1'] }
    const issue = await request('Linear', { apiKey: 'test' }, 'updateIssue', 'i', updates)
    expect(JSON.parse(issue.body).variables.input).toEqual({
      ...{ cycleId: 's1', parentId: 'i2', labelIds: ['l1'] },
    })
    const zendesk = { subdomain: 'x', email: 'a@example.com', apiKey: 'test' }
    const ticket = await request('Zendesk', zendesk, 'updateTicket', 't', { requesterId: '7' })
    expect(JSON.parse(ticket.body).ticket).toEqual({ requester_id: '7' })
  })

  it('Shopify reads the next page', async () => {
    const provider = create('Shopify', shopify)
    await provider.initialize({})
    const base = 'https://x.myshopify.com/admin/api/2024-01'
    const lists = { products: 'Products', orders: 'Orders', customers: 'EcommerceCustomers' }
    for (const [path, name] of Object.entries(lists)) {
      const link = `<${base}/${path}.json?page_info=p0>; rel="previous", <${base}/${path}.json?limit=2&page_info=p2>; rel="next"`
      fetch.mockImplementation(async () => Response.json({ [path]: [] }, { headers: { link } }))
      const list = provider[`list${name}`]!
      const first = await list({ limit: 2, collection: 'c1', status: 'open' })
      expect(first).toMatchObject({ hasMore: true, nextCursor: 'p2' })
      fetch.mockClear()
      fetch.mockImplementation(async () => Response.json({ [path]: [] }))
      const last = await list({ limit: 2, collection: 'c1', status: 'open', cursor: 'p2' })
      expect(last).toEqual({ items: [], hasMore: false })
      // Shopify refuses any filter beside its cursor, which has them
      const { searchParams } = new URL(String(fetch.mock.calls[0]![0]))
      expect(Object.fromEntries(searchParams)).toEqual({ limit: '2', page_info: 'p2' })
    }
  })

  it('Shopify gets the earlier price and the collection', async () => {
    const product = { title: 'x', price: 5, compareAtPrice: 9 }
    const { body } = await request('Shopify', shopify, 'createProduct', product)
    expect(JSON.parse(body).product.variants[0]).toMatchObject({ compare_at_price: '9' })
    const { url } = await request('Shopify', shopify, 'listProducts', { collection: 'c1' })
    expect(url.searchParams.get('collection_id')).toBe('c1')
  })

  it('SendGrid and a batch of Resend get the headers', async () => {
    const config = { apiKey: 'test', defaultFrom: 'a@example.com' }
    const mail = { to: ['b@example.com'], subject: 'x', text: 'x', headers: { 'X-A': '1' } }
    const one = await request('SendGrid', config, 'send', mail)
    expect(JSON.parse(one.body).headers).toEqual(mail.headers)
    // Resend requires a value for a tag
    const sendAt = new Date('2026-01-02T03:04:05.000Z')
    const tagged = { ...mail, tags: ['a_B-1'], sendAt }
    const expected = {
      headers: mail.headers,
      tags: [{ name: 'a_B-1', value: 'true' }],
      scheduled_at: sendAt.toISOString(),
    }
    const batch = await request('Resend', config, 'sendBatch', [tagged])
    expect(JSON.parse(batch.body)).toMatchObject([expected])
    const single = await request('Resend', config, 'send', tagged)
    expect(JSON.parse(single.body)).toMatchObject(expected)
  })

  it('Resend gets no tag that it would refuse', async () => {
    const provider = create('Resend', { apiKey: 'test', defaultFrom: 'a@example.com' })
    await provider.initialize({})
    for (const tag of ['a b', '\u00e9', '', 'x'.repeat(257)]) {
      const mail = { to: ['b@example.com'], tags: ['ok', tag] }
      await expect(provider['send']!(mail)).rejects.toThrow('refuses the tag')
      await expect(provider['sendBatch']!([mail])).rejects.toThrow('refuses the tag')
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('Google Meet and Teams change the length alone', async () => {
    const start = '2026-01-02T03:00:00.000Z'
    const end = '2026-01-02T04:00:00.000Z'
    const event = { start: { dateTime: start }, end: { dateTime: end } }
    const online = { startDateTime: start, endDateTime: end, participants: {} }
    for (const [name, answer] of [
      ['GoogleMeet', event],
      ['Teams', online],
    ] as const) {
      const provider = create(name, { accessToken: 'test' })
      await provider.initialize({})
      fetch.mockImplementation(async () => Response.json({ id: 'm', ...answer }))
      await provider['updateMeeting']!('m', { duration: 90 })
      const body = String(fetch.mock.calls.at(-1)![1]!.body)
      expect(body).toContain('2026-01-02T04:30:00.000Z')
    }
  })

  it('Cal.com moves a booking only with both times', async () => {
    const provider = create('CalCom', { apiKey: 'test' })
    await provider.initialize({})
    await expect(provider['updateEvent']!('1', 'b', { start: now })).rejects.toThrow('together')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('S3 lists one folder', async () => {
    const { url } = await request('S3', s3, 'list', 'a/', { recursive: false })
    expect(url.searchParams.get('delimiter')).toBe('/')
  })

  it('Typeform reads the page after the cursor', async () => {
    const config = { accessToken: 'test' }
    fetch.mockImplementation(async () => Response.json({ items: [], page_count: 3 }))
    const provider = create('Typeform', config)
    await provider.initialize({})
    const { nextCursor } = (await provider['listForms']!({ limit: 10 })) as { nextCursor: string }
    const { url } = await request('Typeform', config, 'listForms', {
      limit: 10,
      cursor: nextCursor,
      offset: 0,
    })
    expect(url.searchParams.get('page')).toBe('2')
  })
})

it('parseHtml refuses a selector, which it would not follow', async () => {
  const input = { html: '<p>a</p><b>b</b>', selector: 'b' }
  await expect(parseHtml.handler(input)).rejects.toThrow('has no selector')
})
