/**
 * Resend Email Provider
 *
 * Concrete implementation of EmailProvider using Resend API.
 *
 * @packageDocumentation
 */

import type {
  EmailProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  SendEmailOptions,
  SendEmailResult,
  EmailData,
  DomainVerification,
  DomainInfo,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'

const RESEND_API_URL = 'https://api.resend.com'
/** Required by Resend, and not sent by `fetch` in Cloudflare Workers */
const USER_AGENT = 'digital-tools'

// =============================================================================
// Resend API Response Types
// =============================================================================

/** A tag of Resend has a name and a value. Ours are only names, so the value says that it is set. */
function toTags(names: string[]): { name: string; value: string }[] {
  const wrong = names.find((name) => !/^[A-Za-z0-9_-]{1,256}$/.test(name))
  if (wrong !== undefined) {
    throw new Error(
      `Resend refuses the tag "${wrong}", so nothing was sent. A tag can have ASCII letters, digits, _ and -, and up to 256 of them.`
    )
  }
  return names.map((name) => ({ name, value: 'true' }))
}

/** Resend success response for sending email */
interface ResendSendResponse {
  id: string
}

/** Resend error response */
interface ResendErrorResponse {
  name?: string
  message?: string
}

/** Resend batch send response item */
interface ResendBatchItem {
  id: string
}

/** Resend batch send response */
interface ResendBatchResponse {
  data: ResendBatchItem[]
}

/** Resend email data from API */
interface ResendEmailData {
  id: string
  from: string
  to: string | string[]
  cc?: string[]
  bcc?: string[]
  subject: string
  text?: string
  html?: string
  last_event: string
  created_at?: string
}

/** Resend DNS record from API */
interface ResendDNSRecord {
  type: string
  name: string
  value: string
  status: string
}

/** Resend domain response from API */
interface ResendDomainResponse {
  name: string
  status: string
  records?: ResendDNSRecord[]
}

/** Resend domain list item from API */
interface ResendDomainListItem {
  name: string
  status: string
  created_at: string
}

/** Resend domains list response */
interface ResendDomainsListResponse {
  data?: ResendDomainListItem[]
}

/**
 * Resend provider info
 */
export const resendInfo: ProviderInfo = {
  id: 'email.resend',
  name: 'Resend',
  description: 'Modern email API for developers',
  category: 'email',
  website: 'https://resend.com',
  docsUrl: 'https://resend.com/docs',
  requiredConfig: ['apiKey'],
  optionalConfig: ['defaultFrom'],
}

/**
 * Create Resend email provider
 */
export function createResendProvider(config: ProviderConfig): EmailProvider {
  let apiKey: string
  let defaultFrom: string | undefined

  return {
    info: resendInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      apiKey = cfg.apiKey as string
      defaultFrom = cfg['defaultFrom'] as string | undefined

      if (!apiKey) {
        throw new Error('Resend API key is required')
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        const response = await fetch(`${RESEND_API_URL}/domains`, {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'User-Agent': USER_AGENT,
          },
        })

        return {
          healthy: response.ok,
          latencyMs: Date.now() - start,
          message: response.ok ? 'Connected' : `HTTP ${response.status}`,
          checkedAt: new Date(),
        }
      } catch (error) {
        return {
          healthy: false,
          latencyMs: Date.now() - start,
          message: error instanceof Error ? error.message : 'Unknown error',
          checkedAt: new Date(),
        }
      }
    },

    async dispose(): Promise<void> {
      // No cleanup needed
    },

    async send(options: SendEmailOptions): Promise<SendEmailResult> {
      refuseOptions('resend.send', options, ['metadata', 'trackOpens', 'trackClicks'])
      const from = options.from || defaultFrom
      if (!from) {
        return {
          success: false,
          error: { code: 'MISSING_FROM', message: 'From address is required' },
        }
      }

      const body: Record<string, unknown> = {
        from,
        to: options.to,
        subject: options.subject,
        ...(options.cc && { cc: options.cc }),
        ...(options.bcc && { bcc: options.bcc }),
        ...(options.replyTo && { reply_to: options.replyTo }),
        ...(options.text && { text: options.text }),
        ...(options.html && { html: options.html }),
        ...(options.headers && { headers: options.headers }),
        ...(options.sendAt && { scheduled_at: options.sendAt.toISOString() }),
        ...(options.tags && { tags: toTags(options.tags) }),
      }

      if (options.attachments?.length) {
        body['attachments'] = options.attachments.map((att) => ({
          filename: att.filename,
          content: typeof att.content === 'string' ? att.content : att.content.toString('base64'),
          content_type: att.contentType,
        }))
      }

      try {
        const response = await fetch(`${RESEND_API_URL}/emails`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            'User-Agent': USER_AGENT,
          },
          body: JSON.stringify(body),
        })

        const data = await response.json()

        if (response.ok) {
          const sendResponse = data as ResendSendResponse
          return {
            success: true,
            messageId: sendResponse.id,
          }
        }

        const errorResponse = data as ResendErrorResponse
        return {
          success: false,
          error: {
            code: errorResponse.name || `HTTP_${response.status}`,
            message: errorResponse.message || response.statusText,
          },
        }
      } catch (error) {
        return {
          success: false,
          error: {
            code: 'NETWORK_ERROR',
            message: error instanceof Error ? error.message : 'Unknown error',
          },
        }
      }
    },

    async sendBatch(emails: SendEmailOptions[]): Promise<SendEmailResult[]> {
      // Resend has a batch endpoint
      const from = defaultFrom
      for (const options of emails) {
        refuseOptions('resend.sendBatch', options, [
          'attachments',
          'metadata',
          'trackOpens',
          'trackClicks',
        ])
      }
      const batch = emails.map((options) => ({
        from: options.from || from,
        to: options.to,
        subject: options.subject,
        ...(options.cc && { cc: options.cc }),
        ...(options.bcc && { bcc: options.bcc }),
        ...(options.replyTo && { reply_to: options.replyTo }),
        ...(options.text && { text: options.text }),
        ...(options.html && { html: options.html }),
        ...(options.headers && { headers: options.headers }),
        ...(options.sendAt && { scheduled_at: options.sendAt.toISOString() }),
        ...(options.tags && { tags: toTags(options.tags) }),
      }))

      try {
        const response = await fetch(`${RESEND_API_URL}/emails/batch`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            'User-Agent': USER_AGENT,
          },
          body: JSON.stringify(batch),
        })

        const data = await response.json()

        if (response.ok) {
          const batchResponse = data as ResendBatchResponse
          return batchResponse.data.map((item) => ({
            success: true,
            messageId: item.id,
          }))
        }

        // If batch fails, return error for all
        const errorResponse = data as ResendErrorResponse
        return emails.map(() => ({
          success: false,
          error: {
            code: errorResponse.name || `HTTP_${response.status}`,
            message: errorResponse.message || response.statusText,
          },
        }))
      } catch (error) {
        return emails.map(() => ({
          success: false,
          error: {
            code: 'NETWORK_ERROR',
            message: error instanceof Error ? error.message : 'Unknown error',
          },
        }))
      }
    },

    async get(messageId: string): Promise<EmailData | null> {
      const response = await fetch(`${RESEND_API_URL}/emails/${messageId}`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'User-Agent': USER_AGENT,
        },
      })

      if (!response.ok) {
        if (response.status === 404) return null
        throw new Error(`HTTP ${response.status}`)
      }

      const data = (await response.json()) as ResendEmailData
      return {
        id: data.id,
        from: data.from,
        to: Array.isArray(data.to) ? data.to : [data.to],
        ...(data.cc != null && { cc: data.cc }),
        ...(data.bcc != null && { bcc: data.bcc }),
        subject: data.subject,
        ...(data.text != null && { text: data.text }),
        ...(data.html != null && { html: data.html }),
        status: mapResendStatus(data.last_event),
        ...(data.created_at && { sentAt: new Date(data.created_at) }),
      }
    },

    async verifyDomain(domain: string): Promise<DomainVerification> {
      const response = await fetch(`${RESEND_API_URL}/domains`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({ name: domain }),
      })
      if (!response.ok) throw await failure(response)

      const data = (await response.json()) as ResendDomainResponse

      return {
        domain: data.name,
        verified: data.status === 'verified',
        dnsRecords:
          data.records?.map((r) => ({
            type: r.type as 'TXT' | 'CNAME' | 'MX',
            name: r.name,
            value: r.value,
            verified: r.status === 'verified',
          })) || [],
      }
    },

    async listDomains(): Promise<DomainInfo[]> {
      const response = await fetch(`${RESEND_API_URL}/domains`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'User-Agent': USER_AGENT,
        },
      })

      if (!response.ok) throw await failure(response)
      const data = (await response.json()) as ResendDomainsListResponse
      return (
        data.data?.map((d) => ({
          domain: d.name,
          verified: d.status === 'verified',
          createdAt: new Date(d.created_at),
        })) || []
      )
    },
  }
}

/** The error of an answer, with the message of Resend */
async function failure(response: Response): Promise<Error> {
  const { message } = (await response.json().catch(() => ({}))) as { message?: string }
  return new Error(`Resend: ${message || `HTTP ${response.status}`}`)
}

function mapResendStatus(event: string): EmailData['status'] {
  switch (event) {
    case 'delivered':
      return 'delivered'
    case 'bounced':
      return 'bounced'
    case 'complained':
      return 'failed'
    default:
      return 'sent'
  }
}

/**
 * Resend provider definition
 */
export const resendProvider = defineProvider(resendInfo, async (config) =>
  createResendProvider(config)
)
