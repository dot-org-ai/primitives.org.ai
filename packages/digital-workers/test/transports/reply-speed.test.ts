/** Headers and bodies come from outside, so no input may take long to read. */
import { describe, expect, it, vi } from 'vitest'
import { createHumanRequestProcessor, InMemoryRequestStore } from '../../src/runtime.js'
import {
  createEmailTransportWithProvider,
  generateApprovalEmail,
} from '../../src/transports/email.js'
import { parseApprovalReply } from './verified.js'
import { computeHmacSha256Hex, createSlackTransport } from '../../src/transports/slack.js'
import { readApprovalDecision } from '../../src/utils/decision.js'

const LENGTH = 200_000
/** Normal input takes under 0.4 s here. CI machines are slower, and bad patterns take minutes. */
const LIMIT_MS = 10_000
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
const fill = (part: string, [before, after]: [string, string]) => {
  const length = LENGTH - before.length - after.length
  return before + part.repeat(Math.ceil(length / part.length)).slice(0, length) + after
}

/** Uses Date, because performance.now() stands still during synchronous code in workerd */
function timed(label: string, run: () => unknown): void {
  const started = Date.now()
  run()
  const elapsed = Date.now() - started
  expect(elapsed, label).toBeLessThan(LIMIT_MS)
}

const sent = {
  ...generateApprovalEmail('Pay', { requestId: 'req_1', request: 'Pay' }),
  from: 'First National Bank <no-reply@example.com>',
}
const email = { from: 'Ann <ann@example.com>', to: '', subject: '' }

describe.each(PARTS)('stays fast with %j repeated', (part) => {
  it('in headers', () => {
    for (const frame of FRAMES) {
      const text = 'Approved\n\nFrom: Bob\nTo: Ann\n\nPay'
      const value = fill(part, frame)
      timed(`From ${frame[0]}`, () =>
        parseApprovalReply({ ...email, from: `${value} <ann@example.com>`, text }, { sent })
      )
      timed(`Subject ${frame[0]}`, () => parseApprovalReply({ ...email, subject: value, text }))
      for (const key of ['from', 'to', 'replyTo', 'subject', 'text'] as const) {
        timed(`sent ${key} ${frame[0]}`, () =>
          parseApprovalReply({ ...email, text }, { sent: { ...sent, [key]: value } })
        )
      }
    }
  }, 120_000)

  it('in bodies', () => {
    for (const frame of FRAMES) {
      const value = fill(part, frame)
      timed(`text ${frame[0]}`, () => parseApprovalReply({ ...email, text: value }, { sent }))
      timed(`html ${frame[0]}`, () => parseApprovalReply({ ...email, html: value }, { sent }))
      timed(`decision ${frame[0]}`, () => readApprovalDecision(value, value))
      const html = `<p style="${value.replace(/"/g, '')}">x</p>`.slice(0, LENGTH)
      timed(`style ${frame[0]}`, () => parseApprovalReply({ ...email, html }))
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
      const value = fill(part, frame)
      const body = `payload=${encodeURIComponent(
        JSON.stringify({
          type: 'block_actions',
          user: { id: value },
          actions: [{ type: 'button', action_id: value, value }],
        })
      )}`
      const signature = `v0=${await computeHmacSha256Hex(`v0:${timestamp}:${body}`, 's')}`
      const headers = { 'x-slack-signature': signature, 'x-slack-request-timestamp': timestamp }
      const calls: Array<[string, () => Promise<unknown>]> = [
        ['target', () => processor.submitRequest({ ...data, target: value })],
        [
          'responder',
          () => processor.submitRequest({ ...data, target: 'a@b.co', responders: [value] }),
        ],
        [
          'reply',
          () =>
            processor.handleWebhook('email', {
              type: 'email_reply',
              requestId,
              from: value,
              verifiedDomain: value,
            }),
        ],
        ['Slack', () => processor.handleSlackWebhook({ headers, body })],
      ]
      for (const [label, call] of calls) {
        const started = Date.now()
        await call()
        expect(Date.now() - started, `${label} ${frame[0]}`).toBeLessThan(LIMIT_MS)
      }
    }
  }, 120_000)
})

it('stays fast when many lines appear only in the HTML version', () => {
  const lines = (word: string) => Array.from({ length: 12_000 }, (_, i) => `${word}${i}`)
  const text = `Approved\n${'a'.repeat(150_000)}`
  const html = `<p>Approved</p>${lines('aaab')
    .map((line) => `<p>${line}`)
    .join('')}`
  timed('both', () => parseApprovalReply({ ...email, text, html }))
})

it('stays fast when the request nearly matches the reply', () => {
  const request = `b ${'a '.repeat(45_000)}`
  const text = `Approved\n----\n${'a '.repeat(99_000)}`
  timed('near match', () =>
    parseApprovalReply({ ...email, text }, { sent: { text: request, subject: request } })
  )
})
