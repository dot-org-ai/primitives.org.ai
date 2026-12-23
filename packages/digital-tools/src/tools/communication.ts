/**
 * Communication Tools - Email, messaging, notifications
 *
 * These tools send with the providers of the host. Create them with
 * {@link createCommunicationTools}. The exported ones have no provider, so they
 * describe a tool, and throw when somebody runs them.
 *
 * @packageDocumentation
 */

import { defineTool, ToolNotConfiguredError } from '../define.js'
import { errorMessage } from '../error-message.js'
import type { EmailProvider, MessagingProvider, SmsProvider } from '../providers/types.js'
import type { AnyTool } from '../types.js'

/** Sends a notification to one recipient over a channel for which this package has no provider */
export interface NotificationSender {
  send(message: {
    to: string
    title: string
    message: string
    priority: 'low' | 'normal' | 'high' | 'urgent'
    data?: Record<string, unknown>
  }): Promise<{ success: boolean; error?: SendError }>
}

/** What the host sends with. A tool without its provider throws. */
export interface CommunicationProviders {
  /** Such as from `createResendProvider` or `createSendGridProvider`, initialized */
  email?: Pick<EmailProvider, 'send'>
  /** Such as from `createSlackProvider`, initialized */
  slack?: Pick<MessagingProvider, 'send'>
  /** Such as from `createTwilioSmsProvider`, initialized */
  sms?: Pick<SmsProvider, 'send'>
  /** For notifications with the channel `push` */
  push?: NotificationSender
  /** For notifications with the channel `webhook` */
  webhook?: NotificationSender
}

type SendError = string | { code: string; message: string }

/** The error of a provider as text, for the result of a tool */
function failure(error: SendError | undefined): string {
  if (!error) return 'The provider refused it and gave no reason'
  return typeof error === 'string' ? error : `${error.code}: ${error.message}`
}

/** Get a provider of the host, or throw what an agent can understand */
function needed<K extends keyof CommunicationProviders>(
  toolId: string,
  providers: CommunicationProviders,
  key: K
): NonNullable<CommunicationProviders[K]> {
  const provider = providers[key]
  if (provider) return provider
  throw new ToolNotConfiguredError(
    toolId,
    `nothing was sent, because the host configured no ${key} provider (createCommunicationTools)`
  )
}

/** Throws unless there is an input, so that a tool without one says what it needs */
function checkInput(input: unknown, toolId: string, fields: string): void {
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) return
  throw new Error(`${toolId}: the input must be an object with ${fields}. Nothing was sent.`)
}

/** The recipients as a list. A single text is one recipient, not one for each character. */
function recipientsOf(value: unknown, toolId: string, field: string): string[] {
  const list: unknown[] = Array.isArray(value) ? value : [value]
  if (list.every((item): item is string => typeof item === 'string' && item.trim() !== '')) {
    return list
  }
  throw new Error(`${toolId}: "${field}" must be a list of texts. Nothing was sent.`)
}

/** Only the described fields of the attachments. An unknown one could name a file to read. */
function filesOf(value: unknown, toolId: string): NonNullable<EmailInput['attachments']> {
  const isFile = (item: unknown) => {
    const { filename, content, contentType } = (item ?? {}) as Record<string, unknown>
    return (
      typeof filename === 'string' &&
      filename.trim() !== '' &&
      typeof content === 'string' &&
      (contentType === undefined || typeof contentType === 'string')
    )
  }
  if (!Array.isArray(value) || !value.every(isFile)) {
    throw new Error(
      `${toolId}: "attachments" must be a list of files with filename and content. Nothing was sent.`
    )
  }
  return (value as NonNullable<EmailInput['attachments']>).map(
    ({ filename, content, contentType }) => ({
      filename,
      content,
      ...(contentType !== undefined && { contentType }),
    })
  )
}

/**
 * Email input type
 */
interface EmailInput {
  to: string[]
  cc?: string[]
  bcc?: string[]
  subject: string
  body: string
  html?: string
  attachments?: Array<{
    filename: string
    content: string
    contentType?: string
  }>
}

const emailHandler = (providers: CommunicationProviders) => async (input: EmailInput) => {
  const id = 'communication.email.send'
  checkInput(input, id, 'to, subject, body')
  const { to, cc, bcc, subject, body, html, attachments } = input
  const provider = needed(id, providers, 'email')
  // Only what the tool describes, so that an agent cannot choose the sender
  const result = await provider.send({
    to: recipientsOf(to, id, 'to'),
    ...(cc && { cc: recipientsOf(cc, id, 'cc') }),
    ...(bcc && { bcc: recipientsOf(bcc, id, 'bcc') }),
    subject,
    text: body,
    ...(html !== undefined && { html }),
    ...(attachments && { attachments: filesOf(attachments, id) }),
  })
  if (!result.success) return { success: false, error: failure(result.error) }
  return {
    success: true,
    ...(result.messageId !== undefined && { messageId: result.messageId }),
  }
}

/**
 * Send an email
 */
export const sendEmail = defineTool<
  EmailInput,
  { success: boolean; messageId?: string; error?: string }
>({
  id: 'communication.email.send',
  name: 'Send Email',
  description: 'Send an email to one or more recipients',
  category: 'communication',
  subcategory: 'email',
  input: {
    type: 'object',
    properties: {
      to: { type: 'array', items: { type: 'string' }, description: 'Recipient email addresses' },
      cc: { type: 'array', items: { type: 'string' }, description: 'CC recipients' },
      bcc: { type: 'array', items: { type: 'string' }, description: 'BCC recipients' },
      subject: { type: 'string', description: 'Email subject' },
      body: { type: 'string', description: 'Plain text body' },
      html: { type: 'string', description: 'HTML body (optional)' },
      attachments: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            filename: { type: 'string' },
            content: { type: 'string' },
            contentType: { type: 'string' },
          },
        },
        description: 'File attachments. The content is base64.',
      },
    },
    required: ['to', 'subject', 'body'],
  },
  handler: emailHandler({}),
  options: {
    audience: 'both',
    tags: ['email', 'send', 'notify'],
    requiresConfirmation: true,
    permissions: [{ type: 'execute', resource: 'email' }],
  },
})

/**
 * Slack message input
 */
interface SlackMessageInput {
  channel: string
  text: string
  blocks?: unknown[]
  threadTs?: string
  unfurlLinks?: boolean
}

/** `unfurlLinks` has no effect: `MessagingProvider` has no option for it. */
const slackHandler = (providers: CommunicationProviders) => async (input: SlackMessageInput) => {
  checkInput(input, 'communication.slack.send', 'channel, text')
  const { channel, text, blocks, threadTs } = input
  const provider = needed('communication.slack.send', providers, 'slack')
  const result = await provider.send({
    channel,
    text,
    ...(blocks !== undefined && { blocks }),
    ...(threadTs !== undefined && { threadId: threadTs }),
  })
  if (!result.success) return { success: false, error: failure(result.error) }
  const ts = result.timestamp ?? result.messageId
  return { success: true, channel: result.channel ?? channel, ...(ts !== undefined && { ts }) }
}

/**
 * Send a Slack message
 */
export const sendSlackMessage = defineTool<
  SlackMessageInput,
  { success: boolean; ts?: string; channel?: string; error?: string }
>({
  id: 'communication.slack.send',
  name: 'Send Slack Message',
  description: 'Send a message to a Slack channel or thread',
  category: 'communication',
  subcategory: 'slack',
  input: {
    type: 'object',
    properties: {
      channel: { type: 'string', description: 'Channel ID or name (e.g., #general)' },
      text: { type: 'string', description: 'Message text' },
      blocks: { type: 'array', description: 'Slack Block Kit blocks' },
      threadTs: { type: 'string', description: 'Thread timestamp for replies' },
      unfurlLinks: { type: 'boolean', description: 'Unfurl URLs in the message' },
    },
    required: ['channel', 'text'],
  },
  handler: slackHandler({}),
  options: {
    audience: 'both',
    tags: ['slack', 'message', 'chat'],
    permissions: [{ type: 'execute', resource: 'slack' }],
  },
})

/**
 * Notification input
 */
interface NotificationInput {
  channel: 'email' | 'slack' | 'sms' | 'push' | 'webhook'
  recipients: string[]
  title: string
  message: string
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  data?: Record<string, unknown>
}

interface NotificationResult {
  /** Whether every recipient was reached */
  success: boolean
  /** Identifies this call, not a message of a provider */
  notificationId: string
  /** The recipients whose message the provider accepted */
  delivered: string[]
  failed?: Array<{ recipient: string; error: string }>
}

/** Sends to each recipient alone, so that they do not see each other */
const notificationHandler =
  (providers: CommunicationProviders) =>
  async (input: NotificationInput): Promise<NotificationResult> => {
    const id = 'communication.notify'
    checkInput(input, id, 'channel, recipients, title, message')
    const { channel, title, message, priority = 'normal', data } = input
    const send = async (to: string): Promise<{ success: boolean; error?: SendError }> => {
      switch (channel) {
        case 'email':
          return needed(id, providers, channel).send({ to: [to], subject: title, text: message })
        case 'slack':
          return needed(id, providers, channel).send({
            channel: to,
            text: `*${title}*\n${message}`,
          })
        case 'sms':
          return needed(id, providers, channel).send({ to, body: `${title}: ${message}` })
        default:
          return needed(id, providers, channel).send({
            to,
            title,
            message,
            priority,
            ...(data !== undefined && { data }),
          })
      }
    }
    needed(id, providers, channel)
    const recipients = recipientsOf(input.recipients, id, 'recipients')

    const delivered: string[] = []
    const failed: Array<{ recipient: string; error: string }> = []
    for (const recipient of recipients) {
      try {
        const result = await send(recipient)
        if (result.success) delivered.push(recipient)
        else failed.push({ recipient, error: failure(result.error) })
      } catch (error) {
        failed.push({ recipient, error: errorMessage(error) })
      }
    }
    return {
      success: delivered.length > 0 && failed.length === 0,
      notificationId: `notif_${crypto.randomUUID()}`,
      delivered,
      ...(failed.length > 0 && { failed }),
    }
  }

/**
 * Send a notification. `priority` and `data` reach only `push` and `webhook`.
 */
export const sendNotification = defineTool<NotificationInput, NotificationResult>({
  id: 'communication.notify',
  name: 'Send Notification',
  description: 'Send a notification through various channels',
  category: 'communication',
  subcategory: 'notification',
  input: {
    type: 'object',
    properties: {
      channel: {
        type: 'string',
        enum: ['email', 'slack', 'sms', 'push', 'webhook'],
        description: 'Notification channel',
      },
      recipients: { type: 'array', items: { type: 'string' }, description: 'Recipients' },
      title: { type: 'string', description: 'Notification title' },
      message: { type: 'string', description: 'Notification message' },
      priority: {
        type: 'string',
        enum: ['low', 'normal', 'high', 'urgent'],
        description: 'Priority level',
      },
      data: { type: 'object', description: 'Additional data' },
    },
    required: ['channel', 'recipients', 'title', 'message'],
  },
  handler: notificationHandler({}),
  options: {
    audience: 'both',
    tags: ['notify', 'alert', 'message'],
  },
})

/**
 * SMS input
 */
interface SmsInput {
  to: string
  message: string
  from?: string
}

const smsHandler = (providers: CommunicationProviders) => async (input: SmsInput) => {
  checkInput(input, 'communication.sms.send', 'to, message')
  const { to, message, from } = input
  const provider = needed('communication.sms.send', providers, 'sms')
  const result = await provider.send({ to, body: message, ...(from !== undefined && { from }) })
  if (!result.success) return { success: false, error: failure(result.error) }
  return {
    success: true,
    ...(result.messageId !== undefined && { messageId: result.messageId }),
  }
}

/**
 * Send an SMS
 */
export const sendSms = defineTool<
  SmsInput,
  { success: boolean; messageId?: string; error?: string }
>({
  id: 'communication.sms.send',
  name: 'Send SMS',
  description: 'Send an SMS text message',
  category: 'communication',
  subcategory: 'sms',
  input: {
    type: 'object',
    properties: {
      to: { type: 'string', description: 'Phone number (E.164 format)' },
      message: { type: 'string', description: 'SMS message (max 160 chars recommended)' },
      from: { type: 'string', description: 'Sender phone number or ID' },
    },
    required: ['to', 'message'],
  },
  handler: smsHandler({}),
  options: {
    audience: 'both',
    tags: ['sms', 'text', 'mobile'],
    requiresConfirmation: true,
    permissions: [{ type: 'execute', resource: 'sms' }],
  },
})

/**
 * The communication tools of one host. Each sends with the provider given here, and throws
 * a `ToolNotConfiguredError` if there is none.
 *
 * @example
 * ```ts
 * registerAllProviders()
 * const email = await createProvider<EmailProvider>('email.resend', { apiKey, defaultFrom })
 * const support = $.extend(tools(createCommunicationTools({ email })))
 * ```
 */
export function createCommunicationTools(providers: CommunicationProviders = {}): AnyTool[] {
  return [
    { ...sendEmail, handler: emailHandler(providers) },
    { ...sendSlackMessage, handler: slackHandler(providers) },
    { ...sendNotification, handler: notificationHandler(providers) },
    { ...sendSms, handler: smsHandler(providers) },
  ]
}

/**
 * All communication tools, without a provider. See {@link createCommunicationTools}.
 */
export const communicationTools: AnyTool[] = [
  sendEmail,
  sendSlackMessage,
  sendNotification,
  sendSms,
]
