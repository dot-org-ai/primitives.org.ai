/**
 * Person-as-Worker adapter — the **Person filler** of the `digital-workers`
 * Worker port.
 *
 * `personAsWorker(person, options)` wraps a `Human` (a Person record) so it
 * satisfies the `Worker` interface from `digital-workers` AND carries a
 * `dispatch` port. When `digital-workers.ask(personWorker, question, …)`
 * dispatches, it routes through this adapter, which surfaces the Human
 * lifecycle — **claim → (startProgress) → resolve**, with **escalate** on
 * failure — and obtains the human's answer through an injected `resolve`
 * callback (the channel-delivery seam: Chat SDK today, email/Slack tomorrow,
 * a stub in tests).
 *
 * This is the counterpart to `autonomous-agents`' `agentAsWorker`: where the
 * Agent filler routes `ask` through `generateObject`, the Person filler routes
 * `ask` through the lifecycle state machine. Both satisfy the same
 * `WorkerDispatcher` contract so callers do not care which kind backs a
 * Worker. PRD: route Layer 5 through digital-workers (aip-qozi).
 *
 * @packageDocumentation
 */

import { printableCause } from './printable-cause.js'
import type {
  Worker as DigitalWorker,
  WorkerStatus,
  Contacts,
  ContactPreferences,
  WorkerDispatcher,
  WorkerAskInput,
  WorkerAskOutput,
  WorkerApproveInput,
  WorkerApproveOutput,
  WorkerNotifyInput,
  WorkerNotifyOutput,
  WorkerDoInput,
  WorkerDoOutput,
  WorkerDecideInput,
  WorkerDecideOutput,
  WorkerGenerateInput,
  WorkerGenerateOutput,
  WorkerIsInput,
  WorkerIsOutput,
} from 'digital-workers'
import { checkDelay, dateAfter, limitOrZero } from 'digital-workers/delay'
import type { Human } from './types.js'
import type {
  LifecycleItem,
  LifecyclePriority,
  RequestKind,
  ArtifactRef,
} from './request-lifecycle.js'
import type { LifecycleStore } from './lifecycle-store.js'
import type { LifecycleChannelAdapter, NotDelivered } from './lifecycle-channel-adapter.js'
import { LifecycleStoreMemory } from './lifecycle-store-memory.js'

/**
 * Context handed to a `PersonAskResolver` when the lifecycle reaches the point
 * where the human's answer is needed.
 */
export interface PersonAskContext {
  /** The created (and claimed/in-progress) lifecycle item. */
  item: LifecycleItem
  /** The original question. */
  question: string
  /** The Person who owns this Worker. */
  person: Human
}

/**
 * Strategy for obtaining a human's answer to a delivered `ask` Function.
 *
 * This is the channel-delivery seam. Real deployments resolve this by
 * subscribing to a channel adapter's inbound response (Chat SDK webhook, email
 * reply, etc.); tests supply a stub that returns synchronously. The resolver
 * MUST resolve with the answer string (or reject to trigger escalation).
 */
export type PersonAskResolver = (ctx: PersonAskContext) => Promise<string>

/**
 * Context handed to a `PersonApproveResolver` when the lifecycle reaches the
 * point where the human's approve/reject decision is needed.
 */
export interface PersonApproveContext {
  /** The created (and claimed/in-progress) lifecycle item. */
  item: LifecycleItem
  /** The original approval request body. */
  request: string
  /** The Person who owns this Worker. */
  person: Human
}

/**
 * Decision returned by a `PersonApproveResolver`.
 *
 * `approved: false` causes the lifecycle to escalate (active → escalated) when
 * the adapter was constructed with `escalateOnReject: true` (default), in
 * line with the existing Human approval semantics. Otherwise the rejection
 * resolves the item with verb='reject' and the caller receives
 * `{ approved: false }`.
 */
export interface PersonApproveDecision {
  /** Whether the human approved the request. */
  approved: boolean
  /** Optional free-text notes captured alongside the decision. */
  notes?: string
}

/**
 * Strategy for obtaining a human's approve/reject decision.
 *
 * The channel-delivery seam for `approve`. Tests pass a stub; real deployments
 * wire this to the channel adapter's inbound decision response. Resolver
 * failure (a thrown error or a timeout) triggers escalation.
 */
export type PersonApproveResolver = (ctx: PersonApproveContext) => Promise<PersonApproveDecision>

/**
 * Context handed to a `PersonNotifyHandler` when a notification is delivered
 * to the human. The handler is OPTIONAL — when omitted, the dispatcher relies
 * solely on the channel adapter for delivery.
 */
export interface PersonNotifyContext {
  /** The created lifecycle item. It is still `pending`. */
  item: LifecycleItem
  /** The notification body. */
  message: string
  /** Priority hint. */
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  /** The Person who owns this Worker. */
  person: Human
}

/**
 * Optional strategy for a Person filler to receive a delivered notification.
 *
 * This handler runs after the channel adapter — useful for in-process subscribers
 * (e.g. an in-app toast queue). If it returns, the message counts as sent. If it throws,
 * the error is logged, and without another way to deliver the message is not sent.
 */
export type PersonNotifyHandler = (ctx: PersonNotifyContext) => void | Promise<void>

/**
 * Options for {@link personAsWorker}.
 */
export interface PersonWorkerAdapterOptions {
  /** Stable Worker id. Defaults to the person's `id`. */
  id?: string
  /** Override the Worker `name`. Defaults to `person.name`. */
  name?: string
  /** Initial Worker status. Defaults to `'available'`. */
  status?: WorkerStatus
  /**
   * Contact channels. Defaults to a mapping derived from the person's
   * `channels` (slack / email / sms / web).
   */
  contacts?: Contacts
  /** Optional contact-routing preferences. */
  preferences?: ContactPreferences
  /** Override skills. Defaults to the person's roles. */
  skills?: string[]
  /** Free-form metadata stored on the Worker. */
  metadata?: Record<string, unknown>

  /**
   * Lifecycle persistence store. Defaults to a fresh in-memory store. Supply a
   * shared store to persist Human Functions across calls / surfaces.
   */
  store?: LifecycleStore
  /**
   * Optional channel adapter used to deliver the pending Function to the human
   * (push, email, Slack, web queue). Delivery failures are logged, not thrown.
   */
  channelAdapter?: LifecycleChannelAdapter
  /**
   * How the human's answer is obtained. REQUIRED — without it the adapter has
   * no way to surface the answer (it would only create a pending Function and
   * never resolve). Tests pass a stub; real deployments wire a channel-inbound
   * resolver.
   */
  resolve: PersonAskResolver
  /**
   * How the human's approve/reject decision is obtained. OPTIONAL — when
   * omitted the dispatcher does not implement the `approve` verb, and
   * `digital-workers.approve(personWorker, …)` falls back to channel routing.
   * Tests pass a stub; real deployments wire a channel-inbound resolver.
   */
  approveResolver?: PersonApproveResolver
  /**
   * Whether rejection (a resolver returning `{ approved: false }`) escalates
   * the lifecycle item. Defaults to `false` — a rejection is a legitimate
   * decision and resolves cleanly with verb='reject'. Set to `true` for
   * approval flows that must escalate any rejection (per ApprovalOptions
   * `escalate`). Resolver THROWS always escalate, regardless of this flag.
   */
  escalateOnReject?: boolean
  /**
   * Optional handler that delivers a notification, after the channel adapter. Useful for
   * in-process subscribers. If either works, the lifecycle item (kind='notify') is
   * completed with verb='delivered' in the name of the channel. Otherwise it stays pending.
   * Errors thrown here are logged.
   */
  notifyHandler?: PersonNotifyHandler
  /**
   * Default SLA window in milliseconds (used to compute `slaDeadline`).
   * Defaults to 1 hour.
   */
  slaMs?: number
  /** Default priority for created Functions. Defaults to `'normal'`. */
  priority?: LifecyclePriority
  /** Assignee identifier on created Functions. Defaults to the person's id. */
  assignee?: string
}

const DEFAULT_SLA_MS = 60 * 60 * 1000 // 1 hour

/**
 * Map a Person's `channels` into the `digital-workers` `Contacts` shape.
 */
function personChannelsToContacts(person: Human): Contacts {
  const contacts: Contacts = {}
  const ch = person.channels
  if (!ch) return contacts
  if (ch.slack !== undefined) contacts.slack = ch.slack
  if (ch.email !== undefined) contacts.email = ch.email
  if (ch.sms !== undefined) contacts.sms = ch.sms
  if (ch.web === true) contacts.web = { userId: person.id }
  return contacts
}

/**
 * `personAsWorker` — adapt a `Human` (Person) to the kind-agnostic `Worker`
 * interface from `digital-workers`, attaching a lifecycle-backed `dispatch`
 * port.
 *
 * @example
 * ```ts
 * import { ask } from 'digital-workers'
 * import { personAsWorker } from 'human-in-the-loop'
 *
 * const priyaWorker = personAsWorker(priya, {
 *   // Wire the Chat SDK / web queue inbound here; stubbed in tests.
 *   resolve: async ({ item }) => awaitInboundAnswer(item.id),
 * })
 * const { answer, answeredBy } = await ask(priyaWorker, 'Approve the refund?')
 * ```
 */
export function personAsWorker(person: Human, options: PersonWorkerAdapterOptions): DigitalWorker {
  const id = options.id ?? person.id
  const name = options.name ?? person.name

  const worker: DigitalWorker = {
    id,
    name,
    type: 'human',
    status: options.status ?? 'available',
    contacts: options.contacts ?? personChannelsToContacts(person),
    skills: options.skills ?? person.roles ?? [],
    dispatch: personDispatcher(person, id, name, options),
  }

  if (options.preferences !== undefined) worker.preferences = options.preferences
  if (options.metadata !== undefined) worker.metadata = options.metadata

  return worker
}

/** Time out an item at or after the timeout of the call, and throw */
async function refuseExpired(store: LifecycleStore, item: LifecycleItem): Promise<void> {
  if (!item.expiresAt || Date.now() < item.expiresAt.getTime()) return
  await store.update(item.id, { status: 'timeout' })
  throw new Error(`Request ${item.id} expired at ${item.expiresAt.toISOString()}`)
}

/**
 * Build the lifecycle-backed `WorkerDispatcher` for a Person filler.
 *
 * Each verb walks the Human lifecycle:
 *   create (pending) → deliver → claim → startProgress → resolve (completed)
 * obtaining the answer via the injected `resolve` callback. On resolver
 * failure the item is escalated (active → escalated) before the error
 * re-throws, surfacing the escalation transition.
 *
 * **Per-verb mapping** (PRD aip-2q19):
 *  - `ask`      → `RequestKind = 'ask'`, `askPayload.question`
 *  - `do`       → `RequestKind = 'do'`, `doPayload.instructions`
 *  - `decide`   → `RequestKind = 'decide'`, `decidePayload.options`
 *  - `generate` → `RequestKind = 'do'` (treat content generation as a task —
 *                 matches the prior `human-in-the-loop.generate` mapping in
 *                 `helpers.ts` which delegates to `defaultHuman.do`)
 *  - `is`       → `RequestKind = 'decide'` with `['true', 'false']` options
 *                 (matches the prior `human-in-the-loop.is` mapping in
 *                 `helpers.ts`)
 */
function personDispatcher(
  person: Human,
  id: string,
  name: string,
  options: PersonWorkerAdapterOptions
): WorkerDispatcher {
  const store = options.store ?? new LifecycleStoreMemory()
  const slaMs = options.slaMs ?? DEFAULT_SLA_MS
  checkDelay('slaMs', slaMs)
  const priority = options.priority ?? 'normal'
  const assignee = options.assignee ?? person.id

  /**
   * Walk the lifecycle for any verb: create → deliver → claim → in_progress →
   * resolve. Returns the answer string from the injected resolver.
   */
  const runLifecycle = async (params: {
    title: string
    question: string
    kind: RequestKind
    artifactKind: string
    /** Milliseconds until the answer comes too late. 0 means no limit. */
    timeout?: number
    payload?: Pick<LifecycleItem, 'askPayload' | 'decidePayload' | 'doPayload'>
    context?: Record<string, unknown>
    resolveVerb: string
  }): Promise<string> => {
    const timeout = limitOrZero('timeout', params.timeout)
    const now = new Date()
    const artifact: ArtifactRef = {
      kind: params.artifactKind,
      id: `a_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
      title: params.title,
      ...(params.context !== undefined && { context: params.context }),
    }

    const item: LifecycleItem = {
      id: `hf_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
      kind: params.kind,
      ...(params.payload ?? {}),
      status: 'pending',
      priority,
      title: params.title,
      artifact,
      assignee,
      createdAt: now,
      slaDeadline: dateAfter(now, timeout || slaMs),
      ...(timeout > 0 && { expiresAt: dateAfter(now, timeout) }),
      updatedAt: now,
    }

    // 1. Persist the pending Function.
    const created = await store.create(item)

    // 2. Deliver to the human via the configured channel (best-effort), unless it is too late.
    await refuseExpired(store, created)
    if (options.channelAdapter) {
      try {
        await options.channelAdapter.deliver(created, store)
      } catch (err) {
        console.warn(
          `[human-in-the-loop] channel delivery failed for ${created.id}:`,
          printableCause(err)
        )
      }
    }

    // 3. Claim the Function on behalf of the assignee, then start progress.
    let current = await store.update(created.id, {
      status: 'claimed',
      claimedBy: assignee,
      claimedAt: new Date(),
    })
    current = await store.update(current.id, { status: 'in_progress' })

    // 4. Obtain the human's answer (the channel-inbound seam). On failure,
    //    escalate the Function before surfacing the error.
    let answerText: string
    try {
      answerText = await options.resolve({ item: current, question: params.question, person })
    } catch (err) {
      await store.escalate(current.id, assignee)
      throw err
    }

    // 5. Resolve the Function (in_progress → completed), unless the answer is late.
    await refuseExpired(store, current)
    await store.complete(current.id, {
      verb: params.resolveVerb,
      resolvedBy: assignee,
      comments: answerText,
      data: { answer: answerText },
    })

    return answerText
  }

  const personRef = { id, type: 'human' as const, name }

  const dispatcher: WorkerDispatcher = {
    async ask<T = string>(input: WorkerAskInput): Promise<WorkerAskOutput<T>> {
      const answer = await runLifecycle({
        title: input.question,
        question: input.question,
        kind: 'ask',
        artifactKind: 'Question',
        ...(input.timeout !== undefined && { timeout: input.timeout }),
        payload: { askPayload: { question: input.question } },
        ...(input.context !== undefined && { context: input.context }),
        resolveVerb: 'answered',
      })
      return { answer: answer as unknown as T, answeredBy: personRef }
    },

    // ----- LLM-shape verbs (PRD aip-2q19) -----

    async do<T = unknown>(input: WorkerDoInput): Promise<WorkerDoOutput<T>> {
      // `do` is a task execution request — surface the task description as
      // both the title and the lifecycle `doPayload.instructions`.
      const answer = await runLifecycle({
        title: input.task,
        question: input.task,
        kind: 'do',
        artifactKind: 'Task',
        ...(input.timeout !== undefined && { timeout: input.timeout }),
        payload: { doPayload: { instructions: input.task } },
        ...(input.context !== undefined && { context: input.context }),
        resolveVerb: 'done',
      })
      // Resolver returns a string; cast through for typed result.
      return { result: answer as unknown as T, doneBy: personRef }
    },

    async decide<T = string>(input: WorkerDecideInput<T>): Promise<WorkerDecideOutput<T>> {
      // `decide` is a multi-option request — surface options on decidePayload.
      const opts = input.options.map((o: unknown) =>
        typeof o === 'string' ? o : JSON.stringify(o)
      )
      const title = `Decide between: ${opts.join(', ')}`
      const ctxRecord: Record<string, unknown> | undefined =
        typeof input.context === 'string' ? { context: input.context } : input.context
      const answer = await runLifecycle({
        title,
        question: title,
        kind: 'decide',
        artifactKind: 'Decision',
        ...(input.timeout !== undefined && { timeout: input.timeout }),
        payload: { decidePayload: { options: opts } },
        ...(ctxRecord !== undefined && { context: ctxRecord }),
        resolveVerb: 'decided',
      })
      return { decision: answer as unknown as T, decidedBy: personRef }
    },

    async generate<T = unknown>(input: WorkerGenerateInput): Promise<WorkerGenerateOutput<T>> {
      // `generate` is a content-creation request — modelled as a `do` task
      // (matches `human-in-the-loop.helpers.generate` → `defaultHuman.do`).
      const answer = await runLifecycle({
        title: input.prompt,
        question: input.prompt,
        kind: 'do',
        artifactKind: 'Generation',
        ...(input.timeout !== undefined && { timeout: input.timeout }),
        payload: { doPayload: { instructions: input.prompt } },
        ...(input.context !== undefined && { context: input.context }),
        resolveVerb: 'done',
      })
      return { content: answer as unknown as T, generatedBy: personRef }
    },

    async is(input: WorkerIsInput): Promise<WorkerIsOutput> {
      // `is` becomes a binary decision (matches `human-in-the-loop.helpers.is`
      // which delegates to `defaultHuman.decide({ options: ['true', 'false'] })`).
      const typeDesc = typeof input.type === 'string' ? input.type : JSON.stringify(input.type)
      const title = `Is value valid for type: ${typeDesc}`
      const ctxRecord: Record<string, unknown> = {
        value: input.value,
        type: input.type,
        ...(input.context ?? {}),
      }
      const answer = await runLifecycle({
        title,
        question: title,
        kind: 'decide',
        artifactKind: 'TypeCheck',
        ...(input.timeout !== undefined && { timeout: input.timeout }),
        payload: { decidePayload: { options: ['true', 'false'] } },
        context: ctxRecord,
        resolveVerb: 'decided',
      })
      return { valid: answer === 'true', checkedBy: personRef }
    },
  }

  // `approve` is only attached when the adapter was given an approveResolver.
  // Without it `digital-workers.approve` falls back to channel routing.
  if (options.approveResolver) {
    dispatcher.approve = async (input: WorkerApproveInput): Promise<WorkerApproveOutput> => {
      const timeout = limitOrZero('timeout', input.timeout)
      const now = new Date()
      const escalateOnReject = options.escalateOnReject ?? false
      const artifact: ArtifactRef = {
        kind: 'ApprovalRequest',
        id: `ar_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
        title: input.request,
        ...(input.context !== undefined && { context: input.context }),
      }

      const item: LifecycleItem = {
        id: `hf_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
        kind: 'approve',
        status: 'pending',
        priority,
        title: input.request,
        artifact,
        assignee,
        createdAt: now,
        slaDeadline: dateAfter(now, timeout || slaMs),
        ...(timeout > 0 && { expiresAt: dateAfter(now, timeout) }),
        updatedAt: now,
      }

      // 1. Persist the pending approval Function.
      const created = await store.create(item)

      // 2. Deliver to the human via the configured channel (best-effort), unless it is too late.
      await refuseExpired(store, created)
      if (options.channelAdapter) {
        try {
          await options.channelAdapter.deliver(created, store)
        } catch (err) {
          console.warn(
            `[human-in-the-loop] channel delivery failed for ${created.id}:`,
            printableCause(err)
          )
        }
      }

      // 3. Claim and move to in_progress (matches the ask lifecycle walk).
      let current = await store.update(created.id, {
        status: 'claimed',
        claimedBy: assignee,
        claimedAt: new Date(),
      })
      current = await store.update(current.id, { status: 'in_progress' })

      // 4. Obtain the human's decision (the channel-inbound seam). Throws
      //    always escalate, surfacing the error.
      let decision: PersonApproveDecision
      try {
        decision = await options.approveResolver!({
          item: current,
          request: input.request,
          person,
        })
      } catch (err) {
        await store.escalate(current.id, assignee)
        throw err
      }

      await refuseExpired(store, current)

      // 5. Apply the decision. A rejection optionally escalates (when the
      //    adapter was constructed with escalateOnReject OR the caller passed
      //    `escalate: true` on this call). Otherwise resolve cleanly.
      const shouldEscalate = !decision.approved && (escalateOnReject || input.escalate === true)
      if (shouldEscalate) {
        await store.escalate(current.id, assignee)
      } else {
        await store.complete(current.id, {
          verb: decision.approved ? 'approve' : 'reject',
          resolvedBy: assignee,
          ...(decision.notes !== undefined && { comments: decision.notes }),
          data: { approved: decision.approved },
        })
      }

      return {
        approved: decision.approved,
        ...(decision.notes !== undefined && { notes: decision.notes }),
        approvedBy: { id, type: 'human', name },
      }
    }
  }

  // `notify` is always attached for a Person filler — humans always have a
  // reasonable notification semantic (deliver via channel adapter, log a
  // lifecycle item). `digital-workers.notify` still adds delivery metadata
  // around this.
  dispatcher.notify = async (input: WorkerNotifyInput): Promise<WorkerNotifyOutput> => {
    const now = new Date()
    const artifact: ArtifactRef = {
      kind: 'Notification',
      id: `nf_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
      title: input.message,
    }

    const item: LifecycleItem = {
      id: `hf_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
      kind: 'notify',
      status: 'pending',
      priority,
      title: input.message,
      artifact,
      assignee,
      createdAt: now,
      slaDeadline: dateAfter(now, slaMs),
      updatedAt: now,
    }

    // 1. Persist the pending notify Function.
    const created = await store.create(item)

    // 2. Deliver via the configured channel and the handler. A failure does not break the
    //    caller's flow, but `sent` and `notes` tell about it.
    const deliveredBy: string[] = []
    const notes: string[] = []
    const attempt = async (name: string, deliver: () => Promise<unknown> | unknown) => {
      try {
        const result = (await deliver()) as NotDelivered | undefined
        if (result?.delivered === false) notes.push(result.notes ?? `${name} did not deliver`)
        else deliveredBy.push(name)
      } catch (err) {
        console.warn(`[human-in-the-loop] ${name} threw for ${created.id}:`, printableCause(err))
        notes.push(`${name} threw: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    const { channelAdapter, notifyHandler } = options
    if (channelAdapter) {
      await attempt(channelAdapter.kind, () => channelAdapter.deliver(created, store))
    }
    if (notifyHandler) {
      await attempt('notifyHandler', async () => {
        await notifyHandler({
          item: created,
          message: input.message,
          ...(input.priority !== undefined && { priority: input.priority }),
          person,
        })
      })
    }

    const [by] = deliveredBy
    if (!by) {
      // The item stays pending: nobody has seen it
      const reason = notes.join('; ') || 'no channelAdapter or notifyHandler, so nobody was told'
      return { sent: false, notes: reason }
    }

    // 3. Record the delivery, in the name of the channel: the person has not reacted. If they
    //    did so already, keep what they said.
    const told = { sent: true, ...(notes.length > 0 && { notes: notes.join('; ') }) }
    if (!store.claim && (await store.get(created.id))?.status !== 'pending') return told
    const delivery = {
      verb: 'delivered',
      resolvedBy: by,
      comments: input.message,
      data: {
        ...(input.priority !== undefined && { priority: input.priority }),
        ...(input.metadata !== undefined && { metadata: input.metadata }),
      },
    }
    try {
      if (store.claim) await store.claim(created.id, by)
      else {
        await store.update(created.id, { status: 'claimed', claimedBy: by, claimedAt: new Date() })
      }
      await store.complete(created.id, delivery)
    } catch (error) {
      // Somebody was faster, unless the item is untouched or still claimed by the channel. The
      // name alone does not tell: it stays when the person completes what the channel claimed.
      const item = await store.get(created.id)
      const isOurs = item?.status === 'claimed' && item.claimedBy === by
      if (!item || item.status === 'pending' || isOurs) throw error
    }
    return told
  }

  return dispatcher
}
