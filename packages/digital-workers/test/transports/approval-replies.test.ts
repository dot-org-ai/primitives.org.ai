/**
 * An email reply authorizes a real action, so only a clear decision may count.
 */
import { describe, it, expect, vi } from 'vitest'
import { approve } from '../../src/approve.js'
import { createHumanRequestProcessor, InMemoryRequestStore } from '../../src/runtime.js'
import { registerTransport } from '../../src/transports.js'
import {
  createEmailTransportWithProvider,
  generateApprovalEmail,
} from '../../src/transports/email.js'
import { parseApprovalReply } from './verified.js'
import { createSlackTransport } from '../../src/transports/slack.js'

const parse = (text: string, subject = 'Re: Approval Required') =>
  parseApprovalReply({ from: 'ann@example.com', to: 'approvals@example.com', subject, text })
const parseHtml = (html: string, text?: string) =>
  parseApprovalReply({
    from: 'ann@example.com',
    to: 'approvals@example.com',
    subject: 'Re: Approval Required',
    html,
    ...(text !== undefined && { text }),
  })

const sent = generateApprovalEmail('Pay invoice 7', {
  requestId: 'apr_1',
  request: 'Pay invoice 7',
})
const quoted = sent.text.replace(/^/gm, '> ')

describe('approval replies', () => {
  it.each([
    'APPROVED',
    'approved.',
    'Approve',
    '**Approved**',
    'I approve',
    'I approve this request.',
    "It's approved",
    'Yes',
    'yes, approved',
    'Yes, go ahead',
    'OK',
    'Okay, thanks!',
    'LGTM',
    'Approved, thanks',
    'Approved - looks good to me',
    'Approved, many thanks!',
    'Hi Bob,\n\nApproved',
    'Good morning team\nI approve this request, thanks',
    'APPROVED\n\nPriya signs the contract.',
    'APPROVED\n\nLooks good, proceed with deployment.',
    'APPROVED\nNo concerns.',
    'APPROVED\n\nThanks,\nMax',
    'APPROVED\n\n-- \nAnn Lee\nHead of Finance, +1 555 0100',
    'OK\n-- \nAnn Lee',
    'APPROVED\n\nSent from my iPhone',
    'APPROVED\nDetails: https://example.com/a?b=1',
  ])('approves %j', (text) => {
    expect(parse(text)).toMatchObject({ isApprovalResponse: true, approved: true })
  })

  it.each([
    'REJECTED',
    'reject',
    'No',
    'No.',
    'No, too expensive',
    'deny',
    'Denied',
    'decline',
    'I decline',
    'I refuse',
    'Please reject this',
    'Disapproved',
    'I do not approve',
    'I don\u2019t approve this',
    "don't approve this",
    'Do not approve',
    'dont approve',
    'I cannot approve this',
    'I can\u02bct approve it, sorry',
    'We will not approve this',
    'not approved',
    'This is not approved',
    'not ok',
    'Not OK with me',
    'No, I do not approve',
    'REJECTED\n\nI cannot approve this amount.',
    'Hello Bob,\n\nI do not approve',
  ])('refuses %j', (text) => {
    expect(parse(text)).toMatchObject({ isApprovalResponse: true, approved: false })
  })

  it.each([
    '',
    '   \n',
    'approved?',
    'Approved\uff1f',
    'Yes?',
    'Rejected?',
    'Is this approved',
    'approved, but not until Friday',
    'approved if legal agrees',
    'Approved for $400',
    // Conditions that no word list would catch
    'Approved, the blue one',
    'Approved - great work',
    'Approved, Bob signs it',
    'Approved, 400 dollars',
    'Approved: invoice 6',
    'Approved 👍',
    'Hi Bob, approved',
    'Hey no\nApproved',
    'Hi I disagree\nApproved',
    'Hi Bob,\nHi Ann,\nApproved',
    'Bob\nApproved',
    'Hi Bob,\n\nApproved, but not today',
    'Approved, up to $400',
    'Approved, max $400',
    'Approved with changes',
    'Approved, in principle',
    'APPROVED\n\nBut hold it until Friday.',
    'APPROVED\n\nThanks,\nHold until Friday',
    'Approved\nOn reflection, no\nOn Mon, 5 Jan 2026 Bob <b@example.com> wrote:\n> hello',
    'APPROVED. When does this start?',
    'approved: false',
    'Approved/Rejected',
    'APPROVED\nREJECTED',
    'Rejected. Actually approved',
    'Rejected unless you cut the cost, then approved',
    'No, wait, yes',
    'No problem, approved',
    'No idea what this is',
    "I don't reject this",
    'not yet',
    'not yet approved',
    'ok, let me check with finance',
    'ok\n\nI will look at it',
    'Yes, I got your email',
    'Nobody approved this',
    'unapproved',
    'I think we can approve',
    'Who can approve this?',
    'I would approve',
    '~~approved~~',
    // Other languages
    'Genehmigt',
    'Approuvé',
    'No apruebo',
    'OK, aber erst am Freitag',
    'Approved, aber erst am Freitag',
    'Approved, pero no hoy',
    '承認します',
    'APPROVED\n金曜日以降',
  ])('takes no decision from %j', (text) => {
    const reply = parse(text)
    expect(reply.isApprovalResponse).toBe(false)
    expect(reply).not.toHaveProperty('approved')
  })

  it('keeps the notes', () => {
    expect(parse('Approved, looks good').notes).toBe('looks good')
    // An unusual condition on a later line still approves, so callers must show the notes
    expect(parse('Hi Bob,\n\nAPPROVED\n\nThe blue one.')).toMatchObject({
      approved: true,
      notes: 'Hi Bob,\nThe blue one.',
    })
    expect(parse('REJECTED: too expensive\nAsk again in May.').notes).toBe(
      'too expensive\nAsk again in May.'
    )
    expect(parse("I don't approve this, it is too expensive").notes).toContain('too expensive')
    expect(parse(`APPROVED\n\nOn Mon, 5 Jan 2026 Bot <a@b.co> wrote:\n${quoted}`).notes).toBe(
      'On Mon, 5 Jan 2026 Bot <a@b.co> wrote:'
    )
    expect(parse(`APPROVED\n\n${quoted}`)).not.toHaveProperty('notes')
  })
})

describe('quoted text', () => {
  const quotes: Array<[string, string]> = [
    ['marked lines', quoted],
    ['Gmail', `On Mon, Jan 5, 2026 at 9:00 AM Bot <bot@example.com> wrote:\n\n${quoted}`],
    [
      'Gmail, wrapped',
      `On Mon, Jan 5, 2026 at 9:00 AM Approvals Bot\n<bot@example.com> wrote:\n\n${quoted}`,
    ],
    ['Apple Mail in German', `Am 05.01.2026 um 09:00 schrieb Bot <bot@example.com>:\n\n${quoted}`],
    ['French', `Le lun. 5 janv. 2026 à 09:00, Bot <bot@example.com> a écrit :\n\n${quoted}`],
    ['unmarked attribution', `On Mon, Jan 5, 2026 Bot <bot@example.com> wrote:\n\n${sent.text}`],
    ['Outlook', `-----Original Message-----\nFrom: Bot\nSent: Monday\n\n${sent.text}`],
    ['Outlook divider', `________________________________\nFrom: Bot\n\n${sent.text}`],
    [
      'Outlook header',
      `From: Bot <bot@example.com>\nSent: Monday, January 5, 2026\nTo: Ann\nSubject: x\n\n${sent.text}`,
    ],
    ['Outlook in German', `Von: Bot\nGesendet: Montag\nAn: Ann\n\n${sent.text}`],
  ]

  it.each(quotes)('ignores the request quoted by %s', (_name, quote) => {
    expect(parse(`APPROVED\n\n${quote}`)).toMatchObject({ approved: true, requestId: 'apr_1' })
    expect(parse(`I do not approve\n\n${quote}`)).toMatchObject({ approved: false })
    // An empty reply must not pick up the instructions that it quotes
    expect(parse(quote).isApprovalResponse).toBe(false)
    expect(parse(`\n\n${quote}`).isApprovalResponse).toBe(false)
  })

  it('takes no decision above a copy of the request without any marker', () => {
    expect(parse(sent.text).isApprovalResponse).toBe(false)
    expect(parse(`APPROVED\n\n${sent.text}`).isApprovalResponse).toBe(false)
  })

  it('reads a second thought below the quote, but no decision', () => {
    const quote = `On Mon, Jan 5, 2026 Bot <bot@example.com> wrote:\n${quoted}`
    expect(parse(`${quote}\n\nAPPROVED`).isApprovalResponse).toBe(false)
    expect(parse(`APPROVED\n\n${quote}\n\nActually, wait`).isApprovalResponse).toBe(false)
  })

  it('does not approve from a quoted decision', () => {
    expect(parse('> APPROVED\n\nWhat is this about').isApprovalResponse).toBe(false)
    expect(parse('  > APPROVED').isApprovalResponse).toBe(false)
  })

  it('reads HTML-only replies', () => {
    const body = /<body>([\s\S]*)<\/body>/.exec(sent.html)![1]!
    const gmail = `<div class="gmail_quote"><div class="gmail_attr">On Mon, Jan 5, 2026 Bot &lt;<a href="mailto:b@x.co">b@x.co</a>&gt; wrote:<br></div><blockquote class="gmail_quote">${body}</blockquote></div>`
    const outlook = `<div id="divRplyFwdMsg"><b>De :</b> Bot</div><div>${body}</div>`

    for (const quote of [gmail, outlook, `<blockquote type="cite">${body}</blockquote>`]) {
      expect(parseHtml(`<div>APPROVED</div>${quote}`)).toMatchObject({
        approved: true,
        requestId: 'apr_1',
      })
      expect(parseHtml(`<p>I don&rsquo;t approve</p>${quote}`).approved).toBe(false)
      expect(parseHtml(`<div><br></div>${quote}`).isApprovalResponse).toBe(false)
    }
    expect(
      parseHtml(`<div>APPROVED</div>${gmail}<div>but not today</div>`).isApprovalResponse
    ).toBe(false)
    expect(parseHtml('<style>p { color: red }</style><p>APPROVED</p>', '\n').approved).toBe(true)
    expect(parseHtml('<p>I do\n not approve</p>').approved).toBe(false)
    expect(parseHtml('<p>I don&#8217;t approve</p>').approved).toBe(false)
    expect(parseHtml('<s>Approved</s>').isApprovalResponse).toBe(false)
    expect(parseHtml('<p>Approved</p>but not today').isApprovalResponse).toBe(false)
  })
})

it('stays fast on hostile input', () => {
  // One parse takes about 0.1 s, and ten times that on a busy CI machine. A pattern whose time
  // grows with the square of the length takes far longer than this limit.
  const inTime = <T>(read: () => T): T => {
    const started = Date.now()
    const result = read()
    expect(Date.now() - started).toBeLessThan(10_000)
    return result
  }
  for (const part of ['\n', ' ', 'On 1 a\n', 'From: a\n', '_', 'no ', ', ', ' thanks']) {
    // Almost the longest body that is read. A longer one is refused unread, which proves nothing.
    const many = part.repeat(Math.floor(199_000 / part.length))
    for (const text of [`APPROVED\n${many}x`, `APPROVED${many}x`, `Hi ${many}x`]) {
      expect(inTime(() => parse(text)).rawContent).toHaveLength(text.length)
    }
    inTime(() => parseHtml(`<s>${many}`))
  }
})

describe('request ID', () => {
  it('identifies no request when the email names two', () => {
    const { text } = generateApprovalEmail('Refund the order in Request ID: apr_other', {
      requestId: 'apr_1',
      request: '',
    })
    expect(parse(`APPROVED\n\n${text.replace(/^/gm, '> ')}`)).not.toHaveProperty('requestId')
    expect(parse('APPROVED\n> Request ID: apr_1', 'Request ID: apr_2')).not.toHaveProperty(
      'requestId'
    )
  })

  it('does not take part of an ID for the whole', () => {
    expect(parse('APPROVED', 'Re: Request ID: apr_12...')).not.toHaveProperty('requestId')
    expect(parse('APPROVED\n> Request ID: deploy:42').requestId).toBe('deploy:42')
  })

  it.each(['email', 'slack'] as const)('sends the ID that approve() reports by %s', async (via) => {
    let requestId: unknown
    if (via === 'email') {
      createEmailTransportWithProvider({
        name: 'test',
        send: async (message) => {
          requestId = message.headers?.['X-Approval-Request-Id']
          return { success: true }
        },
      }).register()
    } else {
      const slack = createSlackTransport({ botToken: 't', signingSecret: 's' })
      vi.spyOn(slack, 'sendApprovalRequest').mockImplementation(async (_to, _request, options) => {
        requestId = options?.requestId
        return { success: true, transport: 'slack' }
      })
      registerTransport('slack', slack.getHandler())
    }
    const result = await approve(
      'Pay',
      {
        id: 'ann',
        name: 'Ann',
        type: 'human',
        status: 'available',
        contacts: { email: 'ann@example.com', slack: '#ops' },
      },
      { via, context: { requestId: 'purchase_9' } }
    )
    expect(requestId).toMatch(/^apr_/)
    expect(result.notes).toContain(`Request ID: ${String(requestId)}`)
  })
})

describe('toApprovalResult', () => {
  it('throws instead of recording an unclear reply as a rejection', () => {
    const transport = createEmailTransportWithProvider({
      name: 'test',
      send: async () => ({ success: true }),
    })
    expect(() => transport.toApprovalResult(parse('approved?'))).toThrow(/no clear decision/)
    expect(transport.toApprovalResult(parse('No')).approved).toBe(false)
  })
})

describe('HumanRequestProcessor', () => {
  async function setup(type: 'approval' | 'question' = 'approval') {
    const store = new InMemoryRequestStore()
    const onComplete = vi.fn()
    const processor = createHumanRequestProcessor({ store, transports: {}, onComplete })
    const { id } = await store.create({
      type,
      target: 'Ann <ann@example.com>',
      content: 'Pay invoice 7',
      transport: 'email',
    })
    const reply = (content: string, from: string | undefined = 'ann@example.com') =>
      processor.handleWebhook('email', {
        type: 'email_reply',
        requestId: id,
        from,
        verifiedDomain: 'example.com',
        content,
      })
    return { store, processor, onComplete, id, reply }
  }

  it('records clear decisions', async () => {
    const approved = await setup()
    expect((await approved.reply('APPROVED\n\nGo.', 'Ann Lee <Ann@Example.com>')).success).toBe(
      true
    )
    expect((await approved.store.get(approved.id))?.result).toMatchObject({
      approved: true,
      notes: 'Go.',
    })
    const refused = await setup()
    expect((await refused.reply('I do not approve')).success).toBe(true)
    expect((await refused.store.get(refused.id))?.result?.approved).toBe(false)
  })

  it.each(['yesterday I was away', 'approved?', 'approved, but not until Friday', ''])(
    'leaves the request pending after %j',
    async (content) => {
      const { store, onComplete, id, reply } = await setup()
      expect(await reply(content)).toMatchObject({
        success: false,
        error: expect.stringContaining('no clear decision'),
      })
      expect((await store.get(id))?.status).toBe('pending')
      expect(onComplete).not.toHaveBeenCalled()
      expect((await reply('APPROVED')).success).toBe(true)
    }
  )

  it.each(['eve@example.com', 'ann@example.com <eve@example.com>', 'Ann', ''])(
    'refuses a reply from %j, who was not asked',
    async (from) => {
      const { store, id, reply } = await setup()
      expect(await reply('APPROVED', from)).toMatchObject({
        success: false,
        error: expect.stringContaining('not from the person who was asked'),
      })
      expect((await store.get(id))?.status).toBe('pending')
    }
  )

  it('refuses a reply about another request', async () => {
    const { store, id, reply } = await setup()
    expect((await reply('APPROVED\n> Request ID: req_other')).success).toBe(false)
    expect((await store.get(id))?.status).toBe('pending')
    expect((await reply(`APPROVED\n> Request ID: ${id}`)).success).toBe(true)
  })

  it.each([undefined, 'false', 'approved', 1])(
    'refuses approved: %j in an approval response',
    async (approved) => {
      const { store, processor, id } = await setup()
      const result = await processor.handleWebhook('slack', {
        type: 'approval_response',
        requestId: id,
        approved: approved as boolean,
      })
      expect(result.success).toBe(false)
      expect((await store.get(id))?.status).toBe('pending')
    }
  )

  it('records the answer to a question, not a decision', async () => {
    const { store, id, reply } = await setup('question')
    expect((await reply('Yes, on Friday')).success).toBe(true)
    const result = (await store.get(id))?.result
    expect(result?.answer).toBe('Yes, on Friday')
    expect(result).not.toHaveProperty('approved')
  })
})
