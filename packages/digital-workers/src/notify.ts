/**
 * Notification functionality for digital workers
 *
 * IMPORTANT: Real Channel Delivery vs LLM Generation
 * ---------------------------------------------------
 * This module sends real notifications via communication channels,
 * NOT LLM-generated notification content.
 *
 * - `digital-workers.notify()` - Sends actual notifications to Workers
 *   via real channels (Slack, email, SMS, etc.) with delivery tracking.
 *
 * - ai-functions does not have an equivalent `notify` primitive since
 *   it focuses on LLM operations, not communication channel delivery.
 *
 * Use digital-workers.notify() when you need:
 * - Real notification delivery to people/agents
 * - Multi-channel delivery (Slack + SMS for urgent)
 * - Delivery tracking and confirmation
 * - Priority-based channel selection
 *
 * @module
 */

import { checkDelay, withinTime } from './delay.js'
import { generateRequestId } from './utils/id.js'
import type {
  Worker,
  WorkerRef,
  ActionTarget,
  NotifyTarget,
  RoleTarget,
  ContactChannel,
  NotifyResult,
  NotifyOptions,
  Contacts,
} from './types.js'
import {
  channelToTransport,
  resolveAddress,
  sendViaTransport,
  transportsOf,
  type Address,
  type DeliveryOptions,
  type Transports,
} from './transports.js'

/**
 * Send a notification to a Worker (Human or AI Agent) via communication channels.
 *
 * **Unique to digital-workers:**
 * This function sends real notifications via actual communication channels
 * (Slack, email, SMS, phone, etc.). There is no equivalent in ai-functions
 * since ai-functions focuses on LLM operations rather than external delivery.
 *
 * This is a **communication delivery primitive** for worker coordination.
 *
 * @param target - The worker or team to notify (routes to their configured channels)
 * @param message - The notification message
 * @param options - Notification options (channel, priority, metadata)
 * @returns Promise resolving to NotifyResult with delivery status and metadata. `sent` is
 *   true if at least one channel took the message. A channel without a registered transport has
 *   not: `delivery` gives the reason for each channel, and the message is only logged.
 *
 * @example
 * ```ts
 * // Notify a worker via their preferred channel
 * const result = await notify(alice, 'Deployment completed successfully')
 * console.log(result.sent) // true
 * console.log(result.via) // ['slack']
 *
 * // Notify via specific channel
 * await notify(alice, 'Urgent: Server down!', { via: 'slack' })
 *
 * // Notify via multiple channels (for urgent messages)
 * await notify(alice, 'Critical alert', { via: ['slack', 'sms'] })
 *
 * // Try Slack for 5 seconds, and then the other channels until one works
 * await notify(alice, 'Server down!', { via: 'slack', timeout: 5000, fallback: true })
 *
 * // Notify a team (reaches all members via their channels)
 * await notify(engineering, 'Sprint planning tomorrow', { via: 'slack' })
 * ```
 *
 * @see {@link notify.alert} for high-priority urgent notifications
 */
export async function notify(
  target: NotifyTarget,
  message: string,
  options: NotifyOptions & DeliveryOptions = {}
): Promise<NotifyResult> {
  return sendNotification(target, message, options, false)
}

/**
 * `notify()`, for this package only. If `needsTransport`, this throws when no transport can
 * reach the target.
 */
export async function sendNotification(
  target: NotifyTarget,
  message: string,
  options: NotifyOptions & DeliveryOptions,
  needsTransport: boolean
): Promise<NotifyResult> {
  const { via, priority = 'normal', metadata, fallback = false, timeout } = options
  checkDelay('timeout', timeout)
  const transports = transportsOf(options)

  // Resolve a Role slot to its current filler before dispatching. Per
  // CONTEXT.md a Role resolves to its Person/Agent filler at invocation time.
  const resolved = await resolveRoleTarget(target)

  // If the resolved target is a Worker carrying a `notify` dispatcher (Person
  // or Agent filler), route through it. The dispatcher decides HOW the
  // delivery is realised (lifecycle notify-item with acknowledge for a
  // Person, log/no-op for an Agent). `digital-workers` still shapes the
  // result so callers see uniform delivery metadata.
  const dispatcher = getDispatcher(resolved)
  if (dispatcher?.notify) {
    const recipients = [workerToRef(resolved as Worker)]
    const out = await withinTime(
      dispatcher.notify({
        message,
        priority,
        ...(via !== undefined && { via }),
        ...(metadata !== undefined && { metadata }),
      }),
      timeout,
      timeoutMessage(timeout)
    )

    return {
      sent: out.sent,
      via: [],
      recipients,
      sentAt: new Date(),
      messageId: generateMessageId(),
      delivery: [],
      ...(out.notes !== undefined && { notes: out.notes }),
    }
  }

  // Resolve target to get contacts
  const { contacts, recipients } = resolveTarget(resolved)

  // Determine which channels to use
  const channels = resolveChannels(via, contacts, priority)

  if (needsTransport) {
    const deliverable = deliverableChannels(contacts, transports)
    if (!(fallback ? deliverable.length : channels.some((c) => deliverable.includes(c)))) {
      const reason = channels.length
        ? `no transport is registered for ${channels.join(' or ')}`
        : 'it has no contact for the channel'
      throw new Error(unreachable('notify', resolved, reason))
    }
  }

  const send = async (channel: ContactChannel) => {
    try {
      const sending = sendToChannel(channel, message, contacts, transports, {
        priority,
        ...(metadata !== undefined && { metadata }),
      })
      await withinTime(sending, timeout, timeoutMessage(timeout))
      return { channel, status: 'sent' as const }
    } catch (error) {
      return {
        channel,
        status: 'failed' as const,
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }

  const delivery = await Promise.all(channels.map(send))

  if (fallback && !delivery.some((d) => d.status === 'sent')) {
    for (const channel of deliverableChannels(contacts, transports)) {
      if (channels.includes(channel)) continue
      const attempt = await send(channel)
      delivery.push(attempt)
      if (attempt.status === 'sent') break
    }
  }

  if (delivery.length === 0) {
    return {
      sent: false,
      via: [],
      sentAt: new Date(),
      messageId: generateMessageId(),
      delivery: [],
    }
  }

  const sent = delivery.some((d) => d.status === 'sent')

  return {
    sent,
    via: delivery.map((d) => d.channel),
    recipients,
    sentAt: new Date(),
    messageId: generateMessageId(),
    delivery,
  }
}

/**
 * Send a high-priority alert notification
 *
 * @example
 * ```ts
 * await notify.alert(oncallEngineer, 'Production is down!')
 * ```
 */
notify.alert = async (
  target: NotifyTarget,
  message: string,
  options: NotifyOptions & DeliveryOptions = {}
): Promise<NotifyResult> => {
  return notify(target, message, { ...options, priority: 'urgent' })
}

/**
 * Send a low-priority info notification
 *
 * @example
 * ```ts
 * await notify.info(team, 'Weekly sync notes posted')
 * ```
 */
notify.info = async (
  target: NotifyTarget,
  message: string,
  options: NotifyOptions & DeliveryOptions = {}
): Promise<NotifyResult> => {
  return notify(target, message, { ...options, priority: 'low' })
}

/**
 * Send a rich notification with title and body
 *
 * @example
 * ```ts
 * await notify.rich(alice, 'Deployment Complete', 'Version 2.1.0 deployed to production', {
 *   via: 'slack',
 *   metadata: { version: '2.1.0', environment: 'production' },
 * })
 * ```
 */
notify.rich = async (
  target: NotifyTarget,
  title: string,
  body: string,
  options: NotifyOptions & DeliveryOptions = {}
): Promise<NotifyResult> => {
  const message = `**${title}**\n\n${body}`
  return notify(target, message, options)
}

/**
 * Send notifications in batch
 *
 * @example
 * ```ts
 * await notify.batch([
 *   { target: alice, message: 'Task 1 complete' },
 *   { target: bob, message: 'Task 2 complete' },
 *   { target: team, message: 'All tasks done', options: { via: 'slack' } },
 * ])
 * ```
 */
notify.batch = async (
  notifications: Array<{
    target: NotifyTarget
    message: string
    options?: NotifyOptions & DeliveryOptions
  }>
): Promise<NotifyResult[]> => {
  return Promise.all(
    notifications.map(({ target, message, options }) => notify(target, message, options))
  )
}

/**
 * Not supported: always rejects, because nothing here can keep a notification until later.
 *
 * Use the scheduler of your platform, such as a workflow step that sleeps or the alarm of a
 * Durable Object, and call `notify()` when it runs.
 */
notify.schedule = async (
  _target: NotifyTarget,
  _message: string,
  _when: Date | number,
  _options: NotifyOptions = {}
): Promise<{ scheduled: true; scheduledFor: Date; messageId: string }> => {
  throw new Error(
    'notify.schedule() is not supported, so nothing was scheduled. Call notify() at that time from a scheduler, such as a workflow step or an alarm.'
  )
}

// ============================================================================
// Internal Helpers
// ============================================================================

/**
 * Type guard: is this target a Role slot that must resolve to a filler?
 */
function isRoleTarget(target: NotifyTarget): target is RoleTarget {
  return (
    typeof target === 'object' &&
    target !== null &&
    (target as { $type?: unknown }).$type === 'Role' &&
    typeof (target as RoleTarget).resolveWorker === 'function'
  )
}

/**
 * Resolve a Role slot to its current filler Worker at dispatch time. Any other
 * target kind passes through unchanged.
 */
async function resolveRoleTarget(target: NotifyTarget): Promise<ActionTarget> {
  if (isRoleTarget(target)) {
    return target.resolveWorker()
  }
  return target
}

/**
 * Return the dispatcher attached to a Worker target, if any.
 */
function getDispatcher(target: ActionTarget) {
  if (typeof target === 'object' && target !== null && 'dispatch' in target) {
    return (target as Worker).dispatch
  }
  return undefined
}

/**
 * Build a lightweight WorkerRef from a Worker for result attribution.
 */
function workerToRef(worker: Worker): WorkerRef {
  return { id: worker.id, type: worker.type, name: worker.name }
}

/**
 * Resolve an action target to contacts and recipients.
 *
 * Called only after `resolveRoleTarget`, so the input is never a `RoleTarget`.
 */
function resolveTarget(target: ActionTarget): {
  contacts: Contacts
  recipients: WorkerRef[]
} {
  if (typeof target === 'string') {
    // Just an ID - return empty contacts, would need to look up
    return {
      contacts: {},
      recipients: [{ id: target }],
    }
  }

  if ('contacts' in target) {
    // Worker or Team
    const recipients: WorkerRef[] =
      'members' in target
        ? target.members // Team
        : [{ id: target.id, type: target.type, name: target.name }] // Worker

    return {
      contacts: target.contacts,
      recipients,
    }
  }

  // WorkerRef - no contacts available
  return {
    contacts: {},
    recipients: [target],
  }
}

/**
 * Determine which channels to use based on options and contacts
 */
function resolveChannels(
  via: ContactChannel | ContactChannel[] | undefined,
  contacts: Contacts,
  priority: string
): ContactChannel[] {
  // If specific channels requested, use those
  if (via) {
    const requested = Array.isArray(via) ? via : [via]
    // Filter to only channels that exist in contacts
    return requested.filter((channel) => contacts[channel] !== undefined)
  }

  // Otherwise, use available channels based on priority
  const available = Object.keys(contacts) as ContactChannel[]

  if (available.length === 0) {
    return []
  }

  const firstChannel = available[0]
  if (!firstChannel) {
    return []
  }

  // For urgent, try multiple channels
  if (priority === 'urgent') {
    const urgentChannels: ContactChannel[] = ['slack', 'sms', 'phone']
    const urgent = available.filter((c) => urgentChannels.includes(c))
    if (urgent.length > 0) return urgent
  }

  // Default to first available
  return [firstChannel]
}

/** The channels of a worker that a registered transport can deliver to */
function deliverableChannels(contacts: Contacts, transports: Transports): ContactChannel[] {
  return (Object.keys(contacts) as ContactChannel[]).filter(
    (channel) =>
      transports.has(channelToTransport(channel)) && resolveAddress(contacts, channel)?.value
  )
}

/** Why a target cannot be reached */
export function unreachable(verb: string, target: ActionTarget, reason: string) {
  const id = typeof target === 'string' ? target : target.id
  return `Cannot ${verb} '${id}': ${reason}. Nothing was sent.`
}

const timeoutMessage = (timeout: number | undefined) =>
  `Not sent within ${timeout} ms. The notification may still arrive.`

/**
 * Send a notification to a specific channel
 */
async function sendToChannel(
  channel: ContactChannel,
  message: string,
  contacts: Contacts,
  transports: Transports,
  options: { priority?: string; metadata?: Record<string, unknown> }
): Promise<void> {
  const contact = contacts[channel]

  if (!contact) {
    throw new Error(`No ${channel} contact configured`)
  }

  const transport = channelToTransport(channel)
  const address = resolveAddress(contacts, channel)

  // If transport is registered, use it for real delivery
  if (transports.has(transport) && address) {
    const payload = {
      to: address.value,
      body: message,
      type: 'notification' as const,
      priority: (options.priority || 'normal') as 'low' | 'normal' | 'high' | 'urgent',
      ...(options.metadata !== undefined && { metadata: options.metadata }),
    }

    const result = await sendViaTransport(transport, payload, undefined, transports)

    if (!result.success) {
      throw new Error(`Failed to send notification via ${transport}: ${result.error}`)
    }
    return
  }

  if (address) {
    // Shows in development what would be sent. A contact can hold a secret or a bot token.
    console.log(`[digital-workers] Notification not sent (${channel}):`, {
      to: printableAddress(address),
      message,
      priority: options.priority || 'normal',
      metadata: options.metadata,
    })
  }
  throw new Error(
    address
      ? `Not sent: no transport is registered for '${transport}'`
      : `Not sent: the ${channel} contact has no address`
  )
}

/**
 * An address for the console. Who knows the address of a webhook can often post to it, so of a
 * web address only the host is shown.
 */
function printableAddress({ transport, value }: Address): string {
  try {
    const { protocol, origin } = new URL(value)
    if (protocol === 'https:' || protocol === 'http:') return origin
  } catch {
    // Not a web address
  }
  return transport === 'webhook' ? '(not shown)' : value
}

/**
 * Generate a unique message ID
 */
function generateMessageId(prefix = 'msg'): string {
  return generateRequestId(prefix)
}
