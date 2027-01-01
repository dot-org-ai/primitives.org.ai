/** The ID that a caller gets must be the one that the message carries. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { approve } from '../src/approve.js'
import { ask } from '../src/ask.js'
import { sendViaTransport, type TransportRegistry } from '../src/transports.js'
import { createEmailTransportWithProvider } from '../src/transports/email.js'
import { createSlackTransport } from '../src/transports/slack.js'
import type { Worker } from '../src/types.js'

const slack = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json({ ok: true, ts: '1.2', channel: 'C1' })
)
beforeEach(() => {
  slack.mockClear()
  vi.stubGlobal('fetch', slack)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const ann = {
  id: 'ann',
  name: 'Ann',
  type: 'human',
  status: 'available',
  contacts: { slack: 'UANN', email: 'ann@example.com' },
  capabilities: {},
} as unknown as Worker

function setup() {
  const transports: TransportRegistry = new Map()
  createSlackTransport({ botToken: 't', signingSecret: 's' }).register(transports)
  const send = vi.fn(async (_message: { text?: string }) => ({ success: true, messageId: 'm' }))
  createEmailTransportWithProvider({ name: 'test', send }).register(transports)
  return { transports, send }
}
const posted = () => JSON.parse(String(slack.mock.calls.at(-1)![1].body))
const reportedId = (text: unknown) => /Request ID: (\S+)/.exec(String(text))![1]

// A context of the caller must not replace the ID
const context = { requestId: 'other', ticket: 1 }

it('sends the ID that ask() reports to Slack', async () => {
  const { transports } = setup()
  for (const options of [{}, { context }]) {
    const { answer } = await ask(ann, 'When?', { via: 'slack', transports, ...options })
    expect(posted().metadata.event_payload.requestId).toBe(reportedId(answer))
  }
})

it('sends the ID that ask() reports by email', async () => {
  const { transports, send } = setup()
  const { answer } = await ask(ann, 'When?', { via: 'email', transports, context })
  expect(send.mock.calls[0]![0].text).toContain(reportedId(answer))
})

it('sends the ID that approve() reports to Slack, also in the buttons', async () => {
  const { transports } = setup()
  const { notes } = await approve('Deploy', ann, { via: 'slack', transports, context })
  const buttons = posted().blocks.find(({ type }: { type: string }) => type === 'actions').elements
  for (const { value } of buttons) expect(JSON.parse(value).requestId).toBe(reportedId(notes))
})

it('puts the ID of a question in its buttons', async () => {
  const { transports } = setup()
  await sendViaTransport(
    'slack',
    {
      to: 'UANN',
      body: 'When?',
      type: 'question',
      actions: [{ id: 'now', label: 'Now', value: 'now' }],
      metadata: { requestId: 'ask_1' },
    },
    undefined,
    transports
  )
  const [button] = posted().blocks.find(({ type }: { type: string }) => type === 'actions').elements
  expect(JSON.parse(button.value)).toEqual({ choice: 'Now', requestId: 'ask_1' })
})

type Block = { type: string; elements: Array<{ text: { text: string }; value: string }> }
const buttons = () => posted().blocks.find(({ type }: Block) => type === 'actions')?.elements

it.each([
  ['ask.choose()', 'choose', ['Ship it now', 'Wait + see'], 'Ship it now'],
  ['ask.yesNo()', 'yesNo', ['yes', 'no'], 'yes'],
])(
  'offers the answers of %s as buttons, which name the question',
  async (_n, kind, labels, first) => {
    const { transports } = setup()
    const options = { via: 'slack' as const, transports, context }
    const { answer } =
      kind === 'choose'
        ? await ask.choose(ann, 'When?', labels, options)
        : await ask.yesNo(ann, 'Now?', options)
    const sent: Block['elements'] = buttons()
    expect(sent.map(({ text }) => text.text)).toEqual(labels)
    expect(JSON.parse(sent[0]!.value)).toEqual({ choice: first, requestId: reportedId(answer) })
  }
)

it.each([
  ['more choices than Slack shows', ['a', 'b', 'c', 'd', 'e', 'f']],
  ['a choice that is too long for a button', ['a', 'b'.repeat(76)]],
  ['an empty choice', ['a', ' ']],
  ['no choices', []],
])('lists %s in the text only', async (_name, choices) => {
  const { transports } = setup()
  await ask.choose(ann, 'Which?', choices, { via: 'slack', transports })
  expect(buttons()).toBeUndefined()
  for (const choice of choices) expect(posted().text).toContain(`. ${choice}`)
})

it('sends no buttons with ask(), which knows no answers', async () => {
  const { transports } = setup()
  await ask(ann, 'When?', { via: 'slack', transports })
  expect(buttons()).toBeUndefined()
})
