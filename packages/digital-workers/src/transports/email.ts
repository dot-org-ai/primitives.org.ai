/**
 * Email Transport Adapter for digital-workers
 *
 * Implements the transport interface for sending notifications, approval requests,
 * and handling email replies. Designed primarily for Resend but with a
 * provider-agnostic interface.
 *
 * @packageDocumentation
 */

import { isVerifiedSender, UNVERIFIED_SENDER } from '../utils/address.js'
import type {
  TransportConfig,
  MessagePayload,
  DeliveryResult,
  TransportHandler,
} from '../transports.js'
import { registerTransport, type TransportRegistry } from '../transports.js'
import type { WorkerRef, ApprovalResult, ContactChannel } from '../types.js'
import { linesNotIn } from '../utils/lines-in-text.js'
import { generateRequestId } from '../utils/id.js'
import { readApprovalDecision, type ApprovalDecision } from '../utils/decision.js'
import {
  hasEntity,
  htmlToText,
  readSent,
  splitReply,
  UNKNOWN,
  type SentEmail,
} from './email-reply.js'

// =============================================================================
// Email Provider Interface (Provider-Agnostic)
// =============================================================================

/**
 * Email message to be sent
 */
export interface EmailMessage {
  /** Recipient email address(es) */
  to: string | string[]
  /** Sender email address */
  from: string
  /** Reply-to address */
  replyTo?: string
  /** Email subject line */
  subject: string
  /** Plain text body */
  text?: string
  /** HTML body */
  html?: string
  /** Custom headers */
  headers?: Record<string, string>
  /** Attachments */
  attachments?: EmailAttachment[]
  /** Tags for categorization */
  tags?: EmailTag[]
}

/**
 * Email attachment
 */
export interface EmailAttachment {
  /** Filename */
  filename: string
  /** Content as base64 or Buffer */
  content: string | ArrayBuffer
  /** MIME type */
  contentType?: string
}

/**
 * Email tag for categorization
 */
export interface EmailTag {
  /** Tag name */
  name: string
  /** Tag value */
  value: string
}

/**
 * Result of sending an email
 */
export interface EmailSendResult {
  /** Whether the send was successful */
  success: boolean
  /** Provider-specific message ID */
  messageId?: string
  /** Error message if failed */
  error?: string
  /** Raw provider response */
  raw?: unknown
}

/**
 * Email provider interface - implement this for different email services
 */
export interface EmailProvider {
  /** Provider name (e.g., 'resend', 'sendgrid', 'ses') */
  name: string
  /** Send an email */
  send(message: EmailMessage): Promise<EmailSendResult>
  /** Verify the provider is configured correctly */
  verify?(): Promise<boolean>
}

// =============================================================================
// Email Transport Configuration
// =============================================================================

/**
 * Email transport configuration
 */
export interface EmailTransportConfig extends TransportConfig {
  transport: 'email'
  /** Only Resend is built in. Give any other provider as `customProvider`. */
  provider?: 'resend' | 'custom'
  /** API key for the provider */
  apiKey?: string
  /** API URL (for custom providers) */
  apiUrl?: string
  /** Default sender address */
  from?: string
  /** Default reply-to address */
  replyTo?: string
  /** Base URL for approval links */
  approvalBaseUrl?: string
  /** Custom email provider instance */
  customProvider?: EmailProvider
  /** Template options */
  templates?: EmailTemplateOptions
}

/**
 * Template customization options
 */
export interface EmailTemplateOptions {
  /** Your own CSS. It goes into the email as it is, so it must not come from someone you do not trust. */
  styles?: string
  /** Company/product name */
  brandName?: string
  /**
   * CSS color of the main button in the default styles. Your own `styles` replace it. A color with
   * `<`, `>`, `{`, `}` or `;` throws.
   */
  primaryColor?: string
  /** Footer, as text and not HTML */
  footerText?: string
}

// =============================================================================
// Approval Request/Response Types
// =============================================================================

/**
 * Approval request data encoded in email
 */
export interface ApprovalRequestData {
  /** Unique approval request ID */
  requestId: string
  /** What is being requested */
  request: string
  /** Who initiated the request */
  requestedBy?: WorkerRef | string
  /** Additional context */
  context?: Record<string, unknown>
  /** Expiration timestamp */
  expiresAt?: number
  /** Callback URL for webhook notifications */
  callbackUrl?: string
}

/**
 * Parsed email reply for approval
 */
export interface ParsedEmailReply {
  /**
   * Whether the reply contains a clear decision by a verified sender. If not, look at
   * `senderVerified`: ask the person again only when it is true.
   */
  isApprovalResponse: boolean
  /** Whether `verifiedDomain` is the domain in From. The parser always sets it. */
  senderVerified?: boolean
  /** The decision, absent when the reply contains none */
  approved?: boolean
  /** The approval request ID, absent when the email has none or names several */
  requestId?: string
  /**
   * Every other line of the reply that has no quote mark, such as a greeting, mail headers
   * or a signature. One full copy of the request is left out. The notes may hold a
   * condition that was not recognized, so show them to a person.
   */
  notes?: string
  /** The From header, forgeable unless `senderVerified`. Check it against whoever was asked. */
  from?: string
  /** When they replied */
  repliedAt?: Date
  /** Raw email content */
  rawContent?: string
}

/**
 * Inbound email for parsing
 */
export interface InboundEmail {
  /** Sender address, as the From header gives it */
  from: string
  /**
   * The domain in `from`, set only when your own mail server or provider reports that this
   * message passed DMARC for it. Without it, or with any other domain, the email decides
   * nothing. Never read it from an Authentication-Results header that your own server did
   * not add, because the sender can write one.
   */
  verifiedDomain?: string
  /** Recipient address */
  to: string | string[]
  /** Email subject */
  subject: string
  /** Plain text body */
  text?: string
  /** HTML body */
  html?: string
  /** In-Reply-To header */
  inReplyTo?: string
  /** References header */
  references?: string
  /** Custom headers */
  headers?: Record<string, string>
}

// =============================================================================
// Resend Provider Implementation
// =============================================================================

function toBase64(content: ArrayBuffer): string {
  let binary = ''
  for (const byte of new Uint8Array(content)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** Required by Resend, and not sent by `fetch` in Cloudflare Workers */
const USER_AGENT = 'digital-workers'

/**
 * Resend email provider
 *
 * @example
 * ```ts
 * const resend = createResendProvider({ apiKey: 'your-api-key' })
 * const transport = new EmailTransport({ transport: 'email', customProvider: resend })
 * ```
 */
export function createResendProvider(config: { apiKey: string; apiUrl?: string }): EmailProvider {
  const apiUrl = config.apiUrl || 'https://api.resend.com'

  return {
    name: 'resend',

    async send(message: EmailMessage): Promise<EmailSendResult> {
      try {
        const response = await fetch(`${apiUrl}/emails`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT,
          },
          body: JSON.stringify({
            from: message.from,
            to: Array.isArray(message.to) ? message.to : [message.to],
            subject: message.subject,
            text: message.text,
            html: message.html,
            reply_to: message.replyTo,
            headers: message.headers,
            tags: message.tags,
            attachments: message.attachments?.map(({ filename, content, contentType }) => ({
              filename,
              content: typeof content === 'string' ? content : toBase64(content),
              content_type: contentType,
            })),
          }),
        })

        if (!response.ok) {
          const error = await response.json().catch(() => ({ message: response.statusText }))
          return {
            success: false,
            error: (error as { message?: string }).message || 'Failed to send email',
            raw: error,
          }
        }

        const result = (await response.json()) as { id?: string }
        const sendResult: EmailSendResult = {
          success: true,
          raw: result,
        }
        if (result.id) {
          sendResult.messageId = result.id
        }
        return sendResult
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        }
      }
    },

    async verify(): Promise<boolean> {
      try {
        const response = await fetch(`${apiUrl}/domains`, {
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            'User-Agent': USER_AGENT,
          },
        })
        return response.ok
      } catch {
        return false
      }
    },
  }
}

// =============================================================================
// Threads
// =============================================================================

/** One @, and no spaces or control characters, which could end the header */
const MESSAGE_ID = /^<[^<>@\s\p{Cc}]+@[^<>@\s\p{Cc}]+>$/u

/** The result for an ID that no email can have, and nothing for any other */
function notAnswered(inReplyTo: unknown): DeliveryResult | undefined {
  if (inReplyTo === undefined) return undefined
  // test() takes a list with one ID for its text
  if (typeof inReplyTo === 'string' && MESSAGE_ID.test(inReplyTo)) return undefined
  const id = JSON.stringify(inReplyTo)
  return {
    success: false,
    transport: 'email',
    error: `Not sent, because the threadId ${id} is not the Message-ID of an email, such as <abc@mail.example.com>`,
  }
}

/** The headers of an answer to an email: https://www.rfc-editor.org/rfc/rfc5322#section-3.6.4 */
const threadHeaders = (inReplyTo: string): Record<string, string> => ({
  'In-Reply-To': inReplyTo,
  References: inReplyTo,
})

// =============================================================================
// Email Templates
// =============================================================================

/** The color, unless it could end its declaration or the style sheet, or load an image */
function safeColor(primaryColor = '#0066cc'): string {
  // A backslash can spell url( in another way
  if (!/[<>{};\\]|url\(|image/i.test(primaryColor)) return primaryColor
  throw new Error(
    'primaryColor of the email templates must be a CSS color, without < > { } ; \\ and any image or url()'
  )
}

/**
 * Default CSS styles for email templates
 */
const defaultStyles = (primaryColor?: string) => `
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
    line-height: 1.6;
    color: #333;
    max-width: 600px;
    margin: 0 auto;
    padding: 20px;
  }
  .container {
    background: #ffffff;
    border: 1px solid #e5e5e5;
    border-radius: 8px;
    padding: 24px;
  }
  .header {
    border-bottom: 1px solid #e5e5e5;
    padding-bottom: 16px;
    margin-bottom: 20px;
  }
  .header h1 {
    margin: 0;
    font-size: 20px;
    color: #111;
  }
  .content {
    margin-bottom: 24px;
  }
  .content p {
    margin: 0 0 16px;
  }
  .context {
    background: #f9f9f9;
    border-radius: 6px;
    padding: 16px;
    margin: 16px 0;
  }
  .context-item {
    display: flex;
    margin-bottom: 8px;
  }
  .context-label {
    font-weight: 600;
    min-width: 120px;
    color: #666;
  }
  .actions {
    display: flex;
    gap: 12px;
    margin-top: 24px;
  }
  .btn {
    display: inline-block;
    padding: 12px 24px;
    border-radius: 6px;
    text-decoration: none;
    font-weight: 600;
    text-align: center;
  }
  .btn-primary {
    background: ${safeColor(primaryColor)};
    color: #ffffff;
  }
  .btn-danger {
    background: #dc3545;
    color: #ffffff;
  }
  .btn-secondary {
    background: #6c757d;
    color: #ffffff;
  }
  .footer {
    margin-top: 24px;
    padding-top: 16px;
    border-top: 1px solid #e5e5e5;
    font-size: 12px;
    color: #666;
  }
  .reply-instructions {
    background: #fff3cd;
    border: 1px solid #ffc107;
    border-radius: 6px;
    padding: 12px;
    margin-top: 16px;
    font-size: 13px;
  }
`

/**
 * Generate notification email HTML
 */
export function generateNotificationEmail(
  message: string,
  options: {
    subject?: string
    priority?: 'low' | 'normal' | 'high' | 'urgent'
    metadata?: Record<string, unknown>
    templates?: EmailTemplateOptions
  } = {}
): { subject: string; html: string; text: string } {
  const priority = options.priority ?? 'normal'
  const metadata = options.metadata
  const templates = options.templates ?? {}
  const styles = templates.styles || defaultStyles(templates.primaryColor)
  const brandName = templates.brandName || 'Digital Workers'
  const footerText = templates.footerText || 'Sent via Digital Workers notification system'

  const priorityBadge =
    priority === 'urgent' || priority === 'high'
      ? `<span style="background: #dc3545; color: white; padding: 2px 8px; border-radius: 4px; font-size: 12px; margin-left: 8px;">${priority.toUpperCase()}</span>`
      : ''

  const subject =
    options.subject || `[${brandName}] Notification${priority === 'urgent' ? ' - URGENT' : ''}`

  const contextHtml = metadata
    ? `
    <div class="context">
      ${Object.entries(metadata)
        .map(
          ([key, value]) =>
            `<div class="context-item"><span class="context-label">${escapeHtml(
              key
            )}:</span><span>${escapeHtml(String(value))}</span></div>`
        )
        .join('')}
    </div>
  `
    : ''

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>${styles}</style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Notification${priorityBadge}</h1>
    </div>
    <div class="content">
      <p>${escapeHtml(message)}</p>
      ${contextHtml}
    </div>
    <div class="footer">
      <p>${escapeHtml(footerText)}</p>
    </div>
  </div>
</body>
</html>
`

  const text = `${brandName} Notification\n\n${message}\n\n${
    metadata
      ? Object.entries(metadata)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n')
      : ''
  }\n\n${footerText}`

  return { subject, html, text }
}

/**
 * Generate approval request email HTML
 */
export function generateApprovalEmail(
  request: string,
  requestData: ApprovalRequestData,
  options: {
    approveUrl?: string
    rejectUrl?: string
    templates?: EmailTemplateOptions
  } = {}
): { subject: string; html: string; text: string } {
  const { approveUrl, rejectUrl } = options
  const templates = options.templates ?? {}
  const styles = templates.styles || defaultStyles(templates.primaryColor)
  const brandName = templates.brandName || 'Digital Workers'
  const footerText = templates.footerText || 'Sent via Digital Workers approval system'

  const subject = `[${brandName}] Approval Required: ${truncate(request, 50)}`

  const contextHtml = requestData.context
    ? `
    <div class="context">
      <strong>Additional Context:</strong>
      ${Object.entries(requestData.context)
        .map(
          ([key, value]) =>
            `<div class="context-item"><span class="context-label">${escapeHtml(
              key
            )}:</span><span>${escapeHtml(String(value))}</span></div>`
        )
        .join('')}
    </div>
  `
    : ''

  const actionsHtml =
    approveUrl && rejectUrl
      ? `
    <div class="actions">
      <a href="${escapeHtml(approveUrl)}" class="btn btn-primary">Approve</a>
      <a href="${escapeHtml(rejectUrl)}" class="btn btn-danger">Reject</a>
    </div>
  `
      : ''

  const replyInstructions = `
    <div class="reply-instructions">
      <strong>Reply via Email:</strong> You can also respond by replying to this email with:
      <ul style="margin: 8px 0; padding-left: 20px;">
        <li><strong>APPROVED</strong> - to approve this request</li>
        <li><strong>REJECTED</strong> - to reject this request</li>
      </ul>
      Add any notes after your decision.
    </div>
  `

  const expiresHtml = requestData.expiresAt
    ? `<p style="color: #dc3545; font-size: 13px;">This request expires at ${new Date(
        requestData.expiresAt
      ).toLocaleString()}</p>`
    : ''

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>${styles}</style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Approval Required</h1>
    </div>
    <div class="content">
      <p><strong>Request:</strong></p>
      <p>${escapeHtml(request)}</p>
      ${contextHtml}
      ${expiresHtml}
      ${actionsHtml}
      ${replyInstructions}
    </div>
    <div class="footer">
      <p>${escapeHtml(footerText)}</p>
      <p style="font-size: 10px; color: #999;">Request ID: ${escapeHtml(requestData.requestId)}</p>
    </div>
  </div>
</body>
</html>
`

  const text = `${brandName} - Approval Required

Request: ${request}

${
  requestData.context
    ? Object.entries(requestData.context)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n')
    : ''
}

To respond, reply to this email with:
- APPROVED - to approve this request
- REJECTED - to reject this request

Add any notes after your decision.

${
  requestData.expiresAt
    ? `This request expires at ${new Date(requestData.expiresAt).toLocaleString()}`
    : ''
}

${footerText}
Request ID: ${requestData.requestId}`

  return { subject, html, text }
}

// =============================================================================
// Email Reply Parser
// =============================================================================

/**
 * The longest body that is read. A decision in a longer one is not used, because a
 * condition could follow the part that was read.
 */
const MAX_BODY_LENGTH = 200_000

const DEFAULT_SENDER = 'approvals@example.com'

export type { SentEmail }

export interface ParseReplyOptions {
  /**
   * The request that was sent. Its words then never approve, and an unmarked quote of the
   * whole email does not stop an approval. Without it, conditions and questions in the
   * request do, when the mail client does not mark the quote.
   */
  sent?: SentEmail
}

let templates: SentEmail[] | undefined

/** Our request email with unknown content, with and without buttons */
function requestTemplates(): SentEmail[] {
  const data = { requestId: UNKNOWN, request: UNKNOWN }
  const links = { approveUrl: '#', rejectUrl: '#' }
  return (templates ??= [
    generateApprovalEmail(UNKNOWN, data),
    generateApprovalEmail(UNKNOWN, data, links),
  ])
}

/**
 * Find the one request that an email is about.
 *
 * The request text is quoted in the email and may itself mention a request ID,
 * so an email that names two different IDs identifies neither.
 */
function findRequestId(subject: string, content: string): string | undefined {
  const read = (text: string) =>
    [...text.matchAll(/Request ID:[\s*]*([^\s<>"'*]+)/gi)].map(
      (match) => /^.*[\w-]/s.exec(match[1]!)?.[0] ?? ''
    )
  const ids = new Set([
    // Long subjects are shortened, which can cut an ID in half
    ...(subject.trimEnd().endsWith('...') ? [] : read(subject)),
    ...read(content),
  ])
  ids.delete('')
  return ids.size === 1 ? [...ids][0] : undefined
}

/**
 * Parse an email reply for approval response
 *
 * Only a clear decision at the start of the reply counts, above the first sign of a
 * quoted or forwarded message. Text below that sign can stop an approval but never
 * give one. When `isApprovalResponse` is false, record nothing and ask the person
 * again to write the decision at the top. Show `notes` to a person before acting:
 * they hold every other line that has no quote mark, except a full copy of the request.
 *
 * An email without a matching `verifiedDomain` holds no decision, whatever it says.
 *
 * This does not know who was asked. Before acting on the result, check that `from` is
 * the person who was asked, and that `requestId` is the request in question.
 */
export function parseApprovalReply(
  email: InboundEmail,
  options: ParseReplyOptions = {}
): ParsedEmailReply {
  const { text = '', html = '' } = email
  const from = email.from
  const senderVerified = isVerifiedSender(email)
  if (text.length > MAX_BODY_LENGTH || html.length > MAX_BODY_LENGTH) {
    const rawContent = (text.trim() ? text : html).slice(0, MAX_BODY_LENGTH)
    return { isApprovalResponse: false, senderVerified, from, repliedAt: new Date(), rawContent }
  }

  const sent = readSent(requestTemplates(), options.sent, from)
  const read = (body: string, hidden = ''): ApprovalDecision => {
    const { own, rest, check, harmless } = splitReply(body, sent)
    const { approved } = readApprovalDecision(own, joinLines(check, hidden))
    if (approved === undefined || hasEntity(joinLines(own, rest, hidden))) return {}
    const notes = joinLines(readApprovalDecision(own).notes, rest, hidden, harmless)
    return { approved, ...(notes && { notes }) }
  }

  const shown = htmlToText(html)
  const content = text.trim() ? text.replace(/\r\n?/g, '\n') : shown.text
  let decision = text.trim() ? read(content) : read(shown.text, shown.hidden)
  if (decision.approved && text.trim() && html.trim()) {
    // The plain text version does not show what was struck out or hidden, or images
    const other = read(shown.text, shown.hidden)
    // A line that only the plain text marks as a quote is not in the notes yet
    // `^` also matches after U+2028 and U+2029, so the blanks must stop there, or it takes minutes
    const plain = content.replace(/^[^\S\n\u2028\u2029]*>.*$/gm, '').replace(/\s+/g, ' ')
    const lines = (other.notes ?? '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim())
    const notes = joinLines(decision.notes, linesNotIn(plain, lines).join('\n'))
    decision = other.approved ? { approved: true, ...(notes && { notes }) } : {}
  }
  const { approved, notes } = senderVerified ? decision : {}
  const requestId = findRequestId(email.subject || '', content)

  // Build result with only defined properties
  return {
    isApprovalResponse: approved !== undefined,
    senderVerified,
    from,
    repliedAt: new Date(),
    rawContent: content,
    ...(approved !== undefined && { approved }),
    ...(requestId !== undefined && { requestId }),
    ...(notes !== undefined && { notes }),
  }
}

// =============================================================================
// EmailTransport Class
// =============================================================================

/**
 * Email transport for digital-workers notifications and approvals
 *
 * @example
 * ```ts
 * // Create with Resend
 * const transport = new EmailTransport({
 *   apiKey: process.env.RESEND_API_KEY,
 *   from: 'notifications@example.com',
 *   approvalBaseUrl: 'https://app.example.com/approvals',
 * })
 *
 * // Send notification
 * await transport.sendNotification({
 *   to: 'user@example.com',
 *   message: 'Deployment completed',
 *   priority: 'normal',
 * })
 *
 * // Send approval request
 * await transport.sendApprovalRequest({
 *   to: 'manager@example.com',
 *   request: 'Expense: $500 for cloud services',
 *   requestId: 'apr_123',
 *   context: { amount: 500, category: 'Infrastructure' },
 * })
 * ```
 */
export class EmailTransport {
  private provider: EmailProvider
  private config: EmailTransportConfig

  constructor(config: EmailTransportConfig) {
    this.config = config
    safeColor(config.templates?.primaryColor)

    // Initialize provider
    if (config.customProvider) {
      this.provider = config.customProvider
    } else if (config.provider && config.provider !== 'resend') {
      throw new Error(
        `Email provider "${config.provider}" is not built in. Give it as customProvider.`
      )
    } else if (config.apiKey) {
      const providerConfig: { apiKey: string; apiUrl?: string } = {
        apiKey: config.apiKey,
      }
      if (config.apiUrl) {
        providerConfig.apiUrl = config.apiUrl
      }
      this.provider = createResendProvider(providerConfig)
    } else {
      throw new Error('Email transport requires either apiKey or customProvider')
    }
  }

  /**
   * Get the underlying email provider
   */
  getProvider(): EmailProvider {
    return this.provider
  }

  /**
   * Get the transport configuration
   */
  getConfig(): EmailTransportConfig {
    return this.config
  }

  /**
   * Send a notification email
   */
  async sendNotification(options: {
    to: string | string[]
    message: string
    subject?: string
    priority?: 'low' | 'normal' | 'high' | 'urgent'
    metadata?: Record<string, unknown>
    from?: string
    replyTo?: string
    /** The Message-ID of the email to answer to, such as `<abc@mail.example.com>` */
    inReplyTo?: string
  }): Promise<DeliveryResult> {
    const refusal = notAnswered(options.inReplyTo)
    if (refusal) return refusal

    const templateOptions: {
      subject?: string
      priority?: 'low' | 'normal' | 'high' | 'urgent'
      metadata?: Record<string, unknown>
      templates?: EmailTemplateOptions
    } = {}

    if (options.subject) {
      templateOptions.subject = options.subject
    }
    if (options.priority) {
      templateOptions.priority = options.priority
    }
    if (options.metadata) {
      templateOptions.metadata = options.metadata
    }
    if (this.config.templates) {
      templateOptions.templates = this.config.templates
    }

    const { subject, html, text } = generateNotificationEmail(options.message, templateOptions)

    const emailMessage: EmailMessage = {
      to: options.to,
      from: options.from || this.config.from || 'notifications@example.com',
      subject,
      html,
      text,
      tags: [
        { name: 'type', value: 'notification' },
        { name: 'priority', value: options.priority || 'normal' },
      ],
      ...(options.inReplyTo !== undefined && { headers: threadHeaders(options.inReplyTo) }),
    }

    const replyTo = options.replyTo || this.config.replyTo
    if (replyTo) {
      emailMessage.replyTo = replyTo
    }

    const result = await this.provider.send(emailMessage)

    const deliveryResult: DeliveryResult = {
      success: result.success,
      transport: 'email',
      metadata: { provider: this.provider.name, raw: result.raw },
    }

    if (result.messageId) {
      deliveryResult.messageId = result.messageId
    }
    if (result.error) {
      deliveryResult.error = result.error
    }

    return deliveryResult
  }

  /**
   * Create the approval request email, as `sendApprovalRequest()` sends it
   */
  renderApprovalRequest(requestData: ApprovalRequestData): {
    subject: string
    html: string
    text: string
    from: string
    replyTo?: string
    approveUrl?: string
    rejectUrl?: string
  } {
    // Generate approval/reject URLs if base URL is configured
    let approveUrl: string | undefined
    let rejectUrl: string | undefined

    if (this.config.approvalBaseUrl) {
      const baseUrl = this.config.approvalBaseUrl.replace(/\/$/, '')
      approveUrl = `${baseUrl}/${requestData.requestId}/approve`
      rejectUrl = `${baseUrl}/${requestData.requestId}/reject`
    }

    const templateOptions: {
      approveUrl?: string
      rejectUrl?: string
      templates?: EmailTemplateOptions
    } = {}

    if (approveUrl) {
      templateOptions.approveUrl = approveUrl
    }
    if (rejectUrl) {
      templateOptions.rejectUrl = rejectUrl
    }
    if (this.config.templates) {
      templateOptions.templates = this.config.templates
    }

    return {
      ...generateApprovalEmail(requestData.request, requestData, templateOptions),
      from: this.config.from || DEFAULT_SENDER,
      ...(this.config.replyTo && { replyTo: this.config.replyTo }),
      ...(approveUrl && { approveUrl }),
      ...(rejectUrl && { rejectUrl }),
    }
  }

  /**
   * Send an approval request email
   */
  async sendApprovalRequest(options: {
    to: string | string[]
    request: string
    requestId: string
    requestedBy?: WorkerRef | string
    context?: Record<string, unknown>
    expiresAt?: Date | number
    callbackUrl?: string
    from?: string
    replyTo?: string
    /** The Message-ID of the email to answer to, such as `<abc@mail.example.com>` */
    inReplyTo?: string
  }): Promise<DeliveryResult> {
    const refusal = notAnswered(options.inReplyTo)
    if (refusal) return refusal

    const requestData: ApprovalRequestData = {
      requestId: options.requestId,
      request: options.request,
    }

    if (options.requestedBy) {
      requestData.requestedBy = options.requestedBy
    }
    if (options.context) {
      requestData.context = options.context
    }
    if (options.expiresAt) {
      requestData.expiresAt =
        options.expiresAt instanceof Date ? options.expiresAt.getTime() : options.expiresAt
    }
    if (options.callbackUrl) {
      requestData.callbackUrl = options.callbackUrl
    }

    const rendered = this.renderApprovalRequest(requestData)
    const { subject, html, text, approveUrl, rejectUrl } = rendered

    const emailMessage: EmailMessage = {
      to: options.to,
      from: options.from || rendered.from,
      subject,
      html,
      text,
      headers: {
        'X-Approval-Request-Id': options.requestId,
        ...(options.inReplyTo !== undefined && threadHeaders(options.inReplyTo)),
      },
      tags: [
        { name: 'type', value: 'approval' },
        { name: 'request_id', value: options.requestId },
      ],
    }

    const replyTo = options.replyTo || rendered.replyTo
    if (replyTo) {
      emailMessage.replyTo = replyTo
    }

    const result = await this.provider.send(emailMessage)

    const deliveryMetadata: Record<string, unknown> = {
      provider: this.provider.name,
      requestId: options.requestId,
      raw: result.raw,
    }
    if (approveUrl) {
      deliveryMetadata['approveUrl'] = approveUrl
    }
    if (rejectUrl) {
      deliveryMetadata['rejectUrl'] = rejectUrl
    }

    const deliveryResult: DeliveryResult = {
      success: result.success,
      transport: 'email',
      metadata: deliveryMetadata,
    }

    if (result.messageId) {
      deliveryResult.messageId = result.messageId
    }
    if (result.error) {
      deliveryResult.error = result.error
    }

    return deliveryResult
  }

  /**
   * Parse an email reply for approval response
   */
  parseReply(email: InboundEmail, options?: ParseReplyOptions): ParsedEmailReply {
    return parseApprovalReply(email, options)
  }

  /**
   * Convert parsed reply to ApprovalResult
   *
   * @throws If the sender is not verified, or the reply contains no clear decision,
   * because recording either outcome would be wrong. Check `isApprovalResponse` first.
   */
  toApprovalResult(reply: ParsedEmailReply, approver?: WorkerRef): ApprovalResult {
    if (reply.senderVerified !== true) {
      throw new Error(`The reply decides nothing, because ${UNVERIFIED_SENDER}`)
    }
    if (!reply.isApprovalResponse || typeof reply.approved !== 'boolean') {
      throw new Error('The reply contains no clear decision. Ask the approver again.')
    }
    const result: ApprovalResult = {
      approved: reply.approved,
      via: 'email' as ContactChannel,
    }

    if (approver) {
      result.approvedBy = approver
    } else if (reply.from) {
      result.approvedBy = { id: reply.from }
    }

    if (reply.repliedAt) {
      result.approvedAt = reply.repliedAt
    }

    if (reply.notes) {
      result.notes = reply.notes
    }

    return result
  }

  /**
   * Create transport handler for registration
   *
   * `threadId` is the Message-ID of the email to answer to, such as `<abc@mail.example.com>`. Mail
   * programs can also need its subject, so give `subject` as `Re: ` and that subject. An approval
   * has a subject of its own.
   */
  createHandler(): TransportHandler {
    return async (payload: MessagePayload, _config: TransportConfig): Promise<DeliveryResult> => {
      const to = Array.isArray(payload.to) ? payload.to : [payload.to]

      // ask() and approve() give the ID of their request, which is no email to answer to
      const ofRequest =
        payload.type !== 'notification' && payload.threadId === payload.metadata?.['requestId']
      const inReplyTo = ofRequest ? undefined : payload.threadId

      if (payload.type === 'notification') {
        const notifyOptions: {
          to: string[]
          message: string
          subject?: string
          priority?: 'low' | 'normal' | 'high' | 'urgent'
          metadata?: Record<string, unknown>
          from?: string
          replyTo?: string
          inReplyTo?: string
        } = {
          to,
          message: payload.body,
        }

        if (payload.subject) {
          notifyOptions.subject = payload.subject
        }
        if (payload.priority) {
          notifyOptions.priority = payload.priority
        }
        if (payload.metadata) {
          notifyOptions.metadata = payload.metadata
        }
        if (payload.from) {
          notifyOptions.from = payload.from
        }
        if (payload.replyTo) {
          notifyOptions.replyTo = payload.replyTo
        }
        if (inReplyTo !== undefined) {
          notifyOptions.inReplyTo = inReplyTo
        }

        return this.sendNotification(notifyOptions)
      }

      if (payload.type === 'approval') {
        const requestId = (payload.metadata?.['requestId'] as string) || generateRequestId('apr')

        const approvalOptions: {
          to: string[]
          request: string
          requestId: string
          context?: Record<string, unknown>
          from?: string
          replyTo?: string
          inReplyTo?: string
        } = {
          to,
          request: payload.body,
          requestId,
        }

        if (payload.metadata) {
          approvalOptions.context = payload.metadata
        }
        if (payload.from) {
          approvalOptions.from = payload.from
        }
        if (payload.replyTo) {
          approvalOptions.replyTo = payload.replyTo
        }
        if (inReplyTo !== undefined) {
          approvalOptions.inReplyTo = inReplyTo
        }

        return this.sendApprovalRequest(approvalOptions)
      }

      // Default: send as notification
      const defaultOptions: {
        to: string[]
        message: string
        subject?: string
        metadata?: Record<string, unknown>
        from?: string
        replyTo?: string
        inReplyTo?: string
      } = {
        to,
        message: payload.body,
      }

      if (payload.subject) {
        defaultOptions.subject = payload.subject
      }
      if (payload.metadata) {
        defaultOptions.metadata = payload.metadata
      }
      if (payload.from) {
        defaultOptions.from = payload.from
      }
      if (payload.replyTo) {
        defaultOptions.replyTo = payload.replyTo
      }
      if (inReplyTo !== undefined) {
        defaultOptions.inReplyTo = inReplyTo
      }

      return this.sendNotification(defaultOptions)
    }
  }

  /**
   * Register this transport in a registry. Without one, it is registered for the whole process,
   * so give a registry in a process that serves several customers.
   */
  register(...registry: [registry?: TransportRegistry]): void {
    registerTransport('email', this.createHandler(), ...registry)
  }
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create an email transport with Resend
 */
export function createEmailTransport(
  config: Omit<EmailTransportConfig, 'transport'>
): EmailTransport {
  return new EmailTransport({ ...config, transport: 'email' })
}

/**
 * Create an email transport with a custom provider
 */
export function createEmailTransportWithProvider(
  provider: EmailProvider,
  config?: Partial<Omit<EmailTransportConfig, 'transport' | 'customProvider'>>
): EmailTransport {
  return new EmailTransport({
    transport: 'email',
    customProvider: provider,
    ...config,
  })
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Escape HTML special characters
 */
function escapeHtml(text: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  }
  return text.replace(/[&<>"']/g, (char) => map[char] || char)
}

const joinLines = (...parts: Array<string | undefined>): string => parts.filter(Boolean).join('\n')

/**
 * Truncate text to a maximum length
 */
function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text
  return text.substring(0, maxLength - 3) + '...'
}

// =============================================================================
// Type Guards
// =============================================================================

/**
 * Check if an object is an EmailTransportConfig
 */
export function isEmailTransportConfig(config: unknown): config is EmailTransportConfig {
  return (
    typeof config === 'object' &&
    config !== null &&
    (config as TransportConfig).transport === 'email'
  )
}

/**
 * Check if a parsed reply indicates approval by a verified sender
 */
export function isApproved(reply: ParsedEmailReply): boolean {
  return reply.senderVerified === true && reply.isApprovalResponse && reply.approved === true
}

/**
 * Check if a parsed reply indicates rejection by a verified sender
 */
export function isRejected(reply: ParsedEmailReply): boolean {
  return reply.senderVerified === true && reply.isApprovalResponse && reply.approved === false
}
