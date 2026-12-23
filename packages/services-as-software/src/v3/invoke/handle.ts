/**
 * InvocationHandle — the typed handle returned from `service.invoke()`
 * (per v3 §5).
 *
 * The handle is the **single seam** for state observation, clarification,
 * cancellation, and dispute on a live invocation. Every field is `readonly`
 * so callers can safely pass the handle around the customer-runtime UI
 * without worrying about mutation.
 *
 * The implementation bridges the FSM state-machine to two consumer-facing
 * shapes:
 *
 *   - `events: AsyncIterable<InvocationEvent<TOut>>` — pull-based stream a
 *     `for await` loop consumes. Each iterator has its own queue from its
 *     creation on, so concurrent iterators each get all later events. Events
 *     from before that are lost for it, except a question that is still open:
 *     the iterator begins with that.
 *   - `result: Promise<TOut>` — Deferred resolved on `'delivered'`, rejected
 *     on `'failed'`. `await handle.result` is the one-shot consumer pattern.
 *
 * **Iterator-detach semantics (locked per v3 §1 changelog):** when a consumer
 * abandons their `for await`, only the subscription tears down. The
 * underlying workflow KEEPS RUNNING. This matters for billed cascades (the
 * cost has been quoted, the work continues, the result lands in the catalog
 * even if no one's watching the stream).
 *
 * @packageDocumentation
 */

import { copyOutput, tryCopy } from './copy-output.js'
import type { ClarificationResponse, InvocationEvent } from './invocation-event.js'
import type { InvocationState } from './invocation-state.js'

// ============================================================================
// Public interface
// ============================================================================

/**
 * Read-only handle the runtime returns from `service.invoke()`. Per v3 §5.
 */
export interface InvocationHandle<TOut> {
  /** Stable invocation `$id` (used by polling APIs + observability). */
  readonly id: string
  /** Current FSM state. Updates as the runtime advances the invocation. */
  readonly state: InvocationState
  /**
   * Pull-based stream of {@link InvocationEvent}s. `for await` to render the
   * customer-runtime UI; multiple concurrent iterators are supported.
   *
   * Iterator detach (consumer abandons the `for await`) is
   * **subscription-teardown only** — the underlying workflow keeps running.
   *
   * A stream has the events from its start on. If a question
   * (`'clarification-needed'`) is open then, the stream begins with it. It ends with a failure, a
   * cancellation, the acceptance or a settled dispute, and one that starts
   * after that is empty. A dispute after the acceptance has events again, for
   * the streams that start after it.
   *
   * A question waits five seconds for a reader, and then the invocation fails,
   * whatever `clarificationTimeout` is. Reading means calling `next()`, which
   * `for await` does; an iterator alone is no reader. After somebody got the
   * question, only `clarificationTimeout` limits the wait, also when all readers
   * have left. The same holds for a reader who takes no further events without
   * leaving, because a slow reader looks the same. With the limit `0`, call
   * `cancel()` to end such a wait.
   */
  readonly events: AsyncIterable<InvocationEvent<TOut>>
  /**
   * Deferred Promise resolved on the `'delivered'` event with the typed
   * payload, rejected on `'failed'` with an `Error` carrying the failure
   * reason + detail.
   *
   * If a person approved an output of the service, this and each reader of
   * `events` get a payload of their own, so that none can change what another
   * gets. A payload that is not plain data, from a step after the approval, is
   * one object for all, as it is for a service without an approval.
   */
  readonly result: Promise<TOut>

  /**
   * Reply to the most recent {@link ClarificationRequest}. Resumes the
   * cascade from `NEEDS_CLARIFICATION`. A step that needs a sign-off, and a human
   * step with the rationale `'approval'` or `'regulatory'`, goes on only with
   * the choice `'approve'`. In each step, `'reject'` ends the invocation.
   * Nothing here checks who answers.
   */
  clarify(response: ClarificationResponse): Promise<void>
  /**
   * Cancel the invocation. The FSM transitions to `CANCELLED`, `result`
   * rejects with the reason and the event stream ends. It does nothing after
   * delivery or failure.
   *
   * No further step or tool starts, a running model call is aborted and a
   * human step stops waiting. Three things cannot be stopped:
   *
   * - A `code` handler or a tool that is already running. It runs to its end
   *   and its result is dropped.
   * - What a finished step or tool has done. Nothing is undone.
   * - The provider's charge for an aborted model call. The call returns no
   *   usage, so no `'cost-incurred'` event reports it.
   */
  cancel(reason?: string): Promise<void>
  /**
   * Mark the delivered (or accepted) result as disputed. The FSM transitions
   * `DELIVERED|ACCEPTED → DISPUTED → ESCALATED_TO_HUMAN_REVIEW` and waits
   * there for `decideDispute`. Repeating the call has no effect while a review
   * is pending and requests a new review after one expires. It does nothing
   * before delivery or after settlement.
   *
   * `result` keeps the delivered payload. `state` follows the stored case when
   * this process reads or changes it.
   */
  dispute(reason: string): Promise<void>
}

// ============================================================================
// In-memory implementation
// ============================================================================

/**
 * Minimal Deferred — exposes `resolve` / `reject` on the surrounding scope.
 * Used to back `handle.result`.
 */
interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (err: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/**
 * Per-iterator subscription — holds a queue of pending events + one waiter
 * promise. Each `iterator()` call on `handle.events` allocates a fresh
 * subscription so concurrent consumers don't fight over the queue.
 */
interface Subscription<TOut> {
  queue: InvocationEvent<TOut>[]
  /** Pending `next()` waiters; resolved as events arrive. */
  waiters: Array<(value: IteratorResult<InvocationEvent<TOut>>) => void>
  /** True once the producer has emitted `'delivered'` or `'failed'`. */
  done: boolean
  /** Whether `next()` was called. An iterator that nobody reads is no reader. */
  reading: boolean
}

/** How long a question waits for somebody who reads the events */
export const READER_WAIT_MS = 5_000

type QuestionEvent<TOut> = Extract<InvocationEvent<TOut>, { kind: 'clarification-needed' }>

/** The event for one reader. What a reader changes in a question, no other reader gets. */
function forReader<TOut>(event: InvocationEvent<TOut>, copyPayload = false): InvocationEvent<TOut> {
  if (event.kind === 'delivered' && copyPayload) {
    return { ...event, payload: copyOutput(event.payload) }
  }
  if (event.kind !== 'clarification-needed') return event
  const { request } = event
  return {
    ...event,
    request: {
      ...request,
      ...(request.choices && { choices: [...request.choices] }),
      ...('output' in request && { output: copyOutput(request.output) }),
    },
  }
}

/**
 * In-memory {@link InvocationHandle} implementation.
 *
 * The runtime drives the handle by calling {@link emit} for each
 * {@link InvocationEvent} the FSM produces. The runtime is responsible for
 * calling `emit({ kind: 'delivered', payload })` to settle the result, or
 * `emit({ kind: 'failed', reason, detail })` to reject it.
 *
 * The handle is a **subscriber fan-out** — each call to the iterator gets its
 * own queue, so multiple UI panels can render the same invocation without
 * stealing events from each other.
 */
export class InvocationHandleImpl<TOut> implements InvocationHandle<TOut> {
  readonly id: string
  /**
   * Mutable through `emit({ kind: 'state-changed', state })`; exposed as
   * `readonly` to consumers via the {@link InvocationHandle} interface.
   */
  state: InvocationState = 'ORDERED'

  /** Active subscriptions, keyed by allocation order. */
  private readonly subs: Set<Subscription<TOut>> = new Set()

  /** Whether no event can follow, so that a stream which starts now ends at once */
  private ended = false

  /** Whether each reader gets a copy of the delivered payload, because a person approved an output */
  copyPayload = false

  /** The question that waits for an answer, and whether any reader got it */
  private question?: { event: QuestionEvent<TOut>; taken: boolean } | undefined
  private readerTimer?: ReturnType<typeof setTimeout> | undefined

  /** Backing Deferred for `handle.result`. */
  private readonly resultDeferred = deferred<TOut>()

  /**
   * Optional hook the runtime installs to receive `clarify` / `cancel` /
   * `dispute` calls. The mock cascade walker registers a noop; the durable
   * adapter will register a real workflow signal dispatch.
   */
  onClarify?: (response: ClarificationResponse) => Promise<void>
  onCancel?: (reason?: string) => Promise<void>
  onDispute?: (reason: string) => Promise<void>
  /** Called when nobody read the events for {@link READER_WAIT_MS} while a question was open */
  onNoReader?: (requestId: string) => void

  constructor(id: string) {
    this.id = id
  }

  // ---- producer side (called by the runtime) -----------------------------

  /**
   * Push an event into every active subscription and (when terminal) settle
   * the result Deferred. Idempotent on terminal events: a second
   * `'delivered'` / `'failed'` after settlement is dropped.
   *
   * A question stays open until `clarify()` answers it or another event
   * follows. Until then, a stream that starts gets it first. Each reader of a question gets its own copy of the `output`.
   *
   * @throws If that `output` is not plain data
   */
  emit(event: InvocationEvent<TOut>): void {
    if (event.kind === 'state-changed') {
      this.state = event.state
    }

    this.closeQuestion()
    if (event.kind === 'clarification-needed') this.question = { event, taken: false }

    // All readers get copies of this one, because a getter can give something else each time
    const kept = this.copyPayload && event.kind === 'delivered' ? tryCopy(event.payload) : undefined
    const copyPayload = kept !== undefined
    if (kept && event.kind === 'delivered') event = { ...event, payload: kept.copy }

    // Fan out to every subscription.
    for (const sub of this.subs) {
      const waiter = sub.waiters.shift()
      if (waiter) {
        waiter({ value: this.take(forReader(event, copyPayload)), done: false })
      } else {
        sub.queue.push(forReader(event, copyPayload))
      }
    }

    this.watchForReader()

    // Settle the result Deferred on terminal events.
    if (event.kind === 'delivered') {
      this.resultDeferred.resolve(event.payload)
      this.closeAllSubscriptions()
    } else if (event.kind === 'failed') {
      const err = new Error(`invocation failed (${event.reason}): ${event.detail}`)
      ;(err as Error & { reason?: string }).reason = event.reason
      this.resultDeferred.reject(err)
      this.ended = true
      this.closeAllSubscriptions()
    } else if (event.kind === 'state-changed') {
      // The end for a consumer that attached after delivery. A failure ends with its own event.
      if (['ACCEPTED', 'REFUNDED', 'CLOSED'].includes(event.state)) {
        this.ended = true
        this.closeAllSubscriptions()
      } else if (event.state === 'DISPUTED') {
        this.ended = false
      }
    }
  }

  /** Mark every subscription `done`; resolves any pending `next()` waiters. */
  private closeAllSubscriptions(): void {
    for (const sub of this.subs) {
      sub.done = true
      while (sub.waiters.length > 0) {
        const w = sub.waiters.shift()!
        w({ value: undefined, done: true })
      }
    }
  }

  private closeQuestion(): void {
    this.question = undefined
    this.watchForReader()
  }

  /** Note that a reader gets this event */
  private take(event: InvocationEvent<TOut>): InvocationEvent<TOut> {
    if (
      event.kind === 'clarification-needed' &&
      event.request.id === this.question?.event.request.id
    ) {
      this.question.taken = true
      this.watchForReader()
    }
    return event
  }

  /** Run the timer exactly while a question is open that nobody got, and nobody reads */
  private watchForReader(): void {
    const { question } = this
    const waits =
      question && !question.taken && ![...this.subs].some((sub) => sub.reading && !sub.done)
    if (!waits) {
      clearTimeout(this.readerTimer)
      this.readerTimer = undefined
    } else {
      this.readerTimer ??= setTimeout(
        () => this.onNoReader?.(question.event.request.id),
        READER_WAIT_MS
      )
    }
  }

  // ---- consumer side (InvocationHandle surface) --------------------------

  get events(): AsyncIterable<InvocationEvent<TOut>> {
    return {
      [Symbol.asyncIterator]: () => this.createIterator(),
    }
  }

  get result(): Promise<TOut> {
    return this.resultDeferred.promise
  }

  async clarify(response: ClarificationResponse): Promise<void> {
    if (response.requestId === this.question?.event.request.id) this.closeQuestion()
    if (this.onClarify) await this.onClarify(response)
  }

  async cancel(reason?: string): Promise<void> {
    // The caller expects this rejection, and need not read `result`
    this.resultDeferred.promise.catch(() => {})
    if (this.onCancel) await this.onCancel(reason)
  }

  async dispute(reason: string): Promise<void> {
    if (this.onDispute) await this.onDispute(reason)
  }

  // ---- iterator factory --------------------------------------------------

  private createIterator(): AsyncIterator<InvocationEvent<TOut>> {
    const sub: Subscription<TOut> = {
      queue: this.question ? [forReader(this.question.event)] : [],
      waiters: [],
      done: this.ended,
      reading: false,
    }
    if (!sub.done) this.subs.add(sub)

    return {
      next: (): Promise<IteratorResult<InvocationEvent<TOut>>> => {
        if (!sub.reading) {
          sub.reading = true
          this.watchForReader()
        }
        if (sub.queue.length > 0) {
          const value = this.take(sub.queue.shift()!)
          return Promise.resolve({ value, done: false })
        }
        if (sub.done) {
          return Promise.resolve({ value: undefined, done: true })
        }
        return new Promise<IteratorResult<InvocationEvent<TOut>>>((resolve) => {
          sub.waiters.push(resolve)
        })
      },
      return: (): Promise<IteratorResult<InvocationEvent<TOut>>> => {
        // Iterator detach (consumer abandons): subscription-teardown only.
        // The underlying workflow KEEPS RUNNING per v3 §1 changelog.
        this.subs.delete(sub)
        sub.done = true
        sub.queue = []
        this.watchForReader()
        while (sub.waiters.length > 0) {
          const w = sub.waiters.shift()!
          w({ value: undefined, done: true })
        }
        return Promise.resolve({ value: undefined, done: true })
      },
    }
  }
}
