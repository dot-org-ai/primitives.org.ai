/** Headers and bodies come from outside, so no input may take long to read. */
import { describe, expect, it, vi } from 'vitest'
import { createHumanRequestProcessor, InMemoryRequestStore } from '../../src/runtime.js'
import {
  createEmailTransportWithProvider,
  generateApprovalEmail,
} from '../../src/transports/email.js'
import { expectFast } from '../support/speed.js'
import { parseApprovalReply } from './verified.js'
import { computeHmacSha256Hex, createSlackTransport } from '../../src/transports/slack.js'
import { readApprovalDecision } from '../../src/utils/decision.js'

const LENGTH = 200_000
vi.setConfig({ testTimeout: 120_000 })
const PARTS = [
  ' ',
  '\t',
  '\n',
  '\u2028',
  ',',
  ';',
  ':',
  '.',
  '!',
  '-',
  '_',
  '*',
  '"',
  "'",
  '@',
  '<',
  '>',
  'a',
  'a ',
  ' ,',
  '" ',
  '"<',
  '<>',
  '<a',
  'a@',
  '@a.',
  'a.',
  '&#',
  '/*',
  'no ',
  'no\n',
  "n't",
]
/** Text around the repeated part, so that a pattern starts to match and then fails */
const FRAMES: Array<[before: string, after: string]> = [
  ['', ''],
  ['x', ', <ann@example.com>'],
  ['"x', '" <ann@example.com'],
  ['Approved', 'x'],
  ['No', '\u2028x'],
  ['No', 'x\u2028x'],
  ['Hi ', 'x\nApproved'],
  ['Approved\n> Request ID: ', 'a'],
  ['Approved\nFrom: ', '\nTo: Bob\nx'],
  ['Approved\nOn 1 ', ' wrote:\n> x'],
]
const fill = (part: string, [before, after]: [string, string], whole: number) => {
  const length = whole - before.length - after.length
  return before + part.repeat(Math.ceil(length / part.length)).slice(0, length) + after
}

const sent = {
  ...generateApprovalEmail('Pay', { requestId: 'req_1', request: 'Pay' }),
  from: 'First National Bank <no-reply@example.com>',
}
const email = { from: 'Ann <ann@example.com>', to: '', subject: '' }

describe.each(PARTS)('stays fast with %j repeated', (part) => {
  it('in headers', async () => {
    const text = 'Approved\n\nFrom: Bob\nTo: Ann\n\nPay'
    for (const frame of FRAMES) {
      const fast = (label: string, read: (value: string) => unknown) =>
        expectFast(`${label} ${frame[0]}`, LENGTH, (length) => fill(part, frame, length), read)
      await fast('From', (value) =>
        parseApprovalReply({ ...email, from: `${value} <ann@example.com>`, text }, { sent })
      )
      await fast('Subject', (value) => parseApprovalReply({ ...email, subject: value, text }))
      for (const key of ['from', 'to', 'replyTo', 'subject', 'text'] as const) {
        await fast(`sent ${key}`, (value) =>
          parseApprovalReply({ ...email, text }, { sent: { ...sent, [key]: value } })
        )
      }
    }
  }, 120_000)

  it('in bodies', async () => {
    for (const frame of FRAMES) {
      const fast = (label: string, read: (value: string) => unknown) =>
        expectFast(`${label} ${frame[0]}`, LENGTH, (length) => fill(part, frame, length), read)
      await fast('text', (value) => parseApprovalReply({ ...email, text: value }, { sent }))
      await fast('html', (value) => parseApprovalReply({ ...email, html: value }, { sent }))
      await fast('decision', (value) => readApprovalDecision(value, value))
      await fast('style', (value) => {
        const html = `<p style="${value.replace(/"/g, '')}">x</p>`.slice(0, LENGTH)
        return parseApprovalReply({ ...email, html })
      })
    }
  }, 120_000)

  it('in requests and webhooks', async () => {
    const slack = createSlackTransport({ botToken: 't', signingSecret: 's' })
    const provider = { name: 'test', send: async () => ({ success: true }) }
    const processor = createHumanRequestProcessor({
      store: new InMemoryRequestStore(),
      transports: { slack, email: createEmailTransportWithProvider(provider) },
    })
    const data = { type: 'approval', content: 'Pay', transport: 'email' } as const
    const { requestId = '' } = await processor.submitRequest({ ...data, target: 'ann@example.com' })
    const timestamp = String(Math.floor(Date.now() / 1000))
    for (const frame of FRAMES) {
      const fast = <Input>(
        label: string,
        input: (value: string) => Promise<Input>,
        read: (input: Input) => unknown
      ) =>
        expectFast(
          `${label} ${frame[0]}`,
          LENGTH,
          (length) => input(fill(part, frame, length)),
          async (given) => read(await given)
        )
      const asIs = async (value: string) => value
      await fast('target', asIs, (value) => processor.submitRequest({ ...data, target: value }))
      await fast('responder', asIs, (value) =>
        processor.submitRequest({ ...data, target: 'a@b.co', responders: [value] })
      )
      await fast('reply', asIs, (value) =>
        processor.handleWebhook('email', {
          type: 'email_reply',
          requestId,
          from: value,
          verifiedDomain: value,
        })
      )
      const signed = async (value: string) => {
        const body = `payload=${encodeURIComponent(
          JSON.stringify({
            type: 'block_actions',
            user: { id: value },
            actions: [{ type: 'button', action_id: value, value }],
          })
        )}`
        const signature = `v0=${await computeHmacSha256Hex(`v0:${timestamp}:${body}`, 's')}`
        const headers = { 'x-slack-signature': signature, 'x-slack-request-timestamp': timestamp }
        return { headers, body }
      }
      await fast('Slack', signed, (request) => processor.handleSlackWebhook(request))
    }
  }, 120_000)
})

it.each([
  ' ',
  '\t',
  '\n',
  '\r',
  '\u00a0',
  '\u2028',
  '\u2029',
  '\ufeff',
  '\n ',
  '\n>',
  '\u2028>',
  '> ',
])('stays fast when the text has many %j and there is an HTML version', (part) =>
  expectFast(
    JSON.stringify(part),
    LENGTH,
    (length) => fill(part, ['Approved\n', ''], length),
    (text) => parseApprovalReply({ ...email, text, html: '<p>Approved</p>' }, { sent })
  )
)

it.each([
  ['many', (index: number) => `<p>ab${index}`],
  ['many equal', () => '<p>ab'],
])('stays fast when %s lines appear only in the HTML version', async (_, line) => {
  // Each of them nearly matches everywhere in the text
  const fill = (length: number) => {
    const lines = Array.from({ length: Math.floor(length / 11) }, (_, index) => line(index))
    return {
      text: `Approved\n${'a'.repeat(length - 10)}`,
      html: `<p>Approved</p>${lines.join('')}`,
    }
  }
  await expectFast('both', 200_000, fill, (reply) =>
    expect(parseApprovalReply({ ...email, ...reply }).approved).toBe(true)
  )
})

it('stays fast when the request nearly matches the reply', async () => {
  const fill = (count: number) => ({
    request: `b ${'a '.repeat(count)}`,
    text: `Approved\n----\n${'a '.repeat(count * 2.2)}`,
  })
  await expectFast('near match', 45_000, fill, ({ request, text }) =>
    parseApprovalReply({ ...email, text }, { sent: { text: request, subject: request } })
  )
})
