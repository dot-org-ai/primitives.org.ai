/**
 * Communication Transports Bridge
 *
 * Connects digital-workers contact channels to digital-tools
 * communication providers (Message, Call).
 *
 * @packageDocumentation
 */

import type {
  Worker,
  Team,
  WorkerRef,
  Contacts,
  ContactChannel,
  NotifyActionData,
  AskActionData,
  ApproveActionData,
} from './types.js'

// =============================================================================
// Transport Types
// =============================================================================

/**
 * Communication transport - maps contact channels to delivery mechanisms
 */
export type Transport =
  | 'email' // Email transport (SendGrid, Resend, etc.)
  | 'sms' // SMS transport (Twilio, etc.)
  | 'voice' // Voice call transport (Vapi, Twilio, etc.)
  | 'slack' // Slack API
  | 'teams' // Microsoft Teams API
  | 'discord' // Discord API
  | 'whatsapp' // WhatsApp Business API
  | 'telegram' // Telegram Bot API
  | 'web' // Web push/in-app
  | 'webhook' // Generic webhook

/**
 * Transport configuration
 */
export interface TransportConfig {
  transport: Transport
  provider?: string // Specific provider (e.g., 'sendgrid', 'resend')
  apiKey?: string
  apiUrl?: string
  options?: Record<string, unknown>
}

/**
 * Message payload for transport
 */
export interface MessagePayload {
  // Addressing
  to: string | string[]
  from?: string
  replyTo?: string

  // Content
  subject?: string
  body: string
  html?: string

  // Metadata
  type: 'notification' | 'question' | 'approval'
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  /**
   * The message to answer to, in the form of the transport: the `ts` of a message in Slack, or the
   * Message-ID of an email. The transports of this package do not send if it has another form. A
   * handler of your own, such as for Teams or Discord, must read it itself. `ask()` and `approve()`
   * give the ID of their request here, which is also `metadata.requestId`.
   */
  threadId?: string
  metadata?: Record<string, unknown>

  // Interactive (for questions/approvals)
  actions?: MessageAction[]
  schema?: unknown // SimpleSchema from ai-functions
  timeout?: number
}

/**
 * Interactive message action
 */
export interface MessageAction {
  id: string
  label: string
  style?: 'primary' | 'secondary' | 'danger'
  value?: unknown
}

/**
 * Transport delivery result
 */
export interface DeliveryResult {
  success: boolean
  transport: Transport
  messageId?: string
  error?: string
  metadata?: Record<string, unknown>
}

// =============================================================================
// Channel to Transport Mapping
// =============================================================================

/**
 * Map contact channel to transport
 */
export function channelToTransport(channel: ContactChannel): Transport {
  const mapping: Record<ContactChannel, Transport> = {
    email: 'email',
    slack: 'slack',
    teams: 'teams',
    discord: 'discord',
    phone: 'voice',
    sms: 'sms',
    whatsapp: 'whatsapp',
    telegram: 'telegram',
    web: 'web',
    api: 'webhook',
    webhook: 'webhook',
  }
  return mapping[channel] || 'webhook'
}

/**
 * Get available transports for a worker
 */
export function getWorkerTransports(worker: Worker): Transport[] {
  const transports: Transport[] = []
  const contacts = worker.contacts

  if (contacts.email) transports.push('email')
  if (contacts.slack) transports.push('slack')
  if (contacts.teams) transports.push('teams')
  if (contacts.discord) transports.push('discord')
  if (contacts.phone) transports.push('voice')
  if (contacts.sms) transports.push('sms')
  if (contacts.whatsapp) transports.push('whatsapp')
  if (contacts.telegram) transports.push('telegram')
  if (contacts.web) transports.push('web')
  if (contacts.webhook) transports.push('webhook')

  return transports
}

/**
 * Get team transports (union of all member transports + team contacts)
 */
export function getTeamTransports(team: Team): Transport[] {
  const transports = new Set<Transport>()

  // Add team-level contacts
  const contacts = team.contacts
  if (contacts?.['email']) transports.add('email')
  if (contacts?.['slack']) transports.add('slack')
  if (contacts?.['teams']) transports.add('teams')
  if (contacts?.['discord']) transports.add('discord')
  if (contacts?.['phone']) transports.add('voice')
  if (contacts?.['sms']) transports.add('sms')
  if (contacts?.['whatsapp']) transports.add('whatsapp')
  if (contacts?.['telegram']) transports.add('telegram')
  if (contacts?.['web']) transports.add('web')
  if (contacts?.['webhook']) transports.add('webhook')

  return Array.from(transports)
}

// =============================================================================
// Address Resolution
// =============================================================================

/**
 * Identifier for a communication address
 */
export interface Address {
  transport: Transport
  value: string
  name?: string
  metadata?: Record<string, unknown>
}

/**
 * Resolve contact to address
 */
export function resolveAddress(contacts: Contacts, channel: ContactChannel): Address | null {
  const contact = contacts[channel]
  if (!contact) return null

  const transport = channelToTransport(channel)

  if (typeof contact === 'string') {
    return { transport, value: contact }
  }

  // Handle structured contact types
  switch (channel) {
    case 'email': {
      const emailContact = contact as { address: string; name?: string }
      return {
        transport,
        value: emailContact.address,
        ...(emailContact.name !== undefined && { name: emailContact.name }),
      }
    }
    case 'phone':
    case 'sms':
    case 'whatsapp': {
      const phoneContact = contact as { number: string }
      return { transport, value: phoneContact.number }
    }
    case 'slack': {
      const slackContact = contact as { user?: string; channel?: string; workspace?: string }
      return {
        transport,
        value: slackContact.user || slackContact.channel || '',
        metadata: { workspace: slackContact.workspace },
      }
    }
    case 'teams': {
      const teamsContact = contact as { user?: string; channel?: string; team?: string }
      return {
        transport,
        value: teamsContact.user || teamsContact.channel || '',
        metadata: { team: teamsContact.team },
      }
    }
    case 'discord': {
      const discordContact = contact as { user?: string; channel?: string; server?: string }
      return {
        transport,
        value: discordContact.user || discordContact.channel || '',
        metadata: { server: discordContact.server },
      }
    }
    case 'telegram': {
      const telegramContact = contact as { user?: string; chat?: string }
      return { transport, value: telegramContact.user || telegramContact.chat || '' }
    }
    case 'web': {
      const webContact = contact as { userId?: string; url?: string }
      return { transport, value: webContact.userId || '', metadata: { url: webContact.url } }
    }
    case 'webhook': {
      const webhookContact = contact as { url: string; secret?: string }
      return { transport, value: webhookContact.url, metadata: { secret: webhookContact.secret } }
    }
    case 'api': {
      const apiContact = contact as { endpoint: string; auth?: string }
      return { transport, value: apiContact.endpoint, metadata: { auth: apiContact.auth } }
    }
    default:
      return null
  }
}

/**
 * Resolve all addresses for a worker
 */
export function resolveWorkerAddresses(worker: Worker): Address[] {
  const addresses: Address[] = []
  const channels: ContactChannel[] = [
    'email',
    'slack',
    'teams',
    'discord',
    'phone',
    'sms',
    'whatsapp',
    'telegram',
    'web',
    'api',
    'webhook',
  ]

  for (const channel of channels) {
    const address = resolveAddress(worker.contacts, channel)
    if (address) addresses.push(address)
  }

  return addresses
}

/**
 * Get primary address for a worker based on preferences
 */
export function getPrimaryAddress(worker: Worker): Address | null {
  const preferences = worker.preferences
  if (preferences?.primary) {
    return resolveAddress(worker.contacts, preferences.primary)
  }

  // Default priority: slack > email > teams > sms > phone
  const defaultPriority: ContactChannel[] = ['slack', 'email', 'teams', 'sms', 'phone']
  for (const channel of defaultPriority) {
    const address = resolveAddress(worker.contacts, channel)
    if (address) return address
  }

  // Fall back to any available
  const addresses = resolveWorkerAddresses(worker)
  return addresses[0] || null
}

// =============================================================================
// Transport Registry
// =============================================================================

/**
 * Transport handler function type
 */
export type TransportHandler = (
  payload: MessagePayload,
  config: TransportConfig
) => Promise<DeliveryResult>

/** The handler of each transport that can deliver */
export type Transports = ReadonlyMap<Transport, TransportHandler>

/** Transports to which others can be added */
export type TransportRegistry = Map<Transport, TransportHandler>

/** Accepted by every function that sends, such as `notify`, `ask` and `approve` */
export interface DeliveryOptions {
  /**
   * The transports to send through, and no others. Without this option the shared
   * registry of the process is used, where the last registration of a transport wins.
   * **A process that serves several customers must always give the transports of the
   * customer it acts for**, or a message can go out through the account of another.
   */
  transports?: Transports
}

/**
 * The registry shared by the whole process, for hosts that serve a single tenant.
 */
const sharedRegistry: TransportRegistry = new Map()

/**
 * The transports that a call may use. An `undefined` set is refused: it is usually a failed
 * lookup, and the shared registry could then send through the account of another customer.
 */
export function transportsOf(options: DeliveryOptions): Transports {
  if (!('transports' in options)) return sharedRegistry
  if (!options.transports) throw new Error('The transports option is set but has no value')
  return options.transports
}

/**
 * The registry that a caller passed as the last argument, or the shared one if there was no
 * such argument. An `undefined` registry is refused for the reason given at `transportsOf`.
 */
function registryOf<T extends Transports>(given: [registry?: T]): T | TransportRegistry {
  if (given.length === 0) return sharedRegistry
  if (!given[0]) throw new Error('The registry argument is given but has no value')
  return given[0]
}

/**
 * Register a transport handler in a registry. Without one, it is registered for the whole
 * process and replaces the handler that anyone else registered, so give a registry in a
 * process that serves several customers.
 */
export function registerTransport(
  transport: Transport,
  handler: TransportHandler,
  ...registry: [registry?: TransportRegistry]
): void {
  registryOf(registry).set(transport, handler)
}

/**
 * Get transport handler
 */
export function getTransportHandler(
  transport: Transport,
  ...registry: [registry?: Transports]
): TransportHandler | undefined {
  return registryOf(registry).get(transport)
}

/**
 * Check if transport is registered
 */
export function hasTransport(transport: Transport, ...registry: [registry?: Transports]): boolean {
  return registryOf(registry).has(transport)
}

/**
 * List registered transports
 */
export function listTransports(...registry: [registry?: Transports]): Transport[] {
  return Array.from(registryOf(registry).keys())
}

// =============================================================================
// Default Transport Handlers (Stubs - implemented by providers)
// =============================================================================

const NOT_SHOWN = '(not shown)'

/** The parsed address of a webhook, also if it was written without `https://` */
function parseWebAddress(value: string): URL | undefined {
  for (const address of [value, `https://${value.replace(/^\/+/, '')}`]) {
    try {
      const url = new URL(address)
      if (url.protocol === 'https:' || url.protocol === 'http:') return url
    } catch {
      // Not a complete address
    }
  }
  return undefined
}

/**
 * An address for logs and errors. Who knows the address of a webhook can often post to it, so of a
 * web address only the host is shown, and nothing of one that is not complete. The names of people
 * and channels have no slash.
 */
export function printableAddress(transport: Transport, value: string): string {
  if (/^https?:/i.test(value.trim())) return parseWebAddress(value)?.origin ?? NOT_SHOWN
  return transport === 'webhook' || /[/\\%]/.test(value) ? NOT_SHOWN : value
}

/** A shorter value or part of a path, such as `production`, is hardly a secret, and an error can need it */
const MIN_SECRET = 16

function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '))
  } catch {
    return text
  }
}

/** The path and query of an address and their parts, as they were written, encoded and decoded */
function secretsOf(value: string, url: URL): string[] {
  const [, path = '', query = ''] =
    /^(?:https?:)?\/*[^/?#]*([^?#]*)\??([^#]*)/i.exec(value.trim()) ?? []
  const queries = [query, url.search.slice(1)].filter(Boolean)
  const pairs = queries.flatMap((text) => text.split('&'))
  const values = pairs.map((pair) => pair.slice(pair.indexOf('=') + 1))
  const segments = [path, url.pathname].flatMap((text) => text.split('/'))
  const withDecoded = (texts: string[]) => [...texts, ...texts.map(decoded)]
  return [
    ...[path, url.pathname].filter((text) => text.length > 1),
    ...[url.pathname + url.search, ...queries.map((text) => `?${text}`)].filter(
      (text) => text !== '/'
    ),
    ...withDecoded([...queries, ...pairs]).filter((text) => text.includes('=')),
    // The host is shown anyway
    ...withDecoded([...values, ...segments]).filter(
      (text) => text.length >= MIN_SECRET && !url.host.includes(text)
    ),
  ]
}

/**
 * Finds a text in an error, with `%2f` like `%2F`. A short one such as `e=1` only at the start of a
 * word, because it is also in `code=1`.
 */
function patternOf(text: string): RegExp {
  const isShortPair = text.length < MIN_SECRET && /^[\p{L}\p{N}].*=/u.test(text)
  const start = isShortPair ? '(?<![\\p{L}\\p{N}])' : ''
  const pattern = text
    .replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
    .replace(/%[\da-f]{2}/gi, (code) =>
      code.replace(/[a-f]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`)
    )
  return new RegExp(start + pattern, 'gu')
}

/** The error of a transport without the addresses that can be a secret, such as in errors of fetch() */
function withoutAddresses(
  result: DeliveryResult,
  transport: Transport,
  { to }: MessagePayload
): DeliveryResult {
  let { error } = result
  if (!error) return result
  /** Each text to replace, with what is shown for it */
  const shown = new Map<string, string>()
  for (const value of [to].flat()) {
    const printable = value && printableAddress(transport, value)
    if (!printable || printable === value) continue
    const url = parseWebAddress(value)
    for (const text of url ? secretsOf(value, url) : []) shown.set(text, NOT_SHOWN)
    for (const text of [value, url?.href]) if (text) shown.set(text, printable)
  }
  // The longest of all addresses first, so that no part of one stays
  for (const [text, printable] of [...shown].sort(([a], [b]) => b.length - a.length)) {
    error = error.replace(patternOf(text), () => printable)
  }
  return { ...result, error }
}

/**
 * Send via transport, from the given registry or else the one shared by the process
 */
export async function sendViaTransport(
  transport: Transport,
  payload: MessagePayload,
  config?: TransportConfig,
  ...registry: [registry?: Transports]
): Promise<DeliveryResult> {
  const handler = registryOf(registry).get(transport)
  if (!handler) {
    return {
      success: false,
      transport,
      error: `Transport '${transport}' not registered`,
    }
  }

  try {
    const result = await handler(payload, config || { transport })
    return withoutAddresses(result, transport, payload)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return withoutAddresses({ success: false, transport, error: message }, transport, payload)
  }
}

/**
 * Send to multiple transports (fan-out)
 */
export async function sendToMultipleTransports(
  transports: Transport[],
  payload: MessagePayload,
  configs?: Record<Transport, TransportConfig>,
  ...registry: [registry?: Transports]
): Promise<DeliveryResult[]> {
  const used = registryOf(registry)
  const results = await Promise.all(
    transports.map((transport) => sendViaTransport(transport, payload, configs?.[transport], used))
  )
  return results
}

// =============================================================================
// Worker Action to Transport
// =============================================================================

/**
 * Build message payload from notify action
 */
export function buildNotifyPayload(action: NotifyActionData): MessagePayload {
  return {
    to: resolveActionTarget(action.object),
    body: action.message,
    type: 'notification',
    priority: action.priority || 'normal',
    ...(action.metadata !== undefined && { metadata: action.metadata }),
  }
}

/**
 * Build message payload from ask action
 */
export function buildAskPayload(action: AskActionData): MessagePayload {
  return {
    to: resolveActionTarget(action.object),
    body: action.question,
    type: 'question',
    ...(action.schema !== undefined && { schema: action.schema }),
    ...(action.timeout !== undefined && { timeout: action.timeout }),
    ...(action.metadata !== undefined && { metadata: action.metadata }),
  }
}

/**
 * Build message payload from approve action
 */
export function buildApprovePayload(action: ApproveActionData): MessagePayload {
  return {
    to: resolveActionTarget(action.object),
    body: action.request,
    type: 'approval',
    ...(action.timeout !== undefined && { timeout: action.timeout }),
    actions: [
      { id: 'approve', label: 'Approve', style: 'primary', value: true },
      { id: 'reject', label: 'Reject', style: 'danger', value: false },
    ],
    metadata: {
      ...action.metadata,
      context: action.context,
    },
  }
}

/**
 * Resolve action target to address string
 */
function resolveActionTarget(target: Worker | Team | WorkerRef | string): string {
  if (typeof target === 'string') return target
  if ('contacts' in target) {
    const address = getPrimaryAddress(target as Worker)
    return address?.value || target.id
  }
  return target.id
}

// =============================================================================
// Integration with digital-tools Message/Call types
// =============================================================================

/**
 * Message type mapping (from digital-tools)
 */
export const MessageTypeMapping = {
  email: 'email',
  sms: 'text',
  slack: 'chat',
  teams: 'chat',
  discord: 'chat',
  whatsapp: 'text',
  telegram: 'text',
  voice: 'voicemail', // For voicemail messages
} as const

/**
 * Call type mapping (from digital-tools)
 */
export const CallTypeMapping = {
  phone: 'phone',
  voice: 'phone',
  web: 'web',
  video: 'video',
} as const

/**
 * Convert worker notification to digital-tools Message format
 */
export function toDigitalToolsMessage(
  payload: MessagePayload,
  transport: Transport
): Record<string, unknown> {
  const messageType = MessageTypeMapping[transport as keyof typeof MessageTypeMapping] || 'chat'

  return {
    type: messageType,
    to: Array.isArray(payload.to) ? payload.to : [payload.to],
    from: payload.from,
    subject: payload.subject,
    body: payload.body,
    html: payload.html,
    metadata: {
      ...payload.metadata,
      workerActionType: payload.type,
      priority: payload.priority,
    },
  }
}

/**
 * Convert digital-tools Message to worker notification format
 */
export function fromDigitalToolsMessage(message: Record<string, unknown>): Partial<MessagePayload> {
  const to = message['to'] as string | string[]
  const from = message['from'] as string | undefined
  const subject = message['subject'] as string | undefined
  const body = message['body'] as string
  const html = message['html'] as string | undefined
  const metadata = message['metadata'] as Record<string, unknown> | undefined
  return {
    to,
    body,
    ...(from !== undefined && { from }),
    ...(subject !== undefined && { subject }),
    ...(html !== undefined && { html }),
    ...(metadata !== undefined && { metadata }),
  }
}
