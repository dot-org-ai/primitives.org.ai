/**
 * Question/answer functionality for digital workers
 *
 * IMPORTANT: Worker Routing vs Direct LLM Calls
 * ---------------------------------------------
 * This module provides worker-routed question handling, NOT direct LLM queries.
 *
 * - `digital-workers.ask()` - Routes questions to Workers (AI Agents or Humans)
 *   via communication channels (Slack, email, SMS, etc.) and waits for response.
 *
 * - `ai-functions.ask()` - Generates content for human interaction via LLM.
 *
 * Use digital-workers when you need:
 * - To ask a specific person or team via real channels
 * - Human responses with accountability (who answered)
 * - Channel-based communication (Slack, email, SMS)
 * - Team coordination and escalation
 *
 * Use ai-functions when you need:
 * - LLM-generated question/answer content
 * - Generating UI for human input
 * - Direct AI text generation
 *
 * @module
 */

import { generateObject } from 'ai-functions'
import type { SimpleSchema } from 'ai-functions'
import type {
  Worker,
  WorkerRef,
  PendingRequest,
  ActionTarget,
  AskTarget,
  RoleTarget,
  ContactChannel,
  AskResult,
  AskOptions,
  Contacts,
} from './types.js'
import { checkDelay } from './delay.js'
import {
  channelToTransport,
  resolveAddress,
  sendViaTransport,
  transportsOf,
  type DeliveryOptions,
  type Transports,
} from './transports.js'
import { MAX_CHOICES, MAX_CHOICE_LENGTH } from './transports/slack.js'

/**
 * Route a question to a Worker (AI Agent or Human) via communication channels.
 *
 * **Key Difference from ai-functions.ask():**
 * Unlike `ai-functions.ask()` which generates content for human interaction
 * using the LLM, this function routes the question to an actual Worker (person
 * or AI agent) via real communication channels (Slack, email, SMS, etc.) and
 * waits for their response.
 *
 * This is a **worker communication primitive**, not a direct LLM primitive.
 *
 * @param target - The worker or team to ask (routes to their configured channels)
 * @param question - The question to ask
 * @param options - Ask options including channel, schema, and timeout
 * @returns Promise resolving to the answer with metadata (who answered, when, via what channel)
 *
 * @example
 * ```ts
 * // Ask a human via Slack
 * const result = await ask(alice, 'What is the company holiday policy?', {
 *   via: 'slack',
 * })
 * console.log(result.answer)
 * console.log(`Answered by ${result.answeredBy.name} at ${result.answeredAt}`)
 *
 * // Ask with structured response schema
 * const result = await ask(ceo, 'What are our Q1 priorities?', {
 *   via: 'email',
 *   schema: {
 *     priorities: ['List of priorities'],
 *     reasoning: 'Why these priorities were chosen',
 *   },
 * })
 * ```
 *
 * @see {@link ai-functions#ask} for LLM-generated human interaction content
 */
export async function ask<T = string>(
  target: AskTarget,
  question: string,
  options: AskOptions & DeliveryOptions = {}
): Promise<AskResult<T>> {
  return askWith<T>(target, question, options)
}

/** Ask a question, of which the possible answers may be known */
async function askWith<T>(
  target: AskTarget,
  question: string,
  options: AskOptions & DeliveryOptions,
  choices: string[] = []
): Promise<AskResult<T>> {
  const { via, schema, timeout, context } = options
  checkDelay('timeout', timeout)
  const transports = transportsOf(options)

  // Resolve a Role slot to its current filler before dispatching. Per
  // CONTEXT.md, a Role resolves to its Person/Agent filler at invocation time.
  const resolved = await resolveRoleTarget(target)

  // If the resolved target is a Worker filling the Worker port (e.g. an Agent
  // or Person adapter from a Layer 5 package), route through its dispatcher.
  // This is the unified seam: the dispatcher decides HOW the answer is
  // produced (LLM via generateObject for an Agent, Human lifecycle for a
  // Person) while digital-workers owns target resolution + result shaping.
  const dispatcher = getDispatcher(resolved)
  if (dispatcher) {
    const recipient = workerToRef(resolved as Worker)
    const out = await dispatcher.ask<T>({
      question,
      ...(via !== undefined && { via }),
      ...(schema !== undefined && { schema }),
      ...(context !== undefined && { context }),
      ...(timeout !== undefined && { timeout }),
    })

    return {
      answer: out.answer,
      answeredBy: out.answeredBy ?? recipient,
      answeredAt: new Date(),
    }
  }

  // Otherwise fall back to channel routing (the original behaviour).
  // Resolve target to get contacts and recipient info
  const { contacts, recipient } = resolveTarget(resolved)

  // Determine which channel to use
  const channel = resolveChannel(via, contacts)

  if (!channel) {
    throw new Error('No valid channel available to ask question')
  }

  // Send the question and wait for response
  const response = await sendQuestion<T>(channel, question, contacts, transports, {
    ...(schema !== undefined && { schema }),
    ...(timeout !== undefined && { timeout }),
    ...(context !== undefined && { context }),
    recipient,
    choices,
  })

  return {
    answer: response.answer,
    answeredBy: recipient,
    answeredAt: new Date(),
    via: channel,
    pending: response.pending,
  }
}

/**
 * Ask an AI agent directly (no human routing)
 *
 * @example
 * ```ts
 * const answer = await ask.ai('What is our refund policy?', {
 *   policies: [...],
 *   customerContext: {...},
 * })
 * ```
 */
ask.ai = async <T = string>(
  question: string,
  context?: Record<string, unknown>,
  schema?: SimpleSchema
): Promise<T> => {
  if (schema) {
    const result = await generateObject({
      model: 'sonnet',
      schema,
      prompt: question,
      ...(context !== undefined && {
        system: `Use the following context to answer the question:\n\n${JSON.stringify(
          context,
          null,
          2
        )}`,
      }),
    })
    return result.object as T
  }

  const result = await generateObject({
    model: 'sonnet',
    schema: { answer: 'The answer to the question' },
    prompt: question,
    ...(context !== undefined && {
      system: `Use the following context to answer the question:\n\n${JSON.stringify(
        context,
        null,
        2
      )}`,
    }),
  })

  return (result.object as { answer: T }).answer
}

/**
 * Ask multiple questions at once
 *
 * @example
 * ```ts
 * const results = await ask.batch(hr, [
 *   'What is the vacation policy?',
 *   'What is the remote work policy?',
 *   'What is the expense policy?',
 * ], { via: 'email' })
 * ```
 */
ask.batch = async <T = string>(
  target: AskTarget,
  questions: string[],
  options: AskOptions & DeliveryOptions = {}
): Promise<Array<AskResult<T>>> => {
  return Promise.all(questions.map((q) => ask<T>(target, q, options)))
}

/**
 * Ask for clarification on something
 *
 * @example
 * ```ts
 * const clarification = await ask.clarify(devops, 'The deployment process')
 * ```
 */
ask.clarify = async (
  target: AskTarget,
  topic: string,
  options: AskOptions & DeliveryOptions = {}
): Promise<AskResult<string>> => {
  return ask<string>(target, `Can you clarify: ${topic}`, options)
}

/**
 * Ask a yes/no question
 *
 * @example
 * ```ts
 * const result = await ask.yesNo(manager, 'Should we proceed with the release?', {
 *   via: 'slack',
 * })
 * if (result.answer === 'yes') {
 *   // proceed
 * }
 * ```
 */
ask.yesNo = async (
  target: AskTarget,
  question: string,
  options: AskOptions & DeliveryOptions = {}
): Promise<AskResult<'yes' | 'no'>> => {
  const schema = { answer: 'Answer: yes or no' }
  return askWith<'yes' | 'no'>(target, question, { ...options, schema }, ['yes', 'no'])
}

/**
 * Ask for a choice from options
 *
 * On Slack, up to 5 choices of at most 75 characters are also buttons. `ask()` does not
 * receive the click: read it with `SlackTransport.handleWebhook()`, which returns the
 * choice and the request ID that `answer` names, and check who clicked.
 *
 * @example
 * ```ts
 * const result = await ask.choose(designer, 'Which color scheme?', {
 *   choices: ['Light', 'Dark', 'System'],
 *   via: 'slack',
 * })
 * ```
 */
ask.choose = async <T extends string>(
  target: AskTarget,
  question: string,
  choices: T[],
  options: AskOptions & DeliveryOptions = {}
): Promise<AskResult<T>> => {
  const choiceList = choices.map((c, i) => `${i + 1}. ${c}`).join('\n')
  const fullQuestion = `${question}\n\nOptions:\n${choiceList}`

  const schema = { answer: `One of: ${choices.join(', ')}` }
  return askWith<T>(target, fullQuestion, { ...options, schema }, choices)
}

// ============================================================================
// Internal Helpers
// ============================================================================

/**
 * Type guard: is this target a Role slot that must resolve to a filler?
 */
function isRoleTarget(target: AskTarget): target is RoleTarget {
  return (
    typeof target === 'object' &&
    target !== null &&
    (target as { $type?: unknown }).$type === 'Role' &&
    typeof (target as RoleTarget).resolveWorker === 'function'
  )
}

/**
 * Resolve a Role slot to its current filler Worker at dispatch time. Any other
 * target kind passes through unchanged. The result is a plain `ActionTarget`
 * (Role slots are always resolved to their filler Worker here).
 */
async function resolveRoleTarget(target: AskTarget): Promise<ActionTarget> {
  if (isRoleTarget(target)) {
    return target.resolveWorker()
  }
  return target
}

/**
 * Return the dispatcher attached to a Worker target, if any. Only `Worker`
 * objects carry a `dispatch` port; strings, refs, and teams never do.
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
 * Resolve an action target to contacts and recipient.
 *
 * Called only after `resolveRoleTarget`, so the input is never a `RoleTarget`
 * (a Role has already been resolved to its filler Worker by this point).
 */
function resolveTarget(target: ActionTarget): {
  contacts: Contacts
  recipient: WorkerRef
} {
  if (typeof target === 'string') {
    return {
      contacts: {},
      recipient: { id: target },
    }
  }

  if ('contacts' in target) {
    // Worker or Team
    let recipient: WorkerRef
    if ('members' in target) {
      // Team - ask lead or first member
      recipient = target.lead ?? target.members[0] ?? { id: target.id }
    } else {
      // Worker
      recipient = { id: target.id, type: target.type, name: target.name }
    }

    return {
      contacts: target.contacts,
      recipient,
    }
  }

  // WorkerRef
  return {
    contacts: {},
    recipient: target,
  }
}

/**
 * Determine which channel to use
 */
function resolveChannel(
  via: ContactChannel | ContactChannel[] | undefined,
  contacts: Contacts
): ContactChannel | null {
  if (via) {
    const requested = Array.isArray(via) ? via[0] : via
    if (requested && contacts[requested] !== undefined) {
      return requested
    }
  }

  // Default to first available
  const available = Object.keys(contacts) as ContactChannel[]
  const first = available[0]
  return first ?? null
}

/** Whether Slack can show every choice as a button. It would refuse the message otherwise. */
function fitButtons(choices: string[]): boolean {
  const fits = (choice: string) => choice.trim() !== '' && choice.length <= MAX_CHOICE_LENGTH
  return choices.length > 0 && choices.length <= MAX_CHOICES && choices.every(fits)
}

/**
 * Send a question to a channel and wait for response
 */
async function sendQuestion<T>(
  channel: ContactChannel,
  question: string,
  contacts: Contacts,
  transports: Transports,
  options: {
    schema?: SimpleSchema
    timeout?: number
    context?: Record<string, unknown>
    recipient: WorkerRef
    choices: string[]
  }
): Promise<{ answer: T; pending: PendingRequest }> {
  const contact = contacts[channel]

  if (!contact) {
    throw new Error(`No ${channel} contact configured`)
  }

  const transport = channelToTransport(channel)
  const address = resolveAddress(contacts, channel)

  // If transport is registered, use it for real delivery
  if (transports.has(transport) && address) {
    const { generateRequestId } = await import('./utils/id.js')
    const requestId = generateRequestId('ask')

    const payload = {
      to: address.value,
      body: question,
      type: 'question' as const,
      priority: 'normal' as const,
      threadId: requestId,
      ...(options.schema !== undefined && { schema: options.schema }),
      ...(options.timeout !== undefined && { timeout: options.timeout }),
      ...(fitButtons(options.choices) && {
        actions: options.choices.map((choice) => ({ id: choice, label: choice, value: choice })),
      }),
      metadata: {
        ...options.context,
        recipient: options.recipient,
        // Last, so that a requestId in the context cannot replace this request's own ID
        requestId,
      },
    }

    const result = await sendViaTransport(transport, payload, undefined, transports)

    if (result.success) {
      // For real transports, we need to wait for a response
      // This would integrate with the runtime's HumanRequestProcessor
      // For now, return pending state - the response comes via webhook
      return {
        answer: `Question sent via ${transport}. Awaiting response. Request ID: ${requestId}` as T,
        pending: { sent: true, requestId },
      }
    } else {
      throw new Error(`Failed to send question via ${transport}: ${result.error}`)
    }
  }

  // No transport registered - return pending state
  // In a real workflow, this would be processed when a transport is configured
  // or the runtime handles the request via HumanRequestProcessor
  return {
    answer:
      `Question pending - no transport registered for ${channel}. Configure a transport handler to enable real delivery.` as T,
    pending: { sent: false },
  }
}
