/**
 * Tests for Email Transport Adapter
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  EmailTransport,
  createEmailTransport,
  createEmailTransportWithProvider,
  createResendProvider,
  generateNotificationEmail,
  generateApprovalEmail,
  parseApprovalReply,
  isApproved,
  isRejected,
  isEmailTransportConfig,
  type EmailProvider,
  type EmailMessage,
  type EmailSendResult,
  type EmailTransportConfig,
  type InboundEmail,
  type ApprovalRequestData,
} from '../../src/transports/email.js'

// =============================================================================
// Mock Provider
// =============================================================================

function createMockProvider(overrides?: Partial<EmailProvider>): EmailProvider {
  return {
    name: 'mock',
    send: vi.fn().mockResolvedValue({
      success: true,
      messageId: 'msg_mock_123',
    } as EmailSendResult),
    verify: vi.fn().mockResolvedValue(true),
    ...overrides,
  }
}

// =============================================================================
// EmailTransport Tests
// =============================================================================

describe('EmailTransport', () => {
  let mockProvider: EmailProvider
  let transport: EmailTransport

  beforeEach(() => {
    mockProvider = createMockProvider()
    transport = createEmailTransportWithProvider(mockProvider, {
      from: 'test@example.com',
      replyTo: 'replies@example.com',
      approvalBaseUrl: 'https://app.example.com/approvals',
    })
  })

  describe('constructor', () => {
    it('should create transport with custom provider', () => {
      expect(transport.getProvider()).toBe(mockProvider)
      expect(transport.getConfig().from).toBe('test@example.com')
    })

    it('should create transport with API key (Resend)', () => {
      const apiKeyTransport = createEmailTransport({
        apiKey: 'test-api-key',
        from: 'notifications@example.com',
      })
      expect(apiKeyTransport.getProvider().name).toBe('resend')
    })

    it('should throw error without apiKey or provider', () => {
      expect(() => {
        new EmailTransport({ transport: 'email' })
      }).toThrow('Email transport requires either apiKey or customProvider')
    })
  })

  describe('sendNotification', () => {
    it('should send notification email', async () => {
      const result = await transport.sendNotification({
        to: 'user@example.com',
        message: 'Test notification',
      })

      expect(result.success).toBe(true)
      expect(result.transport).toBe('email')
      expect(result.messageId).toBe('msg_mock_123')

      expect(mockProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'user@example.com',
          from: 'test@example.com',
          replyTo: 'replies@example.com',
        })
      )
    })

    it('should send to multiple recipients', async () => {
      await transport.sendNotification({
        to: ['user1@example.com', 'user2@example.com'],
        message: 'Team notification',
      })

      expect(mockProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ['user1@example.com', 'user2@example.com'],
        })
      )
    })

    it('should include priority in tags', async () => {
      await transport.sendNotification({
        to: 'user@example.com',
        message: 'Urgent!',
        priority: 'urgent',
      })

      expect(mockProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({
          tags: expect.arrayContaining([{ name: 'priority', value: 'urgent' }]),
        })
      )
    })

    it('should include metadata in email content', async () => {
      await transport.sendNotification({
        to: 'user@example.com',
        message: 'Deployment complete',
        metadata: { version: '2.1.0', environment: 'production' },
      })

      const sentEmail = (mockProvider.send as ReturnType<typeof vi.fn>).mock
        .calls[0][0] as EmailMessage
      expect(sentEmail.html).toContain('version')
      expect(sentEmail.html).toContain('2.1.0')
      expect(sentEmail.text).toContain('version: 2.1.0')
    })

    it('should handle send failure', async () => {
      mockProvider.send = vi.fn().mockResolvedValue({
        success: false,
        error: 'Rate limit exceeded',
      })

      const result = await transport.sendNotification({
        to: 'user@example.com',
        message: 'Test',
      })

      expect(result.success).toBe(false)
      expect(result.error).toBe('Rate limit exceeded')
    })
  })

  describe('sendApprovalRequest', () => {
    it('should send approval request email', async () => {
      const result = await transport.sendApprovalRequest({
        to: 'manager@example.com',
        request: 'Expense: $500 for AWS',
        requestId: 'apr_123',
      })

      expect(result.success).toBe(true)
      expect(result.transport).toBe('email')
      expect(result.metadata?.requestId).toBe('apr_123')
    })

    it('should include approval URLs when base URL configured', async () => {
      const result = await transport.sendApprovalRequest({
        to: 'manager@example.com',
        request: 'Deploy v2.0',
        requestId: 'apr_456',
      })

      expect(result.metadata?.approveUrl).toBe('https://app.example.com/approvals/apr_456/approve')
      expect(result.metadata?.rejectUrl).toBe('https://app.example.com/approvals/apr_456/reject')

      const sentEmail = (mockProvider.send as ReturnType<typeof vi.fn>).mock
        .calls[0][0] as EmailMessage
      expect(sentEmail.html).toContain('https://app.example.com/approvals/apr_456/approve')
    })

    it('should include context in email', async () => {
      await transport.sendApprovalRequest({
        to: 'manager@example.com',
        request: 'Expense approval',
        requestId: 'apr_789',
        context: { amount: 500, category: 'Infrastructure' },
      })

      const sentEmail = (mockProvider.send as ReturnType<typeof vi.fn>).mock
        .calls[0][0] as EmailMessage
      expect(sentEmail.html).toContain('amount')
      expect(sentEmail.html).toContain('500')
      expect(sentEmail.html).toContain('Infrastructure')
    })

    it('should include expiration date', async () => {
      const expiresAt = new Date('2025-12-31T23:59:59Z')

      await transport.sendApprovalRequest({
        to: 'manager@example.com',
        request: 'Time-sensitive approval',
        requestId: 'apr_exp',
        expiresAt,
      })

      const sentEmail = (mockProvider.send as ReturnType<typeof vi.fn>).mock
        .calls[0][0] as EmailMessage
      expect(sentEmail.html).toContain('expires')
    })

    it('should include request ID header', async () => {
      await transport.sendApprovalRequest({
        to: 'manager@example.com',
        request: 'Test',
        requestId: 'apr_header',
      })

      expect(mockProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: { 'X-Approval-Request-Id': 'apr_header' },
        })
      )
    })
  })

  describe('parseReply', () => {
    it('should parse APPROVED reply', () => {
      const email: InboundEmail = {
        from: 'manager@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval Required',
        text: 'APPROVED\n\nLooks good to me.',
      }

      const result = transport.parseReply(email)

      expect(result.isApprovalResponse).toBe(true)
      expect(result.approved).toBe(true)
      expect(result.from).toBe('manager@example.com')
      expect(result.notes).toBe('Looks good to me.')
    })

    it('should parse REJECTED reply', () => {
      const email: InboundEmail = {
        from: 'manager@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval Required',
        text: 'REJECTED\n\nBudget exceeded.',
      }

      const result = transport.parseReply(email)

      expect(result.isApprovalResponse).toBe(true)
      expect(result.approved).toBe(false)
      expect(result.notes).toBe('Budget exceeded.')
    })

    it('should handle various approval keywords', () => {
      const approvalKeywords = ['APPROVED', 'Approve', 'yes', 'LGTM', 'ok']

      for (const keyword of approvalKeywords) {
        const email: InboundEmail = {
          from: 'test@example.com',
          verifiedDomain: 'example.com',
          to: 'approvals@example.com',
          subject: 'Re: Approval',
          text: keyword,
        }

        const result = transport.parseReply(email)
        expect(result.isApprovalResponse).toBe(true)
        expect(result.approved).toBe(true)
      }
    })

    it('should handle various rejection keywords', () => {
      const rejectionKeywords = ['REJECTED', 'Reject', 'no', 'deny', 'decline']

      for (const keyword of rejectionKeywords) {
        const email: InboundEmail = {
          from: 'test@example.com',
          verifiedDomain: 'example.com',
          to: 'approvals@example.com',
          subject: 'Re: Approval',
          text: keyword,
        }

        const result = transport.parseReply(email)
        expect(result.isApprovalResponse).toBe(true)
        expect(result.approved).toBe(false)
      }
    })

    it('should extract request ID from content', () => {
      const email: InboundEmail = {
        from: 'manager@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval Required',
        text: 'APPROVED\n\nRequest ID: apr_123',
      }

      const result = transport.parseReply(email)
      expect(result.requestId).toBe('apr_123')
    })

    it('should skip quoted content', () => {
      const email: InboundEmail = {
        from: 'manager@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval Required',
        text: 'APPROVED\n\n> Previous message content\n> More quoted text',
      }

      const result = transport.parseReply(email)
      expect(result.isApprovalResponse).toBe(true)
      expect(result.approved).toBe(true)
    })

    it('should handle HTML-only emails', () => {
      const email: InboundEmail = {
        from: 'manager@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval',
        html: '<p>APPROVED</p><p>Great work!</p>',
      }

      const result = transport.parseReply(email)
      expect(result.isApprovalResponse).toBe(true)
      expect(result.approved).toBe(true)
    })

    // The longer reply tests run in Node, which has other Unicode tables than Workers
    it.each([
      ['Hi José,\n\nAPPROVED\n\nMerci à tous 🎉', true],
      ['Hi Jose\u0301,\n\nAPPROVED', true], // The accent is a character of its own
      ['APPROVED\n\nGrüße, Jürgen Weiß', true],
      ['ＡＰＰＲＯＶＥＤ', true],
      ['I don’t approve this — désolé 😕', false],
      ['REJECTED\n\n予算を超えています', false],
      ['Approved 👍🏽', undefined],
      ['APPROVED\n\n👎', undefined],
      ['APPROVED\n\nDon´t pay it', undefined],
      ['APPROVED\n\nPerò non oggi', undefined],
      ['APPROVED\n\nPero\u0300 domani', undefined],
      ['APPROVED\n\n金曜日以降', undefined],
      ['APPROVED\n\nТолько завтра', undefined],
      ['APPROVED\n\nهل هذا نهائي؟', undefined],
      ['承認します', undefined],
    ])('should read %j as %s', (text, approved) => {
      const result = transport.parseReply({
        from: '李安 <manager@example.com>',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval – Büro 🏢',
        text,
      })
      expect(result.approved).toBe(approved)
      expect(result.isApprovalResponse).toBe(approved !== undefined)
      expect(result.rawContent).toBe(text)
    })

    it('should keep accents and emoji in the notes', () => {
      const result = transport.parseReply({
        from: 'manager@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval',
        html: '<p>APPROVED</p><p>Très bien, José 👩‍💻 &#233;&#x1F389;</p>',
      })
      expect(result).toMatchObject({ approved: true, notes: 'Très bien, José 👩‍💻 é🎉' })
    })

    describe('with HTML entities', () => {
      const parse = (html: string, text?: string) =>
        transport.parseReply({
          from: 'manager@example.com',
          verifiedDomain: 'example.com',
          to: 'approvals@example.com',
          subject: 'Re: Approval',
          html,
          ...(text !== undefined && { text }),
        })

      it.each([
        [
          'Merci &agrave; tous, &laquo;&nbsp;Zo&euml;&nbsp;&raquo; &ndash; &Uuml;ber',
          'Merci à tous, « Zoë » – Über',
        ],
        [
          'Stra&szlig;e &euro;5 &frac12; &yuml; &amp; &lt;b&gt; &quot;a&quot;',
          'Straße €5 ½ ÿ & <b> "a"',
        ],
        ['&#233; &#xE9; &#8364; &#128;', 'é é € €'],
        ['Thanks &hearts; &check; A&hairsp;&rarr;&hairsp;B &larr;', 'Thanks ♥ ✓ A → B ←'],
        [
          'R&D and Q&A; see https://example.com/?a=1&amp;copy=2',
          'R&D and Q&A; see https://example.com/?a=1&copy=2',
        ],
      ])('should decode %j', (html, notes) => {
        expect(parse(`<p>APPROVED</p><p>${html}</p>`)).toMatchObject({ approved: true, notes })
      })

      it.each([
        // Known entities, which spell a condition
        'Per&ograve; domani',
        'Per&#242; domani',
        'Don&#146;t pay it',
        'Don&acute;t pay it',
        'n&shy;ot today',
        'b&zwnj;ut later',
        '&quot;not&quot; today',
        '&iquest;Seguro&#63;',
        '&#128078;',
        // Encoded twice, by one or both forms
        'Per&amp;ograve; domani',
        'Per&#38;ograve; domani',
        'Per&amp;amp;ograve; domani',
        'Per&amp;#242; domani',
        'Per&amp;ograve domani',
        // Without a semicolon, which browsers accept for some
        'Per&ograve domani',
        'Per&#242 domani',
        'Per&#xF2 domani',
        '&gt but not today',
        // Not known here, or not valid
        'Per&ogravE; domani',
        'n&omicron;t today',
        '&not; today',
        'n&ZeroWidthSpace;ot today',
        '&#0;',
        '&#x110000;',
        '&#55357;',
        '&#99999999999;',
        '&#38;gt; but not today',
        '&amp;gt; Friday',
        // Signs that could be taken for markup or a new line
        '&lt;p hidden&gt;not today&lt;/p&gt;',
        '&lt;!-- not today --&gt;',
        '&#60;s&#62;not today&#60;/s&#62;',
        '&lt;blockquote&gt;not today',
        'Thanks&#10;not today',
        'Thanks&NewLine;not today',
        // In the description of an image, or a field
        '<img alt="Per&ograve; domani">',
        '<img alt="n&omicron;t today">',
        '<input value="n&omicron;t today">',
      ])('should take no decision from APPROVED with %j', (html) => {
        for (const reply of [
          parse(`<p>APPROVED</p><p>${html}</p>`),
          parse(`<p>APPROVED ${html}</p>`),
          parse(`<p>APPROVED</p><p>${html}</p>`, 'APPROVED'),
        ]) {
          expect(reply.isApprovalResponse).toBe(false)
          expect(reply).not.toHaveProperty('approved')
        }
      })

      it.each([
        'APPROVED&#10;REJECTED',
        'Hold on&#10;APPROVED',
        '&gt;&#10;APPROVED',
        'not&NewLine;APPROVED',
        '&lt;s&gt;APPROVED&lt;/s&gt;',
        '&amp;lt;br&amp;gt;APPROVED',
        '&quot;APPROVED&quot; is what Bob said',
        '&nbsp;APPROVED&#63;',
        '&foo;APPROVED',
        'APPR&Omicron;VED',
        '<span style="display&colon;none">APPROVED</span>',
        '<span style="display&#58none">APPROVED</span>',
        // A backslash in CSS can spell any letter
        '<span style="d\\69splay:none">APPROVED</span>',
        '<span style="display:n\\6f ne">APPROVED</span>',
        '<span style="d&#92;69splay:none">APPROVED</span>',
        '<span style="d\\000069splay:none">APPROVED</span>',
        '<span style="d\\69\nsplay:none">APPROVED</span>',
        '<span style="D\\49SPLAY:NONE">APPROVED</span>',
        '<span style="di\\splay:none">APPROVED</span>',
        '<span style="\\display:none">APPROVED</span>',
        '<span style="font-family:\\5FAE\\8F6F;display:none">APPROVED</span>',
        '<span style="font-family:\'\\5FAE\\8F6F\';d\\69splay:none">APPROVED</span>',
        "<span style=\"font-family:'\\';display:none;x:'\">APPROVED</span>",
        '<span style="font-family:a\\;display:none">APPROVED</span>',
        '<span style="font-family:\\2f\\2a;display:none;x:\\2a\\2f">APPROVED</span>',
        '<span style="font-size:0\\9">APPROVED</span>',
        '<span style="color:tr\\61nsparent">APPROVED</span>',
        // What looks like a comment here is not one in CSS
        '<span style="font-family:\\/*;display:none;x:*/">APPROVED</span>',
        "<span style=\"font-family:'/*';display:none;x:'*/'\">APPROVED</span>",
        '<span style="background:url(/*);display:none;x:url(*/)">APPROVED</span>',
        'REJECTED &foo;',
      ])('should take no decision from %j', (html) => {
        expect(parse(html)).not.toHaveProperty('approved')
      })

      // Mail clients escape the letters of a font name that are not ASCII
      it.each([
        '<div style="font-family:\'\\5FAE\\8F6F\\96C5\\9ED1\'">APPROVED</div>',
        '<div style="font-family:&quot;\\5fae\\8f6f\\96c5\\9ed1&quot;, Tahoma; font-size:14px">APPROVED</div>',
        '<div style="font-family: \\5B8B\\4F53 ; color: #000">APPROVED</div>',
        '<div style="font-family:\\FF2D\\FF33 \\30B4\\30B7\\30C3\\30AF">APPROVED</div>',
        '<div style="font-family:Foo\\ Bar">APPROVED</div>',
      ])('should approve in an escaped font: %j', (html) => {
        expect(parse(html)).toMatchObject({ approved: true })
      })

      // Mail clients mark quotes with an element, so a person typed this ">"
      describe.each([
        ['encoded', '&gt;'],
        ['as a number', '&#62;'],
        ['as it is', '>'],
        ['twice', '&gt;&nbsp;&gt;'],
      ])('with a typed ">", %s', (_name, sign) => {
        it.each(['but not yet', 'only the first one', 'when?'])(
          'should not approve above %j',
          (line) => {
            for (const html of [
              `APPROVED<br>${sign} ${line}`,
              `<p>APPROVED</p><p>${sign}${line}</p>`,
              `<p>APPROVED</p><p>${sign}</p><p>${line}</p>`,
            ]) {
              expect(parse(html)).not.toHaveProperty('approved')
              expect(parse(html, `APPROVED\n> ${line}`)).not.toHaveProperty('approved')
            }
          }
        )

        it('should keep a line that sets no known condition in the notes', () => {
          const html = `APPROVED<br>${sign} Paint it blue`
          expect(parse(html)).toMatchObject({ approved: true, notes: 'Paint it blue' })
          expect(parse(html, 'APPROVED\n> Paint it blue')).toMatchObject({
            approved: true,
            notes: 'Paint it blue',
          })
        })

        it('should take no decision from the line itself', () => {
          expect(parse(`${sign} APPROVED`)).not.toHaveProperty('approved')
          expect(parse(`Hi<br>${sign} REJECTED`)).not.toHaveProperty('approved')
        })
      })

      it('should approve above a full quote of the request that is marked with ">" only', () => {
        const sent = generateApprovalEmail('Pay only $5?', { requestId: 'r1', request: '' })
        const quoted = [
          'On Mon, Jan 5, 2026 Bot wrote:',
          ...sent.text.split('\n').map((l) => `> ${l}`),
        ]
        const escape = (line: string) => line.replace(/&/g, '&amp;').replace(/>/g, '&gt;')
        const reply = transport.parseReply(
          {
            from: 'manager@example.com',
            verifiedDomain: 'example.com',
            to: 'approvals@example.com',
            subject: 'Re: Approval',
            html: ['APPROVED', '', ...quoted].map(escape).join('<br>'),
            text: ['APPROVED', '', ...quoted].join('\n'),
          },
          { sent }
        )
        expect(reply.approved).toBe(true)
      })

      it('should still ignore a quote, also with a typed ">" in it', () => {
        const quote = '<blockquote>&gt; but not yet<br>not today</blockquote>'
        const reply = parse(`APPROVED${quote}`, 'APPROVED\n> > but not yet\n> not today')
        expect(reply.approved).toBe(true)
        expect(reply).not.toHaveProperty('notes')
      })

      it('should take no decision from entities in the plain text', () => {
        for (const text of ['Per&ograve; domani', 'Per&#242; domani', 'Per&ograve domani']) {
          expect(parse('', `APPROVED\n\n${text}`)).not.toHaveProperty('approved')
        }
      })

      it('should ignore an unknown entity in the quoted request', () => {
        const quote = '<blockquote>Fix the &amp;foo; entity &bigstar;</blockquote>'
        expect(parse(`<p>APPROVED</p>${quote}`).approved).toBe(true)
        expect(
          parse(`<p>REJECTED &ndash; trop cher, d&eacute;sol&eacute;</p>${quote}`)
        ).toMatchObject({ approved: false, notes: expect.stringContaining('trop cher, désolé') })
      })
    })

    it('should handle non-approval emails', () => {
      const email: InboundEmail = {
        from: 'user@example.com',
        verifiedDomain: 'example.com',
        to: 'support@example.com',
        subject: 'Question about the system',
        text: 'I have a question about how approvals work.',
      }

      const result = transport.parseReply(email)
      expect(result.isApprovalResponse).toBe(false)
      expect(result.approved).toBeUndefined()
    })
  })

  describe('toApprovalResult', () => {
    it('should convert parsed reply to ApprovalResult', () => {
      const reply = transport.parseReply({
        from: 'manager@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval',
        text: 'APPROVED\n\nGood to go!',
      })

      const result = transport.toApprovalResult(reply, { id: 'manager', name: 'Manager' })

      expect(result.approved).toBe(true)
      expect(result.approvedBy?.id).toBe('manager')
      expect(result.notes).toBe('Good to go!')
      expect(result.via).toBe('email')
    })

    it('should use email from address if no approver provided', () => {
      const reply = transport.parseReply({
        from: 'approver@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval',
        text: 'APPROVED',
      })

      const result = transport.toApprovalResult(reply)

      expect(result.approvedBy?.id).toBe('approver@example.com')
    })
  })

  describe('createHandler', () => {
    it('should create handler for notification payloads', async () => {
      const handler = transport.createHandler()

      const result = await handler(
        {
          to: 'user@example.com',
          body: 'Test notification',
          type: 'notification',
        },
        { transport: 'email' }
      )

      expect(result.success).toBe(true)
      expect(mockProvider.send).toHaveBeenCalled()
    })

    it('should create handler for approval payloads', async () => {
      const handler = transport.createHandler()

      const result = await handler(
        {
          to: 'manager@example.com',
          body: 'Approve this request',
          type: 'approval',
          metadata: { requestId: 'apr_handler' },
        },
        { transport: 'email' }
      )

      expect(result.success).toBe(true)
      expect(result.metadata?.requestId).toBe('apr_handler')
    })

    it('should generate request ID if not provided', async () => {
      const handler = transport.createHandler()

      const result = await handler(
        {
          to: 'manager@example.com',
          body: 'Approve this',
          type: 'approval',
        },
        { transport: 'email' }
      )

      expect(result.metadata?.requestId).toMatch(/^apr_/)
    })

    it.each(['notification', 'question', 'approval'] as const)(
      'answers to the email of the threadId, with a %s',
      async (type) => {
        const message = { to: 'ann@example.com', body: 'Hello', type }
        const threadId = '<CAF1+x@mail.example.com>'
        await transport.createHandler()({ ...message, threadId }, { transport: 'email' })

        expect(mockProvider.send).toHaveBeenCalledWith(
          expect.objectContaining({
            headers: expect.objectContaining({ 'In-Reply-To': threadId, References: threadId }),
          })
        )
      }
    )

    it.each(['question', 'approval'] as const)(
      'starts a thread for the %s of a request, whose ID is no email',
      async (type) => {
        const payload = { to: 'ann@example.com', body: 'Hello', type, threadId: 'req_1' }
        const metadata = { requestId: 'req_1' }
        const result = await transport.createHandler()(
          { ...payload, metadata },
          { transport: 'email' }
        )

        expect(result.success).toBe(true)
        const { headers } = vi.mocked(mockProvider.send).mock.calls[0]![0]
        expect(headers ?? {}).not.toHaveProperty('In-Reply-To')
      }
    )

    const notEmails = [
      '1700000000.000100',
      '<a@b>\r\nBcc: <eve@example.com>',
      '',
      '<a\0b@c>',
      '<a@b@c>',
    ]
    it.each(notEmails)(
      'does not send if the threadId is not the Message-ID of an email: %j',
      async (threadId) => {
        const message = { to: 'ann@example.com', body: 'Hello', type: 'notification' as const }
        const result = await transport.createHandler()(
          { ...message, threadId },
          { transport: 'email' }
        )

        expect(result).toMatchObject({ success: false, transport: 'email' })
        expect(result.error).toContain('is not the Message-ID of an email')
        expect(mockProvider.send).not.toHaveBeenCalled()
      }
    )

    // Untyped callers can pass a list
    const untyped = ['<abc@mail.example.com>'] as unknown as string
    it.each([...notEmails.map((id) => [id]), [untyped]])(
      'gives a result also without the handler: %j',
      async (inReplyTo) => {
        const to = 'ann@example.com'
        for (const result of [
          await transport.sendNotification({ to, message: 'Hello', inReplyTo }),
          await transport.sendApprovalRequest({
            to,
            request: 'Deploy',
            requestId: 'r1',
            inReplyTo,
          }),
        ]) {
          expect(result).toMatchObject({ success: false, transport: 'email' })
          expect(result.error).toContain('is not the Message-ID of an email')
        }
        expect(mockProvider.send).not.toHaveBeenCalled()
      }
    )
  })

  describe('register', () => {
    it('should register transport handler', () => {
      // This just verifies the method exists and doesn't throw
      expect(() => transport.register()).not.toThrow()
    })
  })
})

// =============================================================================
// Email Template Tests
// =============================================================================

describe('Email Templates', () => {
  describe('generateNotificationEmail', () => {
    it('should generate notification email', () => {
      const { subject, html, text } = generateNotificationEmail('Test message')

      expect(subject).toContain('Notification')
      expect(html).toContain('Test message')
      expect(text).toContain('Test message')
    })

    it('should include priority badge for urgent', () => {
      const { subject, html } = generateNotificationEmail('Urgent!', { priority: 'urgent' })

      expect(subject).toContain('URGENT')
      expect(html).toContain('URGENT')
    })

    it('should include metadata in context section', () => {
      const { html, text } = generateNotificationEmail('Deployment complete', {
        metadata: { version: '2.0', env: 'production' },
      })

      expect(html).toContain('version')
      expect(html).toContain('2.0')
      expect(text).toContain('version: 2.0')
    })

    it('should use custom brand name', () => {
      const { subject } = generateNotificationEmail('Test', {
        templates: { brandName: 'Acme Corp' },
      })

      expect(subject).toContain('Acme Corp')
    })

    it('should escape HTML in message', () => {
      const { html } = generateNotificationEmail('<script>alert("xss")</script>')

      expect(html).not.toContain('<script>')
      expect(html).toContain('&lt;script&gt;')
    })
  })

  describe('generateApprovalEmail', () => {
    it('should generate approval email', () => {
      const requestData: ApprovalRequestData = {
        requestId: 'apr_123',
        request: 'Test approval',
      }

      const { subject, html, text } = generateApprovalEmail('Approve this', requestData)

      expect(subject).toContain('Approval Required')
      expect(html).toContain('Approve this')
      expect(text).toContain('APPROVED')
      expect(text).toContain('REJECTED')
    })

    it('should include approval buttons when URLs provided', () => {
      const requestData: ApprovalRequestData = {
        requestId: 'apr_123',
        request: 'Test',
      }

      const { html } = generateApprovalEmail('Test', requestData, {
        approveUrl: 'https://example.com/approve',
        rejectUrl: 'https://example.com/reject',
      })

      expect(html).toContain('https://example.com/approve')
      expect(html).toContain('https://example.com/reject')
      expect(html).toContain('btn-primary')
      expect(html).toContain('btn-danger')
    })

    it('should include context in email', () => {
      const requestData: ApprovalRequestData = {
        requestId: 'apr_123',
        request: 'Expense',
        context: { amount: 500, category: 'Travel' },
      }

      const { html, text } = generateApprovalEmail('Expense approval', requestData)

      expect(html).toContain('amount')
      expect(html).toContain('500')
      expect(text).toContain('amount: 500')
    })

    it('should include expiration notice', () => {
      const requestData: ApprovalRequestData = {
        requestId: 'apr_123',
        request: 'Test',
        expiresAt: Date.now() + 86400000,
      }

      const { html } = generateApprovalEmail('Test', requestData)

      expect(html).toContain('expires')
    })

    it('should include request ID in footer', () => {
      const requestData: ApprovalRequestData = {
        requestId: 'apr_test_id',
        request: 'Test',
      }

      const { html, text } = generateApprovalEmail('Test', requestData)

      expect(html).toContain('apr_test_id')
      expect(text).toContain('apr_test_id')
    })

    it('should include reply instructions', () => {
      const requestData: ApprovalRequestData = {
        requestId: 'apr_123',
        request: 'Test',
      }

      const { html, text } = generateApprovalEmail('Test', requestData)

      expect(html).toContain('Reply via Email')
      expect(text).toContain('reply to this email')
    })
  })
})

// =============================================================================
// Resend Provider Tests
// =============================================================================

describe('createResendProvider', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('should create provider with name "resend"', () => {
    const provider = createResendProvider({ apiKey: 'test-key' })
    expect(provider.name).toBe('resend')
  })

  it('names itself, as Resend refuses a request without a User-Agent', async () => {
    const mockFetch = vi.fn(async (_url: string, init: RequestInit) =>
      new Headers(init.headers).has('User-Agent')
        ? Response.json({ id: 'resend_msg_123' })
        : Response.json({ message: 'Forbidden' }, { status: 403 })
    )
    vi.stubGlobal('fetch', mockFetch)
    const provider = createResendProvider({ apiKey: 'test-api-key' })
    const email = { to: 'ann@example.com', from: 'bot@example.com', subject: 'Hi', text: 'Hello' }
    expect(await provider.send(email)).toMatchObject({ success: true })
    expect(await provider.verify!()).toBe(true)
    vi.unstubAllGlobals()
  })

  it('should send email via Resend API', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 'resend_msg_123' }),
    })
    vi.stubGlobal('fetch', mockFetch)

    const provider = createResendProvider({ apiKey: 'test-api-key' })
    const result = await provider.send({
      to: 'user@example.com',
      from: 'sender@example.com',
      subject: 'Test',
      text: 'Hello',
    })

    expect(result.success).toBe(true)
    expect(result.messageId).toBe('resend_msg_123')
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-api-key',
        }),
      })
    )

    vi.unstubAllGlobals()
  })

  it('should handle API errors', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      statusText: 'Unauthorized',
      json: () => Promise.resolve({ message: 'Invalid API key' }),
    })
    vi.stubGlobal('fetch', mockFetch)

    const provider = createResendProvider({ apiKey: 'invalid-key' })
    const result = await provider.send({
      to: 'user@example.com',
      from: 'sender@example.com',
      subject: 'Test',
      text: 'Hello',
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe('Invalid API key')

    vi.unstubAllGlobals()
  })

  it('should handle network errors', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'))
    vi.stubGlobal('fetch', mockFetch)

    const provider = createResendProvider({ apiKey: 'test-key' })
    const result = await provider.send({
      to: 'user@example.com',
      from: 'sender@example.com',
      subject: 'Test',
      text: 'Hello',
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe('Network error')

    vi.unstubAllGlobals()
  })

  it('should use custom API URL', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 'msg_123' }),
    })
    vi.stubGlobal('fetch', mockFetch)

    const provider = createResendProvider({
      apiKey: 'test-key',
      apiUrl: 'https://custom.api.com',
    })
    await provider.send({
      to: 'user@example.com',
      from: 'sender@example.com',
      subject: 'Test',
      text: 'Hello',
    })

    expect(mockFetch).toHaveBeenCalledWith('https://custom.api.com/emails', expect.any(Object))

    vi.unstubAllGlobals()
  })

  it('should verify provider configuration', async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', mockFetch)

    const provider = createResendProvider({ apiKey: 'test-key' })
    const isValid = await provider.verify!()

    expect(isValid).toBe(true)
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.resend.com/domains',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-key',
        }),
      })
    )

    vi.unstubAllGlobals()
  })
})

// =============================================================================
// Type Guard Tests
// =============================================================================

describe('Type Guards', () => {
  describe('isEmailTransportConfig', () => {
    it('should return true for valid email config', () => {
      const config: EmailTransportConfig = {
        transport: 'email',
        apiKey: 'test',
      }
      expect(isEmailTransportConfig(config)).toBe(true)
    })

    it('should return false for other transport types', () => {
      expect(isEmailTransportConfig({ transport: 'slack' })).toBe(false)
      expect(isEmailTransportConfig({ transport: 'sms' })).toBe(false)
    })

    it('should return false for non-objects', () => {
      expect(isEmailTransportConfig(null)).toBe(false)
      expect(isEmailTransportConfig('email')).toBe(false)
      expect(isEmailTransportConfig(undefined)).toBe(false)
    })
  })

  describe('isApproved / isRejected', () => {
    it('should identify approved replies', () => {
      const reply = parseApprovalReply({
        from: 'test@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval',
        text: 'APPROVED',
      })

      expect(isApproved(reply)).toBe(true)
      expect(isRejected(reply)).toBe(false)
    })

    it('should identify rejected replies', () => {
      const reply = parseApprovalReply({
        from: 'test@example.com',
        verifiedDomain: 'example.com',
        to: 'approvals@example.com',
        subject: 'Re: Approval',
        text: 'REJECTED',
      })

      expect(isApproved(reply)).toBe(false)
      expect(isRejected(reply)).toBe(true)
    })

    it('should return false for non-approval replies', () => {
      const reply = parseApprovalReply({
        from: 'test@example.com',
        verifiedDomain: 'example.com',
        to: 'support@example.com',
        subject: 'General question',
        text: 'How does this work?',
      })

      expect(isApproved(reply)).toBe(false)
      expect(isRejected(reply)).toBe(false)
    })
  })
})

// =============================================================================
// Factory Function Tests
// =============================================================================

describe('Factory Functions', () => {
  describe('createEmailTransport', () => {
    it('should create transport with config', () => {
      const transport = createEmailTransport({
        apiKey: 'test-key',
        from: 'test@example.com',
      })

      expect(transport).toBeInstanceOf(EmailTransport)
      expect(transport.getConfig().from).toBe('test@example.com')
    })
  })

  describe('createEmailTransportWithProvider', () => {
    it('should create transport with custom provider', () => {
      const provider = createMockProvider()
      const transport = createEmailTransportWithProvider(provider, {
        from: 'custom@example.com',
      })

      expect(transport.getProvider()).toBe(provider)
      expect(transport.getConfig().from).toBe('custom@example.com')
    })
  })
})

// =============================================================================
// Integration Tests
// =============================================================================

describe('Integration', () => {
  it('should handle full approval workflow', async () => {
    const mockProvider = createMockProvider()
    const transport = createEmailTransportWithProvider(mockProvider, {
      from: 'approvals@example.com',
      approvalBaseUrl: 'https://app.example.com/approve',
    })

    // 1. Send approval request
    const sendResult = await transport.sendApprovalRequest({
      to: 'manager@example.com',
      request: 'Deploy v2.0 to production',
      requestId: 'apr_deploy_123',
      context: { version: '2.0', environment: 'production' },
    })

    expect(sendResult.success).toBe(true)

    // 2. Simulate email reply
    const replyEmail: InboundEmail = {
      from: 'manager@example.com',
      verifiedDomain: 'example.com',
      to: 'approvals@example.com',
      subject: 'Re: Approval Required: Deploy v2.0 to production',
      text: 'APPROVED\n\nLooks good, proceed with deployment.\n\nRequest ID: apr_deploy_123',
    }

    // 3. Parse reply
    const parsed = transport.parseReply(replyEmail)

    expect(parsed.isApprovalResponse).toBe(true)
    expect(parsed.approved).toBe(true)
    expect(parsed.requestId).toBe('apr_deploy_123')
    expect(parsed.notes).toContain('proceed with deployment')

    // 4. Convert to ApprovalResult
    const result = transport.toApprovalResult(parsed, { id: 'manager', name: 'Manager' })

    expect(result.approved).toBe(true)
    expect(result.approvedBy?.id).toBe('manager')
    expect(result.via).toBe('email')
  })

  it('should handle notification with rich content', async () => {
    const mockProvider = createMockProvider()
    const transport = createEmailTransportWithProvider(mockProvider, {
      from: 'notifications@example.com',
      templates: {
        brandName: 'Acme Workflows',
        primaryColor: '#007bff',
        footerText: 'Powered by Acme Workflows',
      },
    })

    await transport.sendNotification({
      to: 'team@example.com',
      message: 'Weekly report is ready',
      subject: 'Weekly Status Report',
      priority: 'normal',
      metadata: {
        reportUrl: 'https://reports.example.com/weekly',
        period: '2025-01-20 to 2025-01-27',
        highlights: 'All KPIs met',
      },
    })

    const sentEmail = (mockProvider.send as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as EmailMessage
    expect(sentEmail.subject).toContain('Weekly Status Report')
    expect(sentEmail.html).toContain('Weekly report is ready')
    expect(sentEmail.html).toContain('reportUrl')
    expect(sentEmail.text).toContain('Powered by Acme Workflows')
  })
})
