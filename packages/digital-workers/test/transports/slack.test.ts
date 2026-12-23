/**
 * Tests for Slack Transport Adapter
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  SlackTransport,
  createSlackTransport,
  registerSlackTransport,
  slackSection,
  slackHeader,
  slackDivider,
  slackContext,
  slackButton,
  slackActions,
} from '../../src/transports/slack.js'
import type { DeliveryResult } from '../../src/transports.js'
import type {
  SlackTransportConfig,
  SlackWebhookRequest,
  SlackPostMessageResponse,
  SlackBlock,
} from '../../src/transports/slack.js'

// Mock fetch globally
const mockFetch = vi.fn()
global.fetch = mockFetch

// Test configuration
const testConfig: Omit<SlackTransportConfig, 'transport'> = {
  botToken: 'xoxb-test-token',
  signingSecret: 'test-signing-secret',
  apiUrl: 'https://slack.test/api',
}

// Mock successful Slack API response
const mockPostMessageResponse: SlackPostMessageResponse = {
  ok: true,
  ts: '1234567890.123456',
  channel: 'C123456',
  message: {
    type: 'message',
    text: 'Test message',
    ts: '1234567890.123456',
    bot_id: 'B123456',
  },
}

// Mock DM open response
const mockDMOpenResponse = {
  ok: true,
  channel: {
    id: 'D123456',
  },
}

describe('SlackTransport', () => {
  let transport: SlackTransport

  beforeEach(() => {
    vi.clearAllMocks()
    transport = createSlackTransport(testConfig)

    // Default successful response
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockPostMessageResponse),
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('constructor', () => {
    it('should create transport with config', () => {
      expect(transport).toBeInstanceOf(SlackTransport)
    })

    it('should use default API URL when not provided', () => {
      const transportWithoutUrl = createSlackTransport({
        botToken: 'xoxb-test',
        signingSecret: 'secret',
      })
      expect(transportWithoutUrl).toBeInstanceOf(SlackTransport)
    })
  })

  describe('sendNotification', () => {
    it('should send notification to channel', async () => {
      const result = await transport.sendNotification('#engineering', 'Hello team!')

      expect(result.success).toBe(true)
      expect(result.transport).toBe('slack')
      expect(result.messageId).toBe('1234567890.123456')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://slack.test/api/chat.postMessage',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer xoxb-test-token',
          }),
        })
      )

      // Verify the body
      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      expect(callBody.channel).toBe('engineering')
      expect(callBody.text).toBe('Hello team!')
    })

    it('should send notification to channel ID', async () => {
      const result = await transport.sendNotification('C123456', 'Direct channel message')

      expect(result.success).toBe(true)

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      expect(callBody.channel).toBe('C123456')
    })

    it('should format high priority messages with header', async () => {
      await transport.sendNotification('#alerts', 'Critical issue!', {
        priority: 'high',
      })

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      expect(callBody.blocks).toBeDefined()
      expect(callBody.blocks[0].type).toBe('header')
      expect(callBody.blocks[0].text.text).toContain('HIGH')
    })

    it('should format urgent priority messages with header', async () => {
      await transport.sendNotification('#alerts', 'Server down!', {
        priority: 'urgent',
      })

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      expect(callBody.blocks[0].text.text).toContain('URGENT')
    })

    it('should include metadata in context block', async () => {
      await transport.sendNotification('#deploys', 'Deployment complete', {
        metadata: {
          version: '2.1.0',
          environment: 'production',
        },
      })

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      const contextBlock = callBody.blocks.find((b: SlackBlock) => b.type === 'context')
      expect(contextBlock).toBeDefined()
    })

    it('should include thread_ts when provided', async () => {
      await transport.sendNotification('#channel', 'Reply message', {
        threadTs: '1234567890.000001',
      })

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      expect(callBody.thread_ts).toBe('1234567890.000001')
    })

    it('should handle API errors', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: false, error: 'channel_not_found' }),
      })

      const result = await transport.sendNotification('#nonexistent', 'Test')

      expect(result.success).toBe(false)
      expect(result.error).toContain('channel_not_found')
    })

    it('should handle network errors', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'))

      const result = await transport.sendNotification('#channel', 'Test')

      expect(result.success).toBe(false)
      expect(result.error).toContain('Network error')
    })
  })

  describe('sendNotification to DMs', () => {
    beforeEach(() => {
      // Mock DM open followed by message send
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(mockDMOpenResponse),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(mockPostMessageResponse),
        })
    })

    it('should handle @user reference when user not found', async () => {
      const transportWithUserLookup = createSlackTransport(testConfig)

      const result = await transportWithUserLookup.sendNotification('@alice', 'Hello Alice!')

      expect(result.success).toBe(false)
      expect(result.error).toContain('User not found: alice')
      // It never looked, so it says what works instead
      expect(result.error).toMatch(/not supported.*user ID/)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('should send to user ID directly', async () => {
      // Reset mock for direct user ID
      mockFetch.mockReset()
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(mockDMOpenResponse),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(mockPostMessageResponse),
        })

      const result = await transport.sendNotification('U123456', 'Hello!')

      expect(result.success).toBe(true)
      // Should call conversations.open first, then chat.postMessage
      expect(mockFetch).toHaveBeenCalledTimes(1) // User IDs go directly to postMessage
    })
  })

  describe('sendApprovalRequest', () => {
    it('should send approval request with buttons', async () => {
      const result = await transport.sendApprovalRequest('#approvals', 'Approve deployment?')

      expect(result.success).toBe(true)
      expect(result.metadata?.requestId).toBeDefined()

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)

      // Should have approval blocks
      expect(callBody.blocks).toBeDefined()

      // Find actions block with buttons
      const actionsBlock = callBody.blocks.find((b: SlackBlock) => b.type === 'actions')
      expect(actionsBlock).toBeDefined()
      expect(actionsBlock.elements).toHaveLength(2)

      // Approve button
      expect(actionsBlock.elements[0].style).toBe('primary')
      expect(actionsBlock.elements[0].action_id).toContain('approve_')

      // Reject button
      expect(actionsBlock.elements[1].style).toBe('danger')
      expect(actionsBlock.elements[1].action_id).toContain('reject_')
    })

    it('should include context in approval request', async () => {
      await transport.sendApprovalRequest('#approvals', 'Approve expense?', {
        context: {
          amount: 500,
          category: 'Infrastructure',
        },
      })

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)

      // Should have context fields
      const sectionWithFields = callBody.blocks.find(
        (b: SlackBlock) => b.type === 'section' && 'fields' in b
      )
      expect(sectionWithFields).toBeDefined()
    })

    it('should use custom button labels', async () => {
      await transport.sendApprovalRequest('#approvals', 'Accept request?', {
        approveLabel: 'Accept',
        rejectLabel: 'Decline',
      })

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      const actionsBlock = callBody.blocks.find((b: SlackBlock) => b.type === 'actions')

      expect(actionsBlock.elements[0].text.text).toBe('Accept')
      expect(actionsBlock.elements[1].text.text).toBe('Decline')
    })

    it('should use provided requestId', async () => {
      await transport.sendApprovalRequest('#approvals', 'Test', {
        requestId: 'custom-request-123',
      })

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      const actionsBlock = callBody.blocks.find((b: SlackBlock) => b.type === 'actions')

      expect(actionsBlock.block_id).toContain('custom-request-123')
      expect(actionsBlock.elements[0].action_id).toContain('custom-request-123')
    })
  })

  describe('sendQuestion', () => {
    it('should send question without choices', async () => {
      const result = await transport.sendQuestion('#channel', 'What is the status?')

      expect(result.success).toBe(true)

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      expect(callBody.text).toBe('What is the status?')
    })

    it('should send question with choice buttons', async () => {
      await transport.sendQuestion('#channel', 'Choose an option:', {
        choices: ['Option A', 'Option B', 'Option C'],
      })

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      const actionsBlock = callBody.blocks.find((b: SlackBlock) => b.type === 'actions')

      expect(actionsBlock).toBeDefined()
      expect(actionsBlock.elements).toHaveLength(3)
      expect(actionsBlock.elements[0].text.text).toBe('Option A')
    })

    it('should limit choices to 5 buttons', async () => {
      await transport.sendQuestion('#channel', 'Pick one:', {
        choices: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
      })

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      const actionsBlock = callBody.blocks.find((b: SlackBlock) => b.type === 'actions')

      expect(actionsBlock.elements).toHaveLength(5)
    })
  })

  describe('handleWebhook', () => {
    it('should reject invalid or fail on signature verification', async () => {
      const timestamp = String(Math.floor(Date.now() / 1000))
      const body = JSON.stringify({ type: 'block_actions' })

      const request: SlackWebhookRequest = {
        headers: {
          'x-slack-signature': 'v0=invalid_signature',
          'x-slack-request-timestamp': timestamp,
        },
        body,
        rawBody: body,
      }

      const result = await transport.handleWebhook(request)

      // Signature verification should fail (either invalid signature or crypto not available)
      expect(result.success).toBe(false)
      // Error could be about signature or crypto depending on environment
      expect(result.error).toBeDefined()
    })

    it('should reject expired timestamp', async () => {
      const oldTimestamp = Math.floor(Date.now() / 1000) - 400 // 6+ minutes ago

      const request: SlackWebhookRequest = {
        headers: {
          'x-slack-signature': 'v0=abc123',
          'x-slack-request-timestamp': String(oldTimestamp),
        },
        body: JSON.stringify({ type: 'block_actions' }),
      }

      const result = await transport.handleWebhook(request)

      expect(result.success).toBe(false)
      expect(result.error).toContain('signature')
    })

    it('should reject missing signature headers', async () => {
      const request: SlackWebhookRequest = {
        headers: {},
        body: JSON.stringify({ type: 'block_actions' }),
      } as SlackWebhookRequest

      const result = await transport.handleWebhook(request)

      expect(result.success).toBe(false)
    })
  })

  describe('updateMessage', () => {
    it('should update existing message', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: true, ts: '1234567890.123456' }),
      })

      const result = await transport.updateMessage(
        'C123456',
        '1234567890.123456',
        'Updated message'
      )

      expect(result.ok).toBe(true)
      expect(mockFetch).toHaveBeenCalledWith(
        'https://slack.test/api/chat.update',
        expect.any(Object)
      )
    })

    it('should include blocks in update', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: true }),
      })

      const blocks: SlackBlock[] = [
        { type: 'section', text: { type: 'mrkdwn', text: 'Updated content' } },
      ]

      await transport.updateMessage('C123456', '1234567890.123456', 'Updated', blocks)

      const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
      expect(callBody.blocks).toEqual(blocks)
    })
  })

  describe('openDM', () => {
    it('should open DM with user', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockDMOpenResponse),
      })

      const channelId = await transport.openDM('U123456')

      expect(channelId).toBe('D123456')
      expect(mockFetch).toHaveBeenCalledWith(
        'https://slack.test/api/conversations.open',
        expect.any(Object)
      )
    })

    it('should throw on error', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: false, error: 'user_not_found' }),
      })

      await expect(transport.openDM('U999999')).rejects.toThrow('user_not_found')
    })
  })

  describe('lookupUserByEmail', () => {
    it('should return user ID when found', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            ok: true,
            user: { id: 'U123456', name: 'alice', real_name: 'Alice' },
          }),
      })

      const userId = await transport.lookupUserByEmail('alice@company.com')

      expect(userId).toBe('U123456')
    })

    it('sends a form, because Slack ignores JSON for this method', async () => {
      mockFetch.mockImplementationOnce(async (url: string, init: RequestInit) => {
        const email = new URLSearchParams(await new Request(url, init).text()).get('email')
        const isForm = new Request(url, init).headers
          .get('Content-Type')
          ?.startsWith('application/x-www-form-urlencoded')
        return isForm && email === 'ann+x@company.com'
          ? Response.json({ ok: true, user: { id: 'U1' } })
          : Response.json({ ok: false, error: 'invalid_arguments' })
      })
      expect(await transport.lookupUserByEmail('ann+x@company.com')).toBe('U1')
    })

    it('should return null when not found', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: false, error: 'users_not_found' }),
      })

      const userId = await transport.lookupUserByEmail('nobody@company.com')

      expect(userId).toBeNull()
    })
  })

  describe('getHandler', () => {
    it('should return a transport handler', () => {
      const handler = transport.getHandler()

      expect(typeof handler).toBe('function')
    })

    it('should handle notification payload', async () => {
      const handler = transport.getHandler()

      const result = await handler(
        {
          to: '#channel',
          body: 'Test notification',
          type: 'notification',
        },
        testConfig as any
      )

      expect(result.transport).toBe('slack')
    })

    it('should handle approval payload', async () => {
      const handler = transport.getHandler()

      const result = await handler(
        {
          to: '#channel',
          body: 'Approve this?',
          type: 'approval',
          actions: [
            { id: 'approve', label: 'Approve', style: 'primary' },
            { id: 'reject', label: 'Reject', style: 'danger' },
          ],
        },
        testConfig as any
      )

      expect(result.transport).toBe('slack')
    })

    it('should handle question payload', async () => {
      const handler = transport.getHandler()

      const result = await handler(
        {
          to: '#channel',
          body: 'Choose one:',
          type: 'question',
          actions: [
            { id: 'a', label: 'Option A' },
            { id: 'b', label: 'Option B' },
          ],
        },
        testConfig as any
      )

      expect(result.transport).toBe('slack')
    })

    it('should handle missing target', async () => {
      const handler = transport.getHandler()

      const result = await handler(
        {
          to: [],
          body: 'Test',
          type: 'notification',
        },
        testConfig as any
      )

      expect(result.success).toBe(false)
      expect(result.error).toContain('No target')
    })

    describe('with recipients', () => {
      const send = async (payload: object, refused = '') => {
        const posted: {
          channel: string
          thread_ts?: string
          metadata?: { event_payload: { requestId: string } }
        }[] = []
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
          const message = JSON.parse(String(init!.body)) as (typeof posted)[number]
          if (message.channel === refused) {
            return Response.json({ ok: false, error: 'channel_not_found' })
          }
          posted.push(message)
          return Response.json({ ok: true, channel: message.channel, ts: `1.${posted.length}` })
        })
        try {
          const result = await transport.getHandler()(
            { body: 'Deploy?', type: 'notification', to: [], ...payload },
            testConfig as any
          )
          return { result, posted }
        } finally {
          vi.restoreAllMocks()
        }
      }

      it('sends to each of them once', async () => {
        const { result, posted } = await send({ to: ['U1', '#general', 'U1'] })
        expect(posted.map(({ channel }) => channel)).toEqual(['U1', 'general'])
        expect(result).toEqual({
          success: true,
          transport: 'slack',
          metadata: {
            deliveries: [
              expect.objectContaining({ to: 'U1', success: true, messageId: '1.1' }),
              expect.objectContaining({ to: '#general', success: true, messageId: '1.2' }),
            ],
          },
        })
      })

      it('knows a channel with and without the #', async () => {
        const { result, posted } = await send({ to: ['#general', 'general', '#C1', 'C1'] })
        expect(posted.map(({ channel }) => channel)).toEqual(['general', 'C1'])
        expect(result.metadata?.['deliveries']).toMatchObject([{ to: '#general' }, { to: '#C1' }])
        expect((await send({ to: ['#'] })).result.error).toContain('No target')
      })

      it('sends to the others if one fails, and says which', async () => {
        const { result, posted } = await send({ to: ['U1', 'U2', 'U3'] }, 'U1')
        expect(posted.map(({ channel }) => channel)).toEqual(['U2', 'U3'])
        expect(result.success).toBe(false)
        expect(result.error).toContain('U1')
        expect(result.error).toContain('channel_not_found')
        expect(result.error).not.toContain('U2')
        expect(result.metadata?.['deliveries']).toMatchObject([
          { to: 'U1', success: false },
          { to: 'U2', success: true },
          { to: 'U3', success: true },
        ])
      })

      it.each(['approval', 'question'])('asks everyone the same %s', async (type) => {
        const { result, posted } = await send({ to: ['U1', 'U2'], type })
        const ids = posted.map(({ metadata }) => metadata!.event_payload.requestId)
        expect(ids).toEqual([result.metadata?.['requestId'], result.metadata?.['requestId']])
        expect(ids[0]).toBeTruthy()
        const own = await send({ to: ['U1', 'U2'], type, metadata: { requestId: 'mine' } })
        expect(own.result.metadata?.['requestId']).toBe('mine')
      })

      it.each(['notification', 'approval', 'question'])('answers in a thread: %s', async (type) => {
        const thread = '1700000000.000100'
        const { posted } = await send({ to: ['U1'], type, threadId: thread })
        expect(posted).toMatchObject([{ channel: 'U1', thread_ts: thread }])

        const { posted: none } = await send({ to: ['U1'], type })
        expect(none[0]).not.toHaveProperty('thread_ts')

        // It would be a message outside the thread
        const { result, posted: wrong } = await send({ to: ['U1'], type, threadId: 'deploys' })
        expect(wrong).toEqual([])
        expect(result).toMatchObject({ success: false, error: expect.stringContaining('deploys') })

        // The message to answer to is in one channel only
        const several = await send({ to: ['U1', 'U2'], type, threadId: thread })
        expect(several.posted).toEqual([])
        expect(several.result).toMatchObject({
          success: false,
          error: expect.stringContaining('one recipient'),
        })
      })

      it.each(['approval', 'question'])('starts a thread for a new request: %s', async (type) => {
        // ask() and approve() give the ID of the request
        const metadata = { requestId: 'req_1' }
        const { posted } = await send({ to: ['U1'], type, threadId: 'req_1', metadata })
        expect(posted).toHaveLength(1)
        expect(posted[0]).not.toHaveProperty('thread_ts')
      })

      it('sends nothing if one of them is empty', async () => {
        const { result, posted } = await send({ to: ['U1', ''] })
        expect(posted).toEqual([])
        expect(result.error).toContain('No target')
      })
    })
  })

  describe('when Slack asks to wait', () => {
    const post = async (...waits: (string | undefined)[]) =>
      sendAll(() => transport.sendNotification('C1', 'Hi'), waits)
    const sendAll = async (send: () => Promise<DeliveryResult>, waits: (string | undefined)[]) => {
      vi.useFakeTimers()
      const times: number[] = []
      const start = Date.now()
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        const wait = waits[times.length]
        const limited = times.length < waits.length && wait !== 'none'
        times.push((Date.now() - start) / 1000)
        if (!limited) return Response.json({ ok: true, channel: 'C1', ts: '1.1' })
        const headers = wait === undefined ? {} : { 'Retry-After': wait }
        return Response.json({ ok: false, error: 'ratelimited' }, { status: 429, headers })
      })
      try {
        const sending = send()
        await vi.runAllTimersAsync()
        return { result: await sending, times }
      } finally {
        vi.useRealTimers()
        vi.restoreAllMocks()
      }
    }

    it('waits as long as Slack says, and sends again', async () => {
      const { result, times } = await post('2', '3')
      expect(times).toEqual([0, 2, 5])
      expect(result).toMatchObject({ success: true, messageId: '1.1' })
    })

    it('waits 30 seconds at most, for all attempts together', async () => {
      const long = await post('31')
      expect(long.times).toEqual([0])
      expect(long.result).toMatchObject({ success: false, error: expect.stringContaining('31') })
      const twice = await post('20', '20')
      expect(twice.times).toEqual([0, 20])
      expect(twice.result.success).toBe(false)
    })

    it('waits a second at least', async () => {
      for (const wait of ['0', '0.2']) expect((await post(wait)).times).toEqual([0, 1])
    })

    it('sends nothing after the time that the request has', async () => {
      const ask = (to: string | string[], timeout: number, ...waits: string[]) => {
        const payload = { to, body: 'Deploy?', type: 'approval' as const, timeout }
        return sendAll(() => transport.getHandler()(payload, testConfig as never), waits)
      }
      const late = await ask('C1', 1000, '2')
      expect(late.times).toEqual([0])
      expect(late.result).toMatchObject({ success: false, error: expect.stringContaining('2 sec') })
      expect((await ask('C1', 2000, '2')).times).toEqual([0])
      expect((await ask('C1', 2001, '2')).result.success).toBe(true)
      // 0 and Infinity are no limit
      for (const none of [0, Infinity]) expect((await ask('C1', none, '2')).times).toEqual([0, 2])
      // The time is for all recipients together
      const several = await ask(['C1', 'C2'], 3000, '2', 'none', '2')
      expect(several.times).toEqual([0, 2, 2])
      expect(several.result.success).toBe(false)
    })

    it('does not guess a time', async () => {
      for (const wait of [undefined, 'soon', '-1']) {
        const { result, times } = await post(wait)
        expect(times).toEqual([0])
        expect(result).toMatchObject({ success: false, error: expect.stringContaining('429') })
      }
    })
  })

  describe('register', () => {
    it('should register transport handler', () => {
      // This test just verifies no errors are thrown
      transport.register()
    })
  })
})

describe('Factory Functions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockPostMessageResponse),
    })
  })

  describe('createSlackTransport', () => {
    it('should create transport instance', () => {
      const transport = createSlackTransport(testConfig)
      expect(transport).toBeInstanceOf(SlackTransport)
    })
  })

  describe('registerSlackTransport', () => {
    it('should create and register transport', () => {
      const transport = registerSlackTransport(testConfig)
      expect(transport).toBeInstanceOf(SlackTransport)
    })
  })
})

describe('Block Kit Helpers', () => {
  describe('slackSection', () => {
    it('should create section block with text', () => {
      const block = slackSection('Hello world')

      expect(block.type).toBe('section')
      expect(block.text?.type).toBe('mrkdwn')
      expect(block.text?.text).toBe('Hello world')
    })

    it('should include fields when provided', () => {
      const block = slackSection('Main text', {
        fields: ['*Field 1:* Value 1', '*Field 2:* Value 2'],
      })

      expect(block.fields).toHaveLength(2)
      expect(block.fields?.[0].text).toBe('*Field 1:* Value 1')
    })
  })

  describe('slackHeader', () => {
    it('should create header block', () => {
      const block = slackHeader('Important Header')

      expect(block.type).toBe('header')
      expect(block.text.type).toBe('plain_text')
      expect(block.text.text).toBe('Important Header')
      expect(block.text.emoji).toBe(true)
    })
  })

  describe('slackDivider', () => {
    it('should create divider block', () => {
      const block = slackDivider()

      expect(block.type).toBe('divider')
    })
  })

  describe('slackContext', () => {
    it('should create context block with single element', () => {
      const block = slackContext('Context info')

      expect(block.type).toBe('context')
      expect(block.elements).toHaveLength(1)
      expect(block.elements[0].text).toBe('Context info')
    })

    it('should create context block with multiple elements', () => {
      const block = slackContext('Info 1', 'Info 2', 'Info 3')

      expect(block.elements).toHaveLength(3)
    })
  })

  describe('slackButton', () => {
    it('should create basic button', () => {
      const button = slackButton('Click me', 'button_click')

      expect(button.type).toBe('button')
      expect(button.text.text).toBe('Click me')
      expect(button.action_id).toBe('button_click')
    })

    it('should include optional properties', () => {
      const button = slackButton('Submit', 'submit_action', {
        value: 'submit_value',
        style: 'primary',
        url: 'https://example.com',
      })

      expect(button.value).toBe('submit_value')
      expect(button.style).toBe('primary')
      expect(button.url).toBe('https://example.com')
    })

    it('should not include undefined optional properties', () => {
      const button = slackButton('Simple', 'simple_action')

      expect(button).not.toHaveProperty('value')
      expect(button).not.toHaveProperty('style')
      expect(button).not.toHaveProperty('url')
    })
  })

  describe('slackActions', () => {
    it('should create actions block with buttons', () => {
      const button1 = slackButton('Button 1', 'action_1')
      const button2 = slackButton('Button 2', 'action_2')

      const block = slackActions('my_actions', button1, button2)

      expect(block.type).toBe('actions')
      expect(block.block_id).toBe('my_actions')
      expect(block.elements).toHaveLength(2)
    })

    it('should handle single button', () => {
      const button = slackButton('Only Button', 'only_action')
      const block = slackActions('single_action', button)

      expect(block.elements).toHaveLength(1)
    })
  })
})

describe('Integration Scenarios', () => {
  let transport: SlackTransport

  beforeEach(() => {
    vi.clearAllMocks()
    transport = createSlackTransport(testConfig)
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockPostMessageResponse),
    })
  })

  it('should handle deployment approval workflow', async () => {
    // Send approval request
    const approvalResult = await transport.sendApprovalRequest(
      '#deployments',
      'Deploy v2.1.0 to production?',
      {
        context: {
          version: '2.1.0',
          environment: 'production',
          requestedBy: 'alice@company.com',
        },
        requestId: 'deploy-123',
      }
    )

    expect(approvalResult.success).toBe(true)
    expect(approvalResult.metadata?.requestId).toBe('deploy-123')
  })

  it('should handle incident notification', async () => {
    const result = await transport.sendNotification(
      '#incidents',
      'Production database connection pool exhausted',
      {
        priority: 'urgent',
        metadata: {
          severity: 'P1',
          service: 'api-gateway',
          timestamp: new Date().toISOString(),
        },
      }
    )

    expect(result.success).toBe(true)

    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(callBody.blocks[0].text.text).toContain('URGENT')
  })

  it('should handle team poll', async () => {
    const result = await transport.sendQuestion(
      '#engineering',
      'When should we schedule the sprint review?',
      {
        choices: ['Monday 10am', 'Tuesday 2pm', 'Wednesday 3pm', 'Thursday 11am'],
        requestId: 'poll-456',
      }
    )

    expect(result.success).toBe(true)

    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    const actionsBlock = callBody.blocks.find((b: SlackBlock) => b.type === 'actions')
    expect(actionsBlock.elements).toHaveLength(4)
  })
})
