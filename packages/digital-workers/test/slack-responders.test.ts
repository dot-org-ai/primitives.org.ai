/** A Slack click authorizes a real action, so it counts only from a person who was asked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createHumanRequestProcessor,
  InMemoryRequestStore,
  type SubmitRequestData,
} from '../src/runtime.js'
import {
  computeHmacSha256Hex,
  createSlackTransport,
  type SlackWebhookRequest,
} from '../src/transports/slack.js'
import { createEmailTransportWithProvider } from '../src/transports/email.js'

const secret = 'signing-secret'

async function signed(
  payload: unknown,
  { key = secret, timestamp = String(Math.floor(Date.now() / 1000)) } = {}
): Promise<SlackWebhookRequest> {
  // As Slack encodes it: a space becomes `+`, and a plus sign `%2B`
  const body = new URLSearchParams({ payload: JSON.stringify(payload) }).toString()
  return {
    headers: {
      'x-slack-signature': `v0=${await computeHmacSha256Hex(`v0:${timestamp}:${body}`, key)}`,
      'x-slack-request-timestamp': timestamp,
    },
    body,
  }
}

const clickPayload = (requestId: string, user: string, action = 'approve') => ({
  type: 'block_actions',
  user: { id: user },
  actions: [
    { type: 'button', action_id: `${action}_x`, value: JSON.stringify({ action, requestId }) },
  ],
})

function setup() {
  const store = new InMemoryRequestStore()
  const onComplete = vi.fn()
  const slack = createSlackTransport({ botToken: 't', signingSecret: secret })
  const email = createEmailTransportWithProvider({
    name: 'test',
    send: async () => ({ success: true }),
  })
  const processor = createHumanRequestProcessor({ store, transports: { slack, email }, onComplete })
  const submit = (data: Partial<SubmitRequestData> = {}) =>
    processor.submitRequest({
      type: 'approval',
      target: '#ops',
      content: 'Deploy',
      transport: 'slack',
      ...data,
    })
  const click = async (requestId: string, user: string, action?: string) =>
    processor.handleSlackWebhook(await signed(clickPayload(requestId, user, action)))
  return { store, onComplete, slack, processor, submit, click }
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ ok: true, ts: '1.2', channel: 'C1' }))
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('who may decide a Slack request', () => {
  it('counts a click by a named responder', async () => {
    const { store, submit, click, onComplete } = setup()
    const { requestId } = await submit({ responders: ['UANN', 'UBOB'] })
    expect(await click(requestId!, 'UBOB')).toEqual({ success: true, requestId })
    expect((await store.get(requestId!))?.result).toMatchObject({
      approved: true,
      respondedBy: { id: 'UBOB' },
    })
    expect(onComplete).toHaveBeenCalledOnce()

    const refused = await submit({ responders: ['UANN'] })
    expect((await click(refused.requestId!, 'UANN', 'reject')).success).toBe(true)
    expect((await store.get(refused.requestId!))?.result?.approved).toBe(false)
  })

  it.each(['approve', 'reject'])('ignores %s from anyone else', async (action) => {
    const { store, submit, click, onComplete } = setup()
    const { requestId } = await submit({ responders: ['UANN'] })
    expect(await click(requestId!, 'UEVE', action)).toEqual({
      success: false,
      requestId,
      error: `Response to request '${requestId}' is not from a person who was asked`,
    })
    expect((await store.get(requestId!))?.status).toBe('pending')
    expect(onComplete).not.toHaveBeenCalled()
    expect((await click(requestId!, 'UANN')).success).toBe(true)
  })

  it('lets only the user decide who was asked directly', async () => {
    const { submit, click } = setup()
    const { requestId } = await submit({ target: 'UANN' })
    expect((await click(requestId!, 'UEVE')).success).toBe(false)
    expect((await click(requestId!, 'UANN')).success).toBe(true)
  })

  it.each([
    [undefined, /Set `responders`/],
    [[], /Set `responders`/],
    [['@ann'], /"@ann" is not a Slack user ID/],
  ] as const)('does not send a channel approval with responders %j', async (responders, error) => {
    const { store, submit } = setup()
    const result = await submit(responders && { responders: [...responders] })
    expect(result).toEqual({ success: false, error: expect.stringMatching(error) })
    expect(fetch).not.toHaveBeenCalled()
    expect(await store.listPending()).toEqual([])
  })

  it.each([undefined, { id: 'UEVE' }, { id: '' }])(
    'refuses an approval response by %j, whichever transport it names',
    async (respondedBy) => {
      const { store, processor, submit } = setup()
      const { requestId } = await submit({ responders: ['UANN'] })
      for (const transport of ['slack', 'email'] as const) {
        const result = await processor.handleWebhook(transport, {
          type: 'approval_response',
          requestId: requestId!,
          approved: true,
          ...(respondedBy && { respondedBy }),
        })
        expect(result.error).toContain('not from a person who was asked')
      }
      expect((await store.get(requestId!))?.status).toBe('pending')
    }
  )

  it('refuses clicks on a stored channel request that names nobody', async () => {
    const { store, click } = setup()
    const { id } = await store.create({
      type: 'approval',
      target: '#ops',
      content: 'Deploy',
      transport: 'slack',
    })
    expect((await click(id, 'UANN')).success).toBe(false)
    expect((await store.get(id))?.status).toBe('pending')
  })

  it('lets anyone in a channel answer a question, unless responders are named', async () => {
    const { store, processor, submit } = setup()
    const answer = (requestId: string, id: string) =>
      processor.handleWebhook('slack', {
        type: 'question_response',
        requestId,
        answer: 'Blue',
        respondedBy: { id },
      })
    const open = await submit({ type: 'question' })
    expect((await answer(open.requestId!, 'UEVE')).success).toBe(true)
    expect((await store.get(open.requestId!))?.result?.answer).toBe('Blue')
    const named = await submit({ type: 'question', responders: ['UANN'] })
    expect((await answer(named.requestId!, 'UEVE')).success).toBe(false)
  })
})

describe('a question with choices', () => {
  const choices = ['Ship it now', 'Wait + see', '100% sure & "done"', 'Später 🎉', 'C++']
  const buttons = () => {
    const [, init] = vi.mocked(fetch).mock.calls.at(-1)!
    const { blocks } = JSON.parse(String(init!.body)) as {
      blocks: Array<{ type: string; elements?: Array<{ value: string; text: { text: string } }> }>
    }
    return blocks.find(({ type }) => type === 'actions')?.elements
  }
  const question = { type: 'question', target: 'UANN', content: 'When?' } as const

  it.each(choices.map((choice, index) => [choice, index] as const))(
    'records %j exactly as it was offered',
    async (choice, index) => {
      const { store, processor, submit } = setup()
      const { requestId } = await submit({ ...question, choices })
      expect(buttons()?.map(({ text }) => text.text)).toEqual(choices)
      const click = {
        type: 'block_actions',
        user: { id: 'UANN' },
        actions: [{ type: 'button', action_id: 'choice', value: buttons()![index]!.value }],
      }
      expect(await processor.handleSlackWebhook(await signed(click))).toMatchObject({
        success: true,
      })
      expect(await store.get(requestId!)).toMatchObject({ choices, result: { answer: choice } })
    }
  )

  it.each([
    ['a choice', 'Ship it now', 'Your question "When?" was answered: Ship it now'],
    ['a mention', '<!channel> R&D', 'Your question "When?" was answered: &lt;!channel&gt; R&amp;D'],
    [
      'a long text',
      'x'.repeat(5000),
      `Your question "When?" was answered: ${'x'.repeat(2999 - 36)}…`,
    ],
    ['false', false, 'Your question "When?" was answered: false'],
    ['an object', { day: 1 }, 'Your question "When?" was answered'],
    ['nothing', undefined, 'Your question "When?" was answered'],
  ])('tells the requestor that it was answered with %s', async (_name, answer, message) => {
    const { store, slack } = setup()
    const processor = createHumanRequestProcessor({
      store,
      transports: { slack },
      notifyRequestor: true,
    })
    const { requestId } = await processor.submitRequest({
      ...question,
      transport: 'slack',
      notifyChannel: '#log',
    })
    await processor.handleWebhook('slack', {
      type: 'question_response',
      requestId: requestId!,
      answer,
      respondedBy: { id: 'UANN' },
    })
    const [, init] = vi.mocked(fetch).mock.calls.at(-1)!
    expect(JSON.parse(String(init!.body)).text).toBe(message)
  })

  it('shows the buttons when the store does not keep the choices', async () => {
    const { store, submit } = setup()
    const { create } = store
    store.create = ({ choices: _, ...data }) => create.call(store, data)
    await submit({ ...question, choices })
    expect(buttons()).toHaveLength(5)
  })

  it('sends no buttons without choices', async () => {
    const { submit } = setup()
    for (const none of [{}, { choices: [] }]) {
      expect((await submit({ ...question, ...none })).success).toBe(true)
      expect(buttons()).toBeUndefined()
    }
  })

  it.each([
    ['more than Slack shows', { choices: [...choices, 'Never'] }, /at most 5 choices/],
    ['an approval', { type: 'approval', choices }, /Only a question sent to Slack/],
    ['an email', { transport: 'email', target: 'ann@example.com', choices }, /Only a question/],
  ] as const)('does not send %s', async (_name, data, error) => {
    const { store, submit } = setup()
    const { choices: offered, ...rest } = data
    const result = await submit({ ...question, ...rest, choices: [...offered] })
    expect(result).toEqual({ success: false, error: expect.stringMatching(error) })
    expect(fetch).not.toHaveBeenCalled()
    expect(await store.listPending()).toEqual([])
  })
})

it('lets named responders decide a request to a group address', async () => {
  const { processor, submit } = setup()
  const { requestId } = await submit({
    transport: 'email',
    target: 'finance@example.com',
    responders: ['Ann <ann@example.com>'],
  })
  const reply = (from: string) =>
    processor.handleWebhook('email', {
      type: 'email_reply',
      requestId: requestId!,
      from,
      verifiedDomain: 'example.com',
      content: 'APPROVED',
    })
  expect((await reply('finance@example.com')).success).toBe(false)
  expect((await reply('Ann@example.com')).success).toBe(true)
})

describe('Slack request signature', () => {
  it('refuses a forged or replayed click', async () => {
    const { store, processor, submit } = setup()
    const { requestId } = await submit({ responders: ['UANN'] })
    const payload = clickPayload(requestId!, 'UANN')
    const old = String(Math.floor(Date.now() / 1000) - 301)
    for (const options of [{ key: 'guess' }, { timestamp: old }, { timestamp: 'soon' }]) {
      const result = await processor.handleSlackWebhook(await signed(payload, options))
      expect(result).toEqual({ success: false, error: 'Invalid request signature' })
    }
    expect((await store.get(requestId!))?.status).toBe('pending')
  })

  it('reads only the content that was signed', async () => {
    const { slack } = setup()
    const { headers, body } = await signed(clickPayload('req_1', 'UANN'))
    const result = await slack.handleWebhook({
      headers,
      rawBody: body as string,
      body: JSON.stringify(clickPayload('req_1', 'UBOSS')),
    })
    expect(result).toMatchObject({ success: true, userId: 'UANN' })
  })

  it('accepts nothing without a signing secret', async () => {
    const slack = createSlackTransport({ botToken: 't', signingSecret: '' })
    const request = await signed(clickPayload('req_1', 'UANN'))
    expect(await slack.handleWebhook(request)).toEqual({
      success: false,
      error: 'Invalid request signature',
    })
  })

  it('ignores a button that is not ours', async () => {
    const { processor } = setup()
    const payload = clickPayload('req_1', 'UANN')
    for (const value of ['approve', '{"action":"maybe","requestId":"req_1"}', '{}', 'null']) {
      payload.actions[0]!.value = value
      expect((await processor.handleSlackWebhook(await signed(payload))).success).toBe(false)
    }
  })
})
