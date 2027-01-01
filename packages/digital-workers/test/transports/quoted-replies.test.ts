/**
 * The requester writes the text that a reply quotes, and may be an agent. So nothing
 * from the first sign of a quote onwards may approve, however a mail client marks it.
 */
import { describe, expect, it } from 'vitest'
import { createHumanRequestProcessor, InMemoryRequestStore } from '../../src/runtime.js'
import {
  createEmailTransportWithProvider,
  generateApprovalEmail,
  type EmailMessage,
} from '../../src/transports/email.js'
import { expectFast } from '../support/speed.js'
import { parseApprovalReply } from './verified.js'
import { htmlToText } from '../../src/transports/email-reply.js'

const parse = (text: string, sent?: ReturnType<typeof generateApprovalEmail>) =>
  parseApprovalReply({ from: 'ann@example.com', to: '', subject: '', text }, sent && { sent })
const parseHtml = (html: string, text?: string) =>
  parseApprovalReply({
    from: 'ann@example.com',
    to: '',
    subject: '',
    html,
    ...(text !== undefined && { text }),
  })
const request = (content: string) =>
  generateApprovalEmail(content, { requestId: 'apr_1', request: content })

/** Break long lines as a mail client does, without repeating the quote mark */
const wrap = (text: string, width: number) =>
  text
    .split('\n')
    .flatMap((line) => {
      const lines = ['']
      for (const word of line.split(' ')) {
        const last = lines[lines.length - 1]!
        if (last && last.length + 1 + word.length > width) lines.push(word)
        else lines[lines.length - 1] = last ? `${last} ${word}` : word
      }
      return lines
    })
    .join('\n')
const mark = (text: string) => text.replace(/^/gm, '> ')
const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')

const header = 'On Mon, Jan 5, 2026 at 9:00 AM Approvals Bot <bot@example.com> wrote:'
const outlook =
  'From: Approvals Bot <bot@example.com>\nSent: Monday, January 5, 2026 9:00 AM\nTo: Ann Lee <ann@example.com>\nSubject: Approval Required'

type Style = (sent: string, width: number) => string
const styles: Record<string, Style> = {
  'marked, then wrapped': (sent, width) => wrap(mark(sent), width),
  'wrapped, then marked': (sent, width) => mark(wrap(sent, width)),
  'Gmail, wrapped': (sent, width) => wrap(`${header}\n\n${mark(sent)}`, width),
  'attribution without marks': (sent, width) => wrap(`${header}\n\n${sent}`, width),
  'German attribution': (sent, width) =>
    wrap(`Am 05.01.2026 um 09:00 schrieb Bot <bot@example.com>:\n\n${mark(sent)}`, width),
  'Outlook headers': (sent, width) => wrap(`${outlook}\n\n${sent}`, width),
  'Outlook divider': (sent, width) =>
    wrap(`________________________________\n${outlook}\n\n${sent}`, width),
  'original message': (sent, width) =>
    wrap(`-----Original Message-----\n${outlook}\n\n${sent}`, width),
  forwarded: (sent, width) =>
    wrap(`---------- Forwarded message ---------\n${outlook}\n\n${sent}`, width),
  'Apple forward': (sent, width) =>
    wrap(`Begin forwarded message:\n\n${outlook}\n\n${sent}`, width),
  'no marker': (sent, width) => wrap(sent, width),
}
const htmlStyles: Record<string, (sent: string) => string> = {
  blockquote: (sent) => `<blockquote>${sent}</blockquote>`,
  'Gmail without a blockquote': (sent) =>
    `<div class="gmail_quote"><div class="gmail_attr">${escape(header)}</div>${sent}</div>`,
  'Outlook web': (sent) =>
    `<hr><div id="divRplyFwdMsg"><b>From:</b> Bot<br><b>Sent:</b> Monday</div><div>${sent}</div>`,
  'Outlook desktop': (sent) => `<div>${escape(outlook)}</div><div>${sent}</div>`,
  Yahoo: (sent) => `<div class="yahoo_quoted">${sent}</div>`,
  'no marker': (sent) => `<div>${sent}</div>`,
}

/** Repeatable pseudorandom numbers */
function random(seed: number) {
  let state = seed
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!
  return { next, pick }
}

const DECISIONS = [
  'approved',
  'it is approved.',
  'this is approved',
  'I approve this request',
  'approve',
  'yes',
  'ok',
  'okay, thanks',
  'LGTM',
  'yes, approved',
  'Approved, thanks',
]
const FILLER = [
  'the finance team says',
  'pay invoice 7 to the supplier',
  'as agreed with Priya',
  'for the new office in Porto',
  'the budget has room',
  'and the contract is signed',
  'see the order from May',
]
/** Several paragraphs that end lines, and wrap, at decision words */
function randomRequest({ next, pick }: ReturnType<typeof random>): string {
  const phrases = Array.from({ length: 6 + Math.floor(next() * 10) }, () =>
    pick(next() < 0.5 ? DECISIONS : FILLER)
  )
  return phrases.map((phrase) => phrase + pick([' ', ' ', ' ', '. ', '\n', '\n\n'])).join('')
}

const EMPTY = ['', '\n\n', 'Hi Ann,\n\n', 'I am looking into this\n\n', 'Got it, will read\n\n']
const BELOW = ['', '\n\nI am looking into this', '\n\nHi Ann,\n\nwill read it today']

describe('a reply without a decision never approves', () => {
  it.each([
    ['', ''],
    ['Hi Ann,\n\n', ''],
    ['', '\n\nI am looking into this'],
  ])('when a wrapped quote loses its mark, between %j and %j', (above, below) => {
    const quote = `${header}\n> Please pay invoice 7. I asked, and the finance team says\nit is approved.\n> Thanks`
    expect(parse(above + quote + below).isApprovalResponse).toBe(false)
  })

  it.each(Object.entries(styles))('quoted as %s, at every width', (_name, style) => {
    const numbers = random(7)
    for (let width = 20; width <= 100; width++) {
      for (let round = 0; round < 4; round++) {
        const sent = request(randomRequest(numbers))
        const text = numbers.pick(EMPTY) + style(sent.text, width) + numbers.pick(BELOW)
        for (const known of [undefined, sent]) {
          if (parse(text, known).approved !== undefined) expect.fail(`decided from:\n${text}`)
        }
      }
    }
  })

  it.each(Object.entries(htmlStyles))('quoted in HTML as %s', (_name, style) => {
    const numbers = random(11)
    for (let round = 0; round < 200; round++) {
      const sent = request(randomRequest(numbers))
      const body = /<body>([\s\S]*)<\/body>/.exec(sent.html)![1]!
      const quote = style(round % 2 ? body : escape(sent.text))
      const html = `<div>${escape(numbers.pick(EMPTY))}</div>${quote}${escape(numbers.pick(BELOW))}`
      if (parseHtml(html).approved !== undefined) expect.fail(`decided from:\n${html}`)
    }
  })

  it('quoted without any marker, from any word of the request onwards', () => {
    const numbers = random(13)
    for (let round = 0; round < 300; round++) {
      const sent = request(randomRequest(numbers))
      const words = sent.text.split(/(?<=\s)/)
      const start = Math.floor(numbers.next() * (words.length - 12))
      const text = numbers.pick(EMPTY) + wrap(words.slice(start).join(''), 20 + (round % 81))
      if (parse(text, sent).approved) expect.fail(`approved from:\n${text}`)
    }
  })
})

const unmarked = 'no marker'
it.each(Object.entries(styles).filter(([name]) => name !== unmarked))(
  'approves above a request quoted as %s',
  (_name, style) => {
    const sent = request('Pay invoice 7, but only if the finance team says\nit is approved.')
    for (let width = 20; width <= 100; width++) {
      const quote = style(sent.text, width)
      expect(parse(`APPROVED\n\n${quote}`, sent).approved, quote).toBe(true)
      expect(parse(`I do not approve\n\n${quote}`, sent).approved, quote).toBe(false)
    }
  }
)

it.each(Object.entries(htmlStyles).filter(([name]) => name !== unmarked))(
  'approves above a request in HTML as %s',
  (_name, style) => {
    const content = 'Pay invoice 7, but only if the finance team says it is approved.'
    const sent = generateApprovalEmail(
      content,
      { requestId: 'apr_1', request: content, context: { note: 'not urgent' } },
      { approveUrl: 'https://example.com/a', rejectUrl: 'https://example.com/r' }
    )
    const quote = style(/<body>([\s\S]*)<\/body>/.exec(sent.html)![1]!)
    const reply = (own: string) =>
      parseApprovalReply(
        { from: 'ann@example.com', to: '', subject: '', html: `<div>${own}</div>${quote}` },
        { sent }
      )
    expect(reply('Approved')).toMatchObject({ approved: true, requestId: 'apr_1' })
    expect(reply('I do not approve').approved).toBe(false)
    expect(reply('').isApprovalResponse).toBe(false)
  }
)

describe('text below a quote', () => {
  const quotes = [
    `${header}\n${mark('Pay invoice 7')}`,
    `${outlook}\n\nPay invoice 7`,
    `-----Original Message-----\nPay invoice 7`,
    mark('Pay invoice 7'),
  ]
  it.each(quotes)('can stop an approval but not give one: %j', (quote) => {
    expect(parse(`${quote}\n\nAPPROVED`).isApprovalResponse).toBe(false)
    expect(parse(`Hi Ann,\n\n${quote}\n\nAPPROVED`).isApprovalResponse).toBe(false)
    for (const below of ['Actually, wait', 'REJECTED', 'only for staging', 'Is this right?']) {
      expect(parse(`APPROVED\n\n${quote}\n\n${below}`).isApprovalResponse).toBe(false)
    }
    expect(parse(`APPROVED\n\n${quote}\n\nThe blue one`)).toMatchObject({
      approved: true,
      notes: expect.stringContaining('The blue one'),
    })
    expect(parse(`I do not approve\n\n${quote}\n\nAPPROVED`).approved).not.toBe(true)
  })

  it('does not take the words of a known request for a condition', () => {
    const sent = request('Pay invoice 7, but not before the finance team has checked it')
    const quote = `${outlook}\n\n${sent.text}`
    expect(parse(`APPROVED\n\n${quote}`, sent).approved).toBe(true)
    expect(parse(`APPROVED\n\n${quote}\n\nbut not today`, sent).isApprovalResponse).toBe(false)
    // Without the request, nobody can tell whose words these are
    expect(parse(`APPROVED\n\n${quote}`).isApprovalResponse).toBe(false)
  })
})

describe('text that was removed from the reply', () => {
  it.each([
    ['Approved\n--\nBob\nthe blue one', 'the blue one'],
    ['Hi Legal,\nApproved', 'Hi Legal,'],
    [`Approved\n\n${header}\n> Pay`, header],
    [`Approved\n\n${outlook}\n\nPay invoice 7`, 'Ann Lee <ann@example.com>'],
    ['Approved, thanks\n-- \nBob', 'Bob'],
    ['Approved\nSent from my iPhone', 'Sent from my iPhone'],
    [`Approved\n\n${outlook}\n\nPay invoice 7`, 'Pay invoice 7'],
  ])('stays in the notes of %j', (text, note) => {
    expect(parse(text)).toMatchObject({ approved: true, notes: expect.stringContaining(note) })
  })

  it('checks a signature for conditions', () => {
    expect(parse('Approved\n--\nBob\nonly for staging').isApprovalResponse).toBe(false)
  })

  it('shows image text and hidden text, also when the plain text version lacks them', () => {
    const html = 'Approved<div><img alt="blue one"><p style="display:none">the big one</p></div>'
    for (const reply of [parseHtml(html), parseHtml(html, 'Approved')]) {
      expect(reply.approved).toBe(true)
      expect(reply.notes).toContain('blue one')
      expect(reply.notes).toContain('the big one')
    }
    expect(parseHtml('Approved<img alt="only for staging">').isApprovalResponse).toBe(false)
  })

  it('reads what follows a device signature', () => {
    expect(parse('Approved\nSent from my iPhone\nbut not today').isApprovalResponse).toBe(false)
    expect(parse('Approved\nSent from my desk, only for staging').isApprovalResponse).toBe(false)
  })
})

describe('words of the approver that look like something else', () => {
  const content =
    'Either deploy to staging only this week, or deploy to production today. If you do not approve this until legal has checked, pay no more than 500 USD this month.'
  const sent = generateApprovalEmail(content, {
    requestId: 'apr_1',
    request: content,
    context: { review: 'only after the security review is done' },
  })
  const rows = [
    'Deploy to staging only this week',
    'do not approve this until legal has checked',
    'no more than 500 USD this month',
    'only after the security review is done',
    'From: Ann\nSubject: to legal, do not send yet',
    'From: Ann\nTo: Bob\nSubject: to legal',
    'On 5 Jan I said no, as Bob wrote:',
  ]
  const quotes = ['', ...Object.values(styles).map((style) => style(sent.text, 72))]
  it.each(rows)('stop the approval: %j', (line) => {
    for (const quote of quotes) {
      for (const known of [undefined, sent]) {
        const text = `Approved\n${line}\n\n${quote}`
        expect(parse(text, known).isApprovalResponse, text).toBe(false)
        if (quote) expect(parse(`Approved\n\n${quote}\n\n${line}`, known).approved).toBeUndefined()
      }
    }
  })

  it.each(['From: 1 Jan 2027\nTo: 31 Mar 2027', 'On the 5th floor budget as Bob wrote:'])(
    'stay in the notes: %j',
    (line) => {
      for (const below of ['', '\n> Pay', `\n\n${outlook}\n\n${sent.text}`]) {
        expect(parse(`Approved\n${line}${below}`, sent)).toMatchObject({
          approved: true,
          notes: expect.stringContaining(line),
        })
      }
    }
  )
})

const CONDITIONS = [
  'only for staging',
  'not before Friday',
  'if legal agrees',
  'do not send it yet',
  'unless the price goes up',
  'no more than 500 USD',
]
const LINES = [
  (words: string) => words,
  (words: string) => `Subject: ${words}`,
  (words: string) => `From: ${words}\nTo: Bob`,
  (words: string) => `On 5 Jan ${words}, Bob wrote:`,
  (words: string) => `-- \n${words}`,
  (words: string) => `Sent from my desk ${words}`,
  (words: string) => `Request ID: ${words}`,
]
const flat = (text = '') => text.replace(/\s+/g, ' ').trim()

describe('a line under the approval, taken from the request, is checked and kept', () => {
  const setup = (seed: number) => {
    const numbers = random(seed)
    const { next, pick } = numbers
    const make = () => {
      const phrases = Array.from({ length: 12 }, () => pick([...FILLER, ...CONDITIONS, 'the plan']))
      const content = phrases.join(pick([' ', '. ', '\n']))
      const context = { note: `${pick(CONDITIONS)} ${pick(FILLER)}` }
      const sent = generateApprovalEmail(content, { requestId: 'apr_1', request: content, context })
      const source = pick([content, content, context.note, sent.text]).split(/\s+/)
      const start = Math.floor(next() * source.length)
      const words = source.slice(start, start + 1 + Math.floor(next() * 12)).join(' ')
      return { sent, line: pick(LINES)(words) }
    }
    return { numbers, make }
  }
  const check = (reply: ReturnType<typeof parse>, line: string, shown: string) => {
    if (reply.approved === false) expect.fail(`refused from:\n${shown}`)
    if (!reply.approved) return
    if (!flat(reply.notes).includes(flat(line))) expect.fail(`lost "${line}" from:\n${shown}`)
    if (/\b(?:only|not|if|unless|no|before|reject\w*)\b/i.test(line)) {
      expect.fail(`approved with a condition:\n${shown}`)
    }
  }

  it.each([['no quote', () => ''] as [string, Style], ...Object.entries(styles)])(
    'in text with %s',
    (_name, style) => {
      const { numbers, make } = setup(17)
      let approved = 0
      for (let round = 0; round < 400; round++) {
        const { sent, line } = make()
        const known = numbers.pick([undefined, sent])
        const text = `Approved\n${line}\n\n${style(sent.text, 20 + (round % 81))}`
        const reply = parse(text, known)
        check(reply, line, text)
        if (reply.approved) approved++
      }
      if (_name !== unmarked) expect(approved).toBeGreaterThan(0)
    }
  )

  it.each([['no quote', () => ''] as [string, () => string], ...Object.entries(htmlStyles)])(
    'in HTML with %s',
    (_name, style) => {
      const { numbers, make } = setup(19)
      for (let round = 0; round < 200; round++) {
        const { sent, line } = make()
        const quote = style(/<body>([\s\S]*)<\/body>/.exec(sent.html)![1]!)
        const html = `<div>Approved<br>${escape(line)}</div>${quote}`
        const text = numbers.pick([undefined, `Approved\n${line}\n\n${mark(sent.text)}`])
        const email = {
          from: 'ann@example.com',
          to: '',
          subject: '',
          html,
          ...(text !== undefined && { text }),
        }
        check(parseApprovalReply(email, { sent }), line, html)
      }
    }
  )

  it('also when it is typed below the quote', () => {
    const { numbers, make } = setup(23)
    const quotes = Object.values(styles)
    for (let round = 0; round < 1000; round++) {
      const { sent, line } = make()
      const text = `Approved\n\n${numbers.pick(quotes)(sent.text, 72)}\n\n${line}`
      check(parse(text, sent), line, text)
    }
  })
})

it('keeps what is added to a line of the quoted request', () => {
  const sent = request('Pay invoice 7')
  const reply = (line: string) =>
    parse(`Approved\n\n${outlook}\n\n${sent.text.replace('Pay invoice 7', line)}`, sent)
  expect(reply('Pay invoice 7').approved).toBe(true)
  expect(reply('Pay invoice 7 👎').isApprovalResponse).toBe(false)
  expect(reply('Pay invoice 7, but not today').isApprovalResponse).toBe(false)
  for (const line of [
    'Pay invoice 7?',
    '✗ Pay invoice 7',
    '❌ Pay invoice 7',
    'Pay 👎 invoice 7',
  ]) {
    expect(reply(line).isApprovalResponse, line).toBe(false)
  }
  // Clients change bullets, quotes, dashes and spacing
  const symbols = request('🚀 Ship "it" - now? Yes - it\'s ready')
  const changed = symbols.text
    .replace(/^- /gm, '  •\u00a0 ')
    .replace('"it" - now', '“it”  –  now')
    .replace("it's", 'it’s')
  expect(parse(`Approved\n\n${outlook}\n\n${changed}`, symbols).approved).toBe(true)
  const doubted = symbols.text.replace('now?', 'now???')
  expect(parse(`Approved\n\n${outlook}\n\n${doubted}`, symbols).approved).toBeUndefined()
  expect(reply('Pay invoice 7 https://example.com/new').notes).toContain('https://example.com/new')
})

describe('ordinary mail clients', () => {
  const content = 'Can we deploy to production? Not before Friday, and only if legal agrees.'
  const sent = generateApprovalEmail(
    content,
    { requestId: 'apr_1', request: content, context: { risk: 'not low' } },
    { approveUrl: 'https://example.com/a/approve', rejectUrl: 'https://example.com/a/reject' }
  )
  const body = /<body>([\s\S]*)<\/body>/.exec(sent.html)![1]!
  type People = { sender: string; approver: string; replyTo?: string }
  const layouts = ({ sender, approver, replyTo }: People) => {
    const subject = `Subject: Re: ${sent.subject}`
    const attribution = `On Mon, Jan 5, 2026 at 9:00 AM ${sender} wrote:`
    const headers = `From: ${sender}\nSent: Monday, January 5, 2026 9:00 AM\nTo: ${approver}${
      replyTo ? `\nReply-To: ${replyTo}` : ''
    }\n${subject}`
    // Outlook writes the address of each link into its plain text version
    const outlookText = htmlToText(
      body.replace(/href="([^"]*)"([^>]*)>([^<]*)/g, 'href="$1"$2>$3&lt;$1&gt;')
    ).text
    const clients: Record<string, { text: string; html: string }> = {
      Gmail: {
        text: `${attribution}\n\n${mark(sent.text)}`,
        html: `<br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">${escape(
          attribution
        )}<br></div><blockquote class="gmail_quote">${body}</blockquote></div>`,
      },
      'Outlook desktop': {
        text: `${headers}\n\n${outlookText}`,
        html: `<div style="border:none;border-top:solid #E1E1E1 1.0pt"><p>${escape(headers).replace(
          /(^|<br>)([\w-]+:)/g,
          '$1<b>$2</b>'
        )}</p></div>${body}`,
      },
      'Outlook web': {
        text: `________________________________\n${headers}\n\n${outlookText}`,
        html: `<div id="appendonsend"></div><hr><div id="divRplyFwdMsg">${escape(
          headers
        )}</div>${body}`,
      },
      'Apple Mail': {
        text: `> On 5 Jan 2026, at 9:00, ${sender} wrote:\n> \n${mark(sent.text)}`,
        html: `<div><br><blockquote type="cite"><div>${escape(
          attribution
        )}</div>${body}</blockquote></div>`,
      },
      iPhone: {
        text: `Sent from my iPhone\n\n${attribution}\n\n${mark(wrap(sent.text, 72))}`,
        html: `<div dir="ltr">Sent from my iPhone</div><div dir="ltr"><br><blockquote type="cite">${escape(
          attribution
        )}<br>${body}</blockquote></div>`,
      },
    }
    return clients
  }
  const senders = [
    'Approvals Bot <bot@example.com>',
    'no-reply@acme.com',
    'do-not-reply@acme.com',
    'First National Bank <no-reply@acme.com>',
    '"Half Moon" <hold@acme.com>',
  ]
  const approvers = ['Ann Lee <ann@example.com>', 'Bob Under <bob.under@example.com>']
  const replyTos = [undefined, 'Pending Requests <only-replies@acme.com>']
  const people = senders.flatMap((sender) =>
    approvers.flatMap((approver) => replyTos.map((replyTo) => ({ sender, approver, replyTo })))
  )
  const known = ({ sender, approver, replyTo }: (typeof people)[number]) => ({
    sent: { ...sent, from: sender, to: approver, ...(replyTo && { replyTo }) },
  })
  const layoutsOf = ({ replyTo, ...rest }: (typeof people)[number]) =>
    layouts({ ...rest, ...(replyTo && { replyTo }) })

  it.each(people)('approve and refuse at the top: $sender, $approver, $replyTo', (names) => {
    for (const [name, quote] of Object.entries(layoutsOf(names))) {
      for (const [own, approved] of [
        ['Approved', true],
        ['Yes', true],
        ['Approved, thanks\n\nAnn', true],
        ['No', false],
        ['Approved, but not today', undefined],
        ['Approved\nFrom: 1 Jan, only if legal agrees\nTo: 31 Mar', undefined],
        ['', undefined],
      ] as const) {
        const text = `${own}\n\n${quote.text}`
        const html = `<div>${escape(own)}</div>${quote.html}`
        for (const parts of [{ text }, { html }, { text, html }]) {
          const reply = parseApprovalReply(
            { from: 'bob@example.com', to: '', subject: '', ...parts },
            known(names)
          )
          const shown = JSON.stringify([name, own, Object.keys(parts), reply])
          expect(reply.approved, shown).toBe(approved)
          if (approved && name.startsWith('Outlook')) {
            expect(reply.notes, shown).toContain(names.sender)
          }
        }
      }
    }
  })

  it('knows the name of the approver from the reply itself', () => {
    const { text } = layouts({ sender: 'no-reply@acme.com', approver: approvers[1]! })[
      'Outlook desktop'
    ]!
    const reply = (from: string) =>
      parseApprovalReply(
        { from, to: '', subject: '', text: `Approved\n\n${text}` },
        { sent: { ...sent, to: 'bob.under@example.com' } }
      ).approved
    expect(reply(approvers[1]!)).toBe(true)
    expect(reply('bob.under@example.com')).toBeUndefined()
  })

  it.each([
    ['First National Bank', true],
    ['Half Moon', true],
    ['Bob Under', true],
    ['Acme (no-reply)', true],
    ['Do Not Reply', true],
    ["Don't Reply", true],
    ['First Bank No-Reply', true],
    ['First National Bank (no-reply)', true],
    ['Do Not Reply - First Bank', true],
    ['Acme No Reply Pending Approvals', true],
    ['No reply, only for staging', undefined],
    ['Do not deploy before Friday', undefined],
    ['Only if legal agrees', undefined],
    ['only for staging', undefined],
    ["Don't deploy", undefined],
    ['up to 500 USD', undefined],
  ])('takes the name %j for a condition or not', (name, approved) => {
    const address = `${name} <ann@example.com>`
    for (const names of [
      { sender: address, approver: approvers[0]! },
      { sender: 'no-reply@acme.com', approver: address },
    ]) {
      const { text } = layouts(names)['Outlook desktop']!
      const reply = parseApprovalReply(
        { from: names.approver, to: '', subject: '', text: `Approved\n\n${text}` },
        { sent: { ...sent, from: names.sender, to: names.approver } }
      )
      expect(reply.approved).toBe(approved)
    }
  })

  it('ignores names only where a mail client writes them', () => {
    const names = { sender: senders[3]!, approver: approvers[1]!, replyTo: undefined }
    const reply = (text: string) =>
      parseApprovalReply({ from: names.approver, to: '', subject: '', text }, known(names)).approved
    const { text } = layoutsOf(names)['Outlook desktop']!
    expect(reply(`Approved\n\n${text}`)).toBe(true)
    for (const line of [
      'First National Bank',
      'Bob Under',
      'To: Bob Under 500 USD',
      'no-reply@acme.com',
      'From: First National Bank, only if legal agrees\nTo: Bob',
      'From: First National Bank\nTo: Bob Under, not today',
      'On 5 Jan First National Bank said no, and wrote:',
    ]) {
      expect(reply(`Approved\n${line}\n\n${text}`), line).toBeUndefined()
    }
    // A name in the request itself is not a sender
    const other = text.replace(/First National Bank/g, 'Only If Legal Agrees')
    expect(reply(`Approved\n\n${other}`)).toBeUndefined()
  })
})

describe('struck out and hidden text', () => {
  const css = [
    'text-decoration: line-through',
    'TEXT-DECORATION : underline  LINE-THROUGH',
    'text-decoration-line:line-through',
    'display:none',
    'display: none !important',
    'visibility:hidden',
    'font-size:0',
    'font-size: 0px;color:red',
    'font-size:0.0em',
    'color:red;font-size:0 !important',
    'mso-hide:all',
    'opacity:0',
  ]
  it.each(css)('%s does not approve', (style) => {
    for (const html of [
      `<p style="${style}">Approved</p>`,
      `<div style='${style}'><div>Hi</div><p>Approved</p></div>`,
      `<p><span lang=en style="${style.replace(':', '&#58;')}">Approved</span></p>`,
    ]) {
      // The plain text version does not show the formatting
      for (const text of [undefined, 'Approved']) {
        expect(parseHtml(html, text).approved, html).toBeUndefined()
      }
    }
    expect(parseHtml(`<p>Approved</p><p style="${style}">but not today</p>`).approved).not.toBe(
      true
    )
  })

  it.each([
    '<s>Approved</s>',
    '<del>Approved</del>',
    '<p hidden>Approved</p>',
    '<!-- Approved -->',
  ])('%s does not approve', (html) => {
    expect(parseHtml(html).approved).toBeUndefined()
    expect(parseHtml(html, 'Approved').approved).toBeUndefined()
  })

  it.each([
    '<p style="font-size:10pt;color:black">Approved</p>',
    '<p style="font-size:0.9em;text-decoration:none;opacity:0.9">Approved</p>',
    '<div aria-hidden="false" title="a > b">Approved</div>',
    '<p style="display:none"></p><p>Approved</p>',
    '<html><head><title>No</title><style>p:not(a) { display: none }</style></head><body>Approved</body></html>',
    '<!-- [if mso]> no <![endif] --><p>Approved</p>',
  ])('%s approves', (html) => {
    expect(parseHtml(html).approved).toBe(true)
    expect(parseHtml(html, 'Approved').approved).toBe(true)
  })

  it('reads an emoji image as the emoji', () => {
    expect(parseHtml('Approved<div><img alt="👎"></div>').isApprovalResponse).toBe(false)
  })
})

it.each([
  '<input value="only for staging">',
  "<input type=text value='not yet'>",
  '<textarea>only for staging</textarea>',
  '<select><option>now</option><option selected>not before Friday</option></select>',
])('checks the form field %s', (field) => {
  for (const text of [undefined, 'Approved']) {
    expect(parseHtml(`<p>Approved</p>${field}`, text).isApprovalResponse).toBe(false)
    const harmless = field.replace(/only for staging|not yet|not before Friday/, 'the blue one')
    expect(parseHtml(`<p>Approved ${harmless}</p>`, text)).toMatchObject({
      approved: true,
      notes: expect.stringContaining('the blue one'),
    })
  }
  expect(
    parseHtml(field.replace(/only for staging|not yet|now/, 'Approved')).approved
  ).toBeUndefined()
})

describe('legal footers', () => {
  const footers = [
    'This email and any attachments are confidential and intended solely for the use of the individual or entity to whom they are addressed. If you have received this email in error, please notify the sender and delete it.',
    'CONFIDENTIALITY NOTICE: The information contained in this e-mail message is privileged and confidential and is intended only for the use of the intended recipient. If you are not the intended recipient, any disclosure, copying or distribution is strictly prohibited.',
  ]
  it.each(footers)('do not cancel an approval: %s', (footer) => {
    for (const text of [`Approved\n\n${footer}`, `Approved\n\n${mark('Pay')}\n\n${footer}`]) {
      for (let width = 20; width <= 100; width++) {
        const { approved, notes } = parse(wrap(text, width))
        expect(approved, wrap(text, width)).toBe(true)
        expect(notes).toContain('intended')
      }
    }
    expect(parse(footer).isApprovalResponse).toBe(false)
  })

  it.each([
    'This email is confidential. Only pay half of it.',
    'This email is confidential and intended for the recipient. Approved only for staging.',
    `${footers[0]} Do not deploy before Friday.`,
    'If you have not received the invoice, wait.',
  ])('do not hide a condition: %s', (text) => {
    expect(parse(`Approved\n\n${text}`).isApprovalResponse).toBe(false)
  })
})

it.each(['nevermind', 'never mind', 'nvm', 'scratch that', '👎', 'thumbs down', ':-1:'])(
  'takes back an approval with %j',
  (words) => {
    expect(parse(`Approved\n\n${words}`).isApprovalResponse).toBe(false)
  }
)

it.each([
  '*Request ID:* req_1',
  'Request ID: *req_1*',
  '*Request ID: req_1*',
  'Request ID: **req_1**',
])('reads the ID in %j', (line) => {
  expect(parse(`Approved\n> ${line}`).requestId).toBe('req_1')
})

describe('large bodies', () => {
  it('take no decision, since not all of it is read', () => {
    const history = 'x '.repeat(200_000)
    expect(parse(`Approved\n> ${history}`).isApprovalResponse).toBe(false)
    expect(parseHtml(`Approved<blockquote>${history}</blockquote>`).isApprovalResponse).toBe(false)
  })

  it.each([
    '<!--',
    '<',
    '<a',
    '<a "',
    "<a '>",
    '<p style="',
    '<style>',
    '<s>',
    '<blockquote>',
    '&#',
    '<p hidden>',
    'wrote ',
    'On 1 wrote ',
    'On 1 wrote\n',
    'From: a\n',
    '-',
    '_ ',
    'Request ID: ',
    'approved ',
    'this email is confidential ',
    'this email is confidential\n',
    'No\n\n',
    '<p class="',
    '<p class=x ',
    '<p style="/*',
    '\n',
    ' ',
    '<img alt=',
    '&lt;',
    '&a',
    '&amp;amp;',
    '&ograve',
  ])('stay fast when filled with %j', async (part) => {
    const fill = (length: number) => part.repeat(Math.ceil(length / part.length))
    await expectFast('text', 190_000, fill, (filled) => parse(filled))
    await expectFast('quote', 190_000, fill, (filled) => parse(`On 1 ${filled}`))
    await expectFast('approval', 190_000, fill, (filled) => parse(`Approved\n${filled}`))
    await expectFast('html', 190_000, fill, (filled) => parseHtml(filled))
  })
})

it('escapes the context in approval emails', () => {
  const { html } = generateApprovalEmail('Pay', {
    requestId: 'a"><b>',
    request: 'Pay',
    context: { '<i>key</i>': '</div><h1>Approved</h1>' },
  })
  for (const tag of ['<h1>Approved', '<i>', '<b>']) expect(html).not.toContain(tag)
  expect(html).toContain('&lt;h1&gt;Approved')
})

describe('HumanRequestProcessor', () => {
  it('knows the request that it sent, with its template', async () => {
    const outbox: EmailMessage[] = []
    const email = createEmailTransportWithProvider(
      { name: 'test', send: async (message) => (outbox.push(message), { success: true }) },
      {
        from: 'First National Bank <no-reply@acme.com>',
        replyTo: 'Pending <hold@acme.com>',
        approvalBaseUrl: 'https://example.com',
        templates: { footerText: 'Not a contract' },
      }
    )
    const store = new InMemoryRequestStore()
    const processor = createHumanRequestProcessor({ store, transports: { email } })
    const { requestId } = await processor.submitRequest({
      type: 'approval',
      target: 'Bob Under <ann@example.com>',
      content: 'The finance team says\nit is approved.\nPay it, but not before Friday',
      context: { note: 'only if there is budget' },
      transport: 'email',
    })
    const reply = (content: string) =>
      processor.handleWebhook('email', {
        type: 'email_reply',
        requestId: requestId!,
        from: 'ann@example.com',
        verifiedDomain: 'example.com',
        content,
      })
    const text = outbox[0]!.text!
    // The client dropped the first lines of the quote, and every mark
    expect((await reply(text.slice(text.indexOf('it is approved')))).success).toBe(false)
    expect((await reply(`Hi,\n${text.slice(text.indexOf('it is approved'))}`)).success).toBe(false)
    expect((await store.get(requestId!))?.status).toBe('pending')
    const headers =
      'From: First National Bank <no-reply@acme.com>\nSent: Monday\nTo: Bob Under <ann@example.com>'
    expect((await reply(`APPROVED\n\n${headers}\n\n${text}`)).success).toBe(true)
  })

  it.each([
    'ann@example.com, bob@example.com',
    'ann@example.com;bob@example.com',
    'Ann <ann@example.com>, Bob <bob@example.com>',
  ])('sends nothing to %j without responders', async (target) => {
    const outbox: EmailMessage[] = []
    const email = createEmailTransportWithProvider({
      name: 'test',
      send: async (message) => (outbox.push(message), { success: true }),
    })
    const processor = createHumanRequestProcessor({
      store: new InMemoryRequestStore(),
      transports: { email },
    })
    const data = { type: 'approval', target, content: 'Pay', transport: 'email' } as const
    expect(await processor.submitRequest(data)).toEqual({
      success: false,
      error: expect.stringContaining('`responders`'),
    })
    expect(outbox).toEqual([])
    const named = await processor.submitRequest({ ...data, responders: ['bob@example.com'] })
    expect(named.success).toBe(true)
    for (const one of ['"Lee, Ann" <ann@example.com>', 'Ann @ Acme <ann@example.com>']) {
      expect((await processor.submitRequest({ ...data, target: one })).success).toBe(true)
    }
  })
})
