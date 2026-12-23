/** `false` stands for a record that does not exist, and an empty list for no records. Nothing else does. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCalComProvider } from '../../src/providers/calendar/cal-com.js'
import { createGoogleCalendarProvider } from '../../src/providers/calendar/google-calendar.js'
import { createHubSpotProvider } from '../../src/providers/crm/hubspot.js'
import { createResendProvider } from '../../src/providers/email/resend.js'
import { createGitHubProvider } from '../../src/providers/development/github.js'
import { createShopifyProvider } from '../../src/providers/ecommerce/shopify.js'
import { createStripeProvider } from '../../src/providers/finance/stripe.js'
import { createTypeformProvider } from '../../src/providers/forms/typeform.js'
import { createNotionProvider } from '../../src/providers/knowledge/notion.js'
import { createMailchimpProvider } from '../../src/providers/marketing/mailchimp.js'
import { createCloudinaryProvider } from '../../src/providers/media/cloudinary.js'
import { createSlackProvider } from '../../src/providers/messaging/slack.js'
import { createTwilioSmsProvider } from '../../src/providers/messaging/twilio-sms.js'
import { createLinearProvider } from '../../src/providers/project-management/linear.js'
import { createGoogleSheetsProvider } from '../../src/providers/spreadsheet/google-sheets.js'
import { createS3Provider } from '../../src/providers/storage/s3.js'
import { createZendeskProvider } from '../../src/providers/support/zendesk.js'
import { createTodoistProvider } from '../../src/providers/tasks/todoist.js'
import { createGoogleMeetProvider } from '../../src/providers/video-conferencing/google-meet.js'
import { createTeamsProvider } from '../../src/providers/video-conferencing/teams.js'
import { createZoomProvider } from '../../src/providers/video-conferencing/zoom.js'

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
const token = { accessToken: 'test' }
const calendar = () => ready(createGoogleCalendarProvider, token)
const sheets = () => ready(createGoogleSheetsProvider, token)
const shopify = () => ready(createShopifyProvider, { ...token, shopDomain: 'a' })
const stripe = () => ready(createStripeProvider, { apiKey: 'sk_test_1' })
const todoist = () => ready(createTodoistProvider, { apiKey: 'test' })
const mailchimp = () => ready(createMailchimpProvider, { apiKey: 'test', serverPrefix: 'us1' })
const slack = () => ready(createSlackProvider, token)
const linear = () => ready(createLinearProvider, { apiKey: 'test' })
const cloudinary = () =>
  ready(createCloudinaryProvider, { cloudName: 'a', apiKey: 'b', apiSecret: 'c' })
const zoomConfig = { accountId: 'a', clientId: 'b', clientSecret: 'c' }
const zoom = () => ready(createZoomProvider, zoomConfig)
const s3Config = { bucket: 'b', region: 'us-east-1', accessKeyId: 'a', secretAccessKey: 's' }

const writes: [name: string, write: () => Promise<boolean>][] = [
  ['Google Calendar deleteEvent', async () => (await calendar()).deleteEvent('1', '1')],
  ['Google Sheets delete', async () => (await sheets()).delete!('1')],
  ['Google Sheets deleteSheet', async () => (await sheets()).deleteSheet('1', 1)],
  ['Google Sheets renameSheet', async () => (await sheets()).renameSheet!('1', 1, 'a')],
  ['Google Sheets clearRange', async () => (await sheets()).clearRange('1', 'A1')],
  ['Shopify deleteProduct', async () => (await shopify()).deleteProduct!('1')],
  ['Shopify updateInventory', async () => (await shopify()).updateInventory!('1', '1', 1)],
  ['Stripe sendInvoice', async () => (await stripe()).sendInvoice!('1')],
  ['Stripe voidInvoice', async () => (await stripe()).voidInvoice!('1')],
  ['Todoist deleteTask', async () => (await todoist()).deleteTask('1')],
  ['Todoist completeTask', async () => (await todoist()).completeTask('1')],
  ['Todoist reopenTask', async () => (await todoist()).reopenTask!('1')],
  ['Mailchimp removeSubscriber', async () => (await mailchimp()).removeSubscriber!('1', 'a')],
  ['Mailchimp sendCampaign', async () => (await mailchimp()).sendCampaign!('1')],
  [
    'Mailchimp scheduleCampaign',
    async () => (await mailchimp()).scheduleCampaign!('1', new Date('2027-01-01')),
  ],
  [
    'GitHub mergePullRequest',
    async () => (await ready(createGitHubProvider, token)).mergePullRequest!('a', 'b', 1),
  ],
  [
    'Zendesk closeTicket',
    async () =>
      (await ready(createZendeskProvider, { ...token, subdomain: 'a' })).closeTicket!('1'),
  ],
  [
    'Typeform deleteForm',
    async () => (await ready(createTypeformProvider, token)).deleteForm!('1'),
  ],
  ['Notion deletePage', async () => (await notion()).deletePage!('1')],
  ['S3 delete', async () => (await ready(createS3Provider, s3Config)).delete('1')],
  [
    'Google Meet deleteMeeting',
    async () => (await ready(createGoogleMeetProvider, token)).deleteMeeting!('1'),
  ],
  [
    'Teams deleteMeeting',
    async () => (await ready(createTeamsProvider, token)).deleteMeeting!('1'),
  ],
  ['Zoom deleteMeeting', async () => (await zoom()).deleteMeeting!('1')],
  ['Zoom endMeeting', async () => (await zoom()).endMeeting!('1')],
]
/** The requests before the one that matters */
const before = (url: URL | string) =>
  String(url).endsWith('/me') || String(url).includes('oauth/token')
    ? Response.json({ id: 'me', access_token: 'test', expires_in: 3600 })
    : undefined

const notion = () => ready(createNotionProvider, { integrationToken: 'test' })
const hubspot = () => ready(createHubSpotProvider, token)
const reads: [name: string, read: () => Promise<unknown>][] = [
  ['Todoist getTask', async () => (await todoist()).getTask('1')],
  ['Mailchimp getAudience', async () => (await mailchimp()).getAudience('1')],
  ['Mailchimp getCampaign', async () => (await mailchimp()).getCampaign!('1')],
  ['Notion getPage', async () => (await notion()).getPage('1')],
  ['Notion getSpace', async () => (await notion()).getSpace!('1')],
  ['HubSpot getContact', async () => (await hubspot()).getContact('1')],
  ['HubSpot getDeal', async () => (await hubspot()).getDeal!('1')],
  ['Zoom getMeeting', async () => (await zoom()).getMeeting('1')],
  ['Teams getMeeting', async () => (await ready(createTeamsProvider, token)).getMeeting('1')],
  ['Google Meet', async () => (await ready(createGoogleMeetProvider, token)).getMeeting('1')],
  ['Zoom getParticipants', async () => (await zoom()).getParticipants!('1')],
  ['Zoom getRecordings', async () => (await zoom()).getRecordings!('1')],
]

it.each(reads)('%s takes no text with 404 in it for a missing record', async (_name, read) => {
  const say = (status: number, message: string) =>
    fetch.mockImplementation(
      async (url) =>
        before(url) ?? Response.json({ error: { message }, message, title: message }, { status })
    )
  say(404, 'Not found')
  expect(await read()).toEqual(/Participants|Recordings/.test(_name) ? [] : null)
  say(429, 'Too many, request 8404-1')
  await expect(read()).rejects.toThrow()
})

describe.each(writes)('%s', (_name, write) => {
  it('gives false only for a record that does not exist', async () => {
    const say = (status: number, message: string) =>
      fetch.mockImplementation(
        async (url) =>
          before(url) ?? Response.json({ error: { message }, message, title: message }, { status })
      )
    say(404, 'Not found')
    expect(await write()).toBe(false)
    // The text of an error can have this number by chance
    say(403, 'No access to 1404')
    await expect(write()).rejects.toThrow()
    say(429, 'Too many')
    await expect(write()).rejects.toThrow()
    fetch.mockImplementation(async (url) => before(url) ?? Promise.reject(new Error('No network')))
    await expect(write()).rejects.toThrow('No network')
  })
})

it.each(writes.filter(([name]) => !/Sheet$|Inventory|sendInvoice|voidInvoice/.test(name)))(
  '%s gives true for an answer without content',
  async (_name, write) => {
    fetch.mockImplementation(async (url) => before(url) ?? new Response(null, { status: 204 }))
    // These two always answer with JSON
    if (/Shopify|clearRange/.test(_name)) answer({})
    expect(await write()).toBe(true)
  }
)

it('Google says 410 for an event that is already deleted', async () => {
  answer({ error: { message: 'Resource has been deleted' } }, 410)
  expect(await (await calendar()).deleteEvent('1', '1')).toBe(false)
  const meet = await ready(createGoogleMeetProvider, token)
  expect(await meet.deleteMeeting!('1')).toBe(false)
})

it('Google Sheets takes a text for a name and a number for an ID', async () => {
  const provider = await sheets()
  const sheet = (sheetId: number, title: string) => ({ properties: { sheetId, title } })
  answer({ sheets: [sheet(2024, 'Old'), sheet(7, '2024 plan'), sheet(8, '2024')] })
  const deleted = async (id: string | number) => {
    fetch.mockClear()
    if (!(await provider.deleteSheet('1', id))) return false
    const { requests } = JSON.parse(String(fetch.mock.lastCall![1]!.body))
    return requests[0].deleteSheet.sheetId
  }
  const read = async (id: string | number) => {
    const found = await provider.getSheet('1', id)
    return found ? Number(found.id) : false
  }
  // The same argument is the same sheet, or none
  for (const id of ['2024 plan', '2024', '7', '11', 2024, 7, 'Gone', 9]) {
    expect(await deleted(id)).toBe(await read(id))
  }
  expect(await deleted('2024 plan')).toBe(7)
  expect(await deleted('2024')).toBe(8)
  expect(await deleted('7')).toBe(false)
  expect(await provider.renameSheet!('1', '7', 'New')).toBe(false)
  expect(await deleted(2024)).toBe(2024)
  expect(await deleted('Gone')).toBe(false)
  expect(await deleted(9)).toBe(false)
})

it('S3 moves nothing if the copy failed, which it can say with the status 200', async () => {
  const provider = await ready(createS3Provider, s3Config)
  const copyGives = (text: string, status = 200) =>
    fetch.mockImplementation(async (_url, init) =>
      init!.method === 'PUT' ? new Response(text, { status }) : new Response(null, { status: 200 })
    )
  const methods = () => fetch.mock.calls.map(([, init]) => init!.method)
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
  const failed = `${xml}<Error><Code>InternalError</Code><Message>Try again</Message></Error>`

  for (const [text, status, reason] of [
    [failed, 200, 'InternalError'],
    [failed, 500, 'InternalError'],
    ['', 503, '503'],
    // The connection can end before the result
    [xml, 200, '200'],
  ] as const) {
    fetch.mockClear()
    copyGives(text, status)
    await expect(provider.move!('a', 'b')).rejects.toThrow(`S3 copy failed: ${reason}`)
    expect(methods()).toEqual(['PUT'])
  }

  fetch.mockClear()
  copyGives(`${xml}<CopyObjectResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"/>`)
  expect(await provider.move!('a', 'b')).toMatchObject({ path: 'b' })
  expect(methods()).toEqual(['PUT', 'HEAD', 'DELETE'])
})

it('S3 keeps a file that is moved to its own place', async () => {
  const provider = await ready(createS3Provider, s3Config)
  fetch.mockImplementation(async (_url, init) =>
    init!.method === 'PUT' ? new Response('<CopyObjectResult/>') : new Response(null)
  )
  expect(await provider.move!('a/b', 'a/b')).toMatchObject({ path: 'a/b' })
  expect(fetch.mock.calls.map(([, init]) => init!.method)).toEqual(['HEAD'])
  fetch.mockImplementation(async () => new Response(null, { status: 404 }))
  await expect(provider.move!('a', 'a')).rejects.toThrow('S3 has no file a')
})

it('Linear gives false only for an issue that it does not know', async () => {
  const provider = await linear()
  for (const write of [
    () => provider.deleteIssue!('1'),
    () => provider.transition!('1', '2'),
    () => provider.assign!('1', '2'),
  ]) {
    answer({ data: { issueDelete: { success: true }, issueUpdate: { success: true } } })
    expect(await write()).toBe(true)
    answer({ errors: [{ message: 'Entity not found: Issue' }] })
    expect(await write()).toBe(false)
    answer({ errors: [{ message: 'Authentication required' }] })
    await expect(write()).rejects.toThrow('Authentication required')
    answer({ data: { issueDelete: { success: false }, issueUpdate: { success: false } } })
    await expect(write()).rejects.toThrow('Linear')
  }
})

it('Cloudinary deletes an asset only if one type has its ID', async () => {
  const provider = await cloudinary()
  /** Cloudinary with an asset `a/logo 1` in each of these types */
  const has = (...types: string[]) => {
    fetch.mockClear()
    fetch.mockImplementation(async (url, init) => {
      const { pathname } = new URL(url)
      const type = pathname.split('/')[4]!
      if (init!.method === 'DELETE') {
        expect(JSON.parse(String(init!.body))).toEqual({ public_ids: ['a/logo 1'] })
        return Response.json({
          deleted: { 'a/logo 1': types.includes(type) ? 'deleted' : 'not_found' },
        })
      }
      expect(pathname).toBe(`/v1_1/a/resources/${type}/upload/a/logo%201`)
      return types.includes(type)
        ? Response.json({ public_id: 'a/logo 1' })
        : Response.json({ error: { message: 'Resource not found' } }, { status: 404 })
    })
  }
  const deletes = () =>
    fetch.mock.calls
      .filter(([, init]) => init!.method === 'DELETE')
      .map(([url]) => String(url).split('/').at(-2))

  for (const type of ['image', 'video', 'raw']) {
    has(type)
    expect(await provider.delete('a/logo 1')).toBe(true)
    expect(deletes()).toEqual([type])
  }
  has()
  expect(await provider.delete('a/logo 1')).toBe(false)
  expect(deletes()).toEqual([])
  has('image', 'video')
  await expect(provider.delete('a/logo 1')).rejects.toThrow(/image, video.*nothing was deleted/)
  expect(deletes()).toEqual([])

  fetch.mockClear()
  answer({ error: { message: 'Invalid credentials' } }, 401)
  await expect(provider.delete('a')).rejects.toThrow('Invalid credentials')
  expect(deletes()).toEqual([])
})

it('HubSpot creates a deal together with its links, or not at all', async () => {
  const provider = await hubspot()
  answer({ id: '9', properties: { dealname: 'a' }, createdAt: '2026-01-01' })
  const linksOf = async (ids: object) => {
    fetch.mockClear()
    expect(await provider.createDeal!({ name: 'a', stage: 'new', ...ids })).toMatchObject({
      id: '9',
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    return JSON.parse(String(fetch.mock.lastCall![1]!.body)).associations
  }
  const link = (id: string, associationTypeId: number) => ({
    to: { id },
    types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId }],
  })
  expect(await linksOf({ contactId: '1', companyId: '2' })).toEqual([link('1', 3), link('2', 5)])
  expect(await linksOf({ companyId: '2' })).toEqual([link('2', 5)])
  expect(await linksOf({})).toBeUndefined()

  fetch.mockClear()
  answer({ message: 'No such contact' }, 400)
  await expect(provider.createDeal!({ name: 'a', stage: 'new', contactId: '1' })).rejects.toThrow(
    'No such contact'
  )
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('Stripe and Mailchimp name the record that they created only in part', async () => {
  const refuse = (part: string, record: object) =>
    fetch.mockImplementation(async (url) => {
      const refused = String(url).includes(part)
      const error = { error: { message: 'Too many' }, detail: 'Too many', title: 'Too many' }
      return Response.json(refused ? error : record, { status: refused ? 429 : 200 })
    })
  const lineItems = [{ description: 'a', quantity: 1, unitPrice: 1 }]
  refuse('/invoiceitems', { id: 'in_1' })
  const invoice = (await stripe()).createInvoice({ customerId: 'c', currency: 'usd', lineItems })
  await expect(invoice).rejects.toMatchObject({
    message: expect.stringMatching(/created the invoice in_1.*Too many/),
    invoiceId: 'in_1',
    cause: { message: expect.stringContaining('Too many') },
  })

  // The items are there, but the invoice cannot be read
  for (const [status, reason] of [
    [404, 'No such invoice'],
    [400, 'Bad request'],
    [undefined, 'No network'],
  ] as const) {
    fetch.mockImplementation(async (_url, init) => {
      if (init?.method === 'POST') return Response.json({ id: 'in_1' })
      if (!status) throw new Error(reason)
      return Response.json({ error: { message: reason } }, { status })
    })
    const unread = (await stripe()).createInvoice({ customerId: 'c', currency: 'usd', lineItems })
    await expect(unread).rejects.toMatchObject({
      message: expect.stringMatching(
        `^Stripe created the invoice in_1 with its items, but did not give it back: .*${reason}`
      ),
      invoiceId: 'in_1',
      cause: { message: expect.stringContaining(reason) },
    })
  }

  refuse('/content', { id: 'k1', settings: {}, recipients: {} })
  const campaign = (await mailchimp()).createCampaign!({
    name: 'a',
    audienceId: '1',
    subject: 's',
    fromName: 'f',
    fromEmail: 'f@a.example',
    content: { html: '<p>a</p>' },
  } as never)
  await expect(campaign).rejects.toMatchObject({
    message: expect.stringMatching(/created the campaign k1.*Too many/),
    campaignId: 'k1',
    cause: { message: expect.stringContaining('Too many') },
  })
})

it('Cal.com throws for a list that it does not find', async () => {
  const provider = await ready(createCalComProvider, { apiKey: 'test' })
  answer({ error: { message: 'Not found' } }, 404)
  await expect(provider.listCalendars!()).rejects.toThrow('Cal.com: HTTP 404')
  await expect(provider.listEvents('1')).rejects.toThrow('Cal.com: HTTP 404')
})

it('Linear says so if an answer has neither data nor errors', async () => {
  const provider = await linear()
  answer({ message: 'Too many' }, 429)
  await expect(provider.deleteIssue!('1')).rejects.toThrow('Linear gave no data (HTTP 429)')
  await expect(provider.listProjects!()).rejects.toThrow('Linear gave no data (HTTP 429)')
  fetch.mockImplementation(async () => new Response('<html>', { status: 502 }))
  await expect(provider.deleteIssue!('1')).rejects.toThrow('Linear gave no data (HTTP 502)')
})

it('Resend and Twilio throw for what they do not give', async () => {
  const resend = await ready(createResendProvider, { apiKey: 'test' })
  const twilio = await ready(createTwilioSmsProvider, { accountSid: 'AC1', authToken: 'test' })
  for (const read of [
    () => resend.listDomains!(),
    () => resend.verifyDomain!('a.example'),
    () => twilio.list!(),
    () => twilio.getStatus!('SM1'),
  ]) {
    for (const status of [401, 403, 404, 429]) {
      answer({ message: 'The reason', status, statusCode: status }, status)
      await expect(read()).rejects.toThrow('The reason')
    }
    fetch.mockImplementation(async () => new Response('<html>', { status: 502 }))
    await expect(read()).rejects.toThrow('HTTP 502')
  }
  // Twilio names the address, which has the account in it
  answer({ message: 'The resource /Accounts/AC1/Messages/SM1.json was not found' }, 404)
  const hidden = 'The resource /Accounts/[accountSid]/Messages/SM1.json was not found'
  await expect(twilio.getStatus!('SM1')).rejects.toThrow(hidden)
  const sms = { to: '1', from: '2', body: 'a' }
  expect(await twilio.send(sms)).toMatchObject({ error: { message: hidden } })
  expect(await twilio.sendMms!({ ...sms, mediaUrls: [] })).toMatchObject({
    error: { message: hidden },
  })
  // A message that is not sent is still a result
  answer({ code: 21211, message: 'Invalid number', status: 400 }, 400)
  expect(await twilio.send({ to: '1', from: '2', body: 'a' })).toEqual({
    success: false,
    error: { code: '21211', message: 'Invalid number' },
  })
})

describe('Slack', () => {
  it('gives false only if there is nothing to change', async () => {
    const provider = await slack()
    const cases: [() => Promise<boolean>, string[]][] = [
      [() => provider.delete!('1.1', 'C1'), ['message_not_found', 'channel_not_found']],
      [() => provider.react!('1.1', 'C1', 'ok'), ['message_not_found', 'channel_not_found']],
      [
        () => provider.unreact!('1.1', 'C1', 'ok'),
        ['message_not_found', 'channel_not_found', 'no_reaction'],
      ],
      [() => provider.archiveChannel!('C1'), ['channel_not_found']],
      [() => provider.joinChannel!('C1'), ['channel_not_found']],
      [() => provider.leaveChannel!('C1'), ['channel_not_found']],
    ]
    for (const [write, missing] of cases) {
      answer({ ok: true })
      expect(await write()).toBe(true)
      for (const error of missing) {
        answer({ ok: false, error })
        expect(await write()).toBe(false)
      }
      answer({ ok: false, error: 'missing_scope' })
      await expect(write()).rejects.toThrow('missing_scope')
    }
  })

  it('gives true if it is already so', async () => {
    const provider = await slack()
    answer({ ok: false, error: 'already_reacted' })
    expect(await provider.react!('1.1', 'C1', 'ok')).toBe(true)
    answer({ ok: false, error: 'already_archived' })
    expect(await provider.archiveChannel!('C1')).toBe(true)
  })

  it('waits as long as Slack says, and 30 seconds at most', async () => {
    const provider = await slack()
    const limited = (wait?: string) =>
      new Response('Too many', { status: 429, headers: wait ? { 'Retry-After': wait } : {} })
    fetch.mockResolvedValueOnce(limited('0.05')).mockResolvedValueOnce(limited('0.05'))
    fetch.mockResolvedValueOnce(Response.json({ ok: true, ts: '1.1', channel: 'C1' }))
    const start = Date.now()
    expect(await provider.send({ channel: 'C1', text: 'a' })).toMatchObject({ success: true })
    expect(Date.now() - start).toBeGreaterThanOrEqual(90)
    expect(fetch.mock.calls.map(([, init]) => init!.body)).toEqual(
      Array(3).fill('{"text":"a","channel":"C1"}')
    )
    for (const wait of ['31', undefined]) {
      fetch.mockClear()
      fetch.mockImplementation(async () => limited(wait))
      await expect(provider.listChannels!()).rejects.toThrow(wait ? /429.*31 seconds/ : '429')
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  })

  it('names the channel that it created without its topic or description', async () => {
    const provider = await slack()
    const refuse = (part: string) =>
      fetch.mockImplementation(async (url) =>
        Response.json(
          String(url).includes(part)
            ? { ok: false, error: 'missing_scope' }
            : { ok: true, channel: { id: 'C9', name: 'a' } }
        )
      )
    const create = () => provider.createChannel!('a', { topic: 't', description: 'd' })
    refuse('setTopic')
    await expect(create()).rejects.toThrow(/created the channel C9.*topic \(missing_scope\)/)
    await expect(create()).rejects.toMatchObject({
      channelId: 'C9',
      cause: { message: 'missing_scope' },
    })
    // The description is there
    expect(String(fetch.mock.lastCall![0])).toContain('setPurpose')
    fetch.mockImplementation(async (url) =>
      Response.json({ ok: !String(url).includes('setTopic'), channel: { id: 'C9', name: 'a' } })
    )
    await expect(create()).rejects.toThrow('topic (Slack gave no reason)')
    const offline = new Error('No network')
    fetch.mockImplementation(async (url) => {
      if (String(url).includes('conversations.set')) throw offline
      return Response.json({ ok: true, channel: { id: 'C9', name: 'a' } })
    })
    expect(await create().catch((error: Error) => error.cause)).toBe(offline)
    refuse('conversations.set')
    await expect(create()).rejects.toThrow(/topic \(missing_scope\) and description \(missing/)
    refuse('nothing')
    expect(await create()).toMatchObject({ id: 'C9' })
  })

  it('throws for a list that it does not give', async () => {
    const provider = await slack()
    answer({ ok: false, error: 'missing_scope' })
    for (const list of [
      () => provider.listMessages!('C1'),
      () => provider.searchMessages!('a'),
      () => provider.listChannels!(),
      () => provider.listMembers!(),
      () => provider.listMembers!({ channel: 'C1' }),
      () => provider.getPresence!('U1'),
    ]) {
      await expect(list()).rejects.toThrow('missing_scope')
    }
  })

  it('drops no member of a channel', async () => {
    const provider = await slack()
    fetch.mockImplementation(async (url, init) => {
      if (String(url).endsWith('members')) {
        return Response.json({ ok: true, members: ['U1', 'U2'] })
      }
      const second = String(init!.body).includes('U2')
      return Response.json(
        second
          ? { ok: false, error: 'user_not_found' }
          : { ok: true, user: { id: 'U1', name: 'a' } }
      )
    })
    await expect(provider.listMembers!({ channel: 'C1' })).rejects.toThrow(/U2.*user_not_found/)
  })
})

describe('Google Calendar', () => {
  const from = new Date('2026-01-01')
  const to = new Date('2026-01-02')

  it('throws for a list that it does not give', async () => {
    const provider = await calendar()
    answer({ error: { message: 'No access' } }, 403)
    for (const list of [
      () => provider.listCalendars!(),
      () => provider.listEvents('1'),
      () => provider.findAvailability!(['1'], from, to),
    ]) {
      await expect(list()).rejects.toThrow('No access')
    }
  })

  it('calls nobody free whose calendar it cannot read', async () => {
    const provider = await calendar()
    answer({ calendars: { a: { busy: [] }, b: { errors: [{ reason: 'notFound' }], busy: [] } } })
    expect(await provider.findAvailability!(['a'], from, to)).toEqual([
      { calendarId: 'a', busy: [] },
    ])
    await expect(provider.findAvailability!(['a', 'b'], from, to)).rejects.toThrow(/b.*notFound/)
    await expect(provider.findAvailability!(['c'], from, to)).rejects.toThrow('c')
  })
})

it('Zoom changes a meeting, which gives no content', async () => {
  const meeting = { id: 1, topic: 'New', join_url: 'https://zoom.us/j/1', created_at: '2026-01-01' }
  fetch.mockImplementation(
    async (url, init) =>
      before(url) ??
      (init?.method === 'PATCH' ? new Response(null, { status: 204 }) : Response.json(meeting))
  )
  expect(await (await zoom()).updateMeeting!('1', { topic: 'New' })).toMatchObject({ topic: 'New' })
})
