/**
 * Worker Export - WorkerEntrypoint for RPC access to Digital Workers
 *
 * Exposes worker lifecycle management, messaging, and coordination via Cloudflare RPC.
 * Each scope keeps its workers, messages and tasks in its own WorkerStateDO.
 *
 * @example
 * ```typescript
 * // wrangler.jsonc
 * {
 *   "services": [
 *     { "binding": "DIGITAL_WORKERS", "service": "digital-workers" }
 *   ]
 * }
 *
 * // worker.ts - consuming service
 * export default {
 *   async fetch(request: Request, env: Env) {
 *     const service = env.DIGITAL_WORKERS.open()
 *     const worker = await service.spawn({ name: 'my-worker' })
 *     return Response.json(worker)
 *   }
 * }
 * ```
 *
 * @packageDocumentation
 */

/// <reference types="@cloudflare/workers-types" />

import {
  answerText,
  isCutOff,
  outputLimit,
  requestFailed,
  workersAIModel,
  type WorkersAIVariables,
} from '@org.ai/types/workers-ai'
import { DurableObject, WorkerEntrypoint, RpcTarget } from 'cloudflare:workers'
import { ascendingDates } from 'digital-objects/creation-times'
import {
  accepted,
  bindOwner,
  putAll,
  type Answer,
  type Scope,
  type ScopeGrant,
  type ScopeOwners,
} from 'digital-objects/scope'
import { fits, isDeeperThan } from './answer-schema.js'
import { numbered } from './options.js'
import type { WorkerType } from './types.js'

export type { Scope, ScopeGrant } from 'digital-objects/scope'

// =============================================================================
// Types
// =============================================================================

/**
 * Worker instance status
 */
type WorkerInstanceStatus = 'spawning' | 'running' | 'paused' | 'terminated' | 'error'

/**
 * Worker instance state
 */
interface WorkerInstance {
  id: string
  name: string
  status: WorkerInstanceStatus
  type: WorkerType
  tier?: string | undefined
  createdAt: Date
  updatedAt: Date
  metadata?: Record<string, unknown> | undefined
}

/**
 * Message sent between workers
 */
interface WorkerMessage<T = unknown> {
  id: string
  from: string
  to: string
  type: string
  payload: T
  timestamp: Date
  acknowledged?: boolean
}

/**
 * Worker spawn options
 */
interface SpawnOptions {
  name?: string
  type?: WorkerType
  tier?: string
  metadata?: Record<string, unknown>
}

/**
 * Receive options
 */
interface ReceiveOptions {
  type?: string
  limit?: number
  acknowledged?: boolean
}

/**
 * List options
 */
interface ListOptions {
  status?: WorkerInstanceStatus
  type?: WorkerType
  tier?: string
  limit?: number
  includeTerminated?: boolean
}

/**
 * Set state options
 */
interface SetStateOptions {
  metadata?: Record<string, unknown>
}

/**
 * Broadcast result
 */
interface BroadcastResult {
  workerId: string
  success: boolean
  messageId?: string | undefined
  error?: string | undefined
}

/**
 * Coordination task
 */
interface CoordinationTask<T = unknown> {
  id: string
  type: 'fanout' | 'pipeline' | 'race' | 'consensus'
  workers: string[]
  status: 'pending' | 'running' | 'completed' | 'failed'
  result?: T | undefined
  /** Set when the task starts: why some of its workers did not get it */
  errors?: Error[] | undefined
  /** How many workers must agree, if `consensus()` got a quorum. Without one, all must. */
  quorum?: number
}

/**
 * Consensus options
 */
interface ConsensusOptions {
  /**
   * How many different workers must agree, from 1 to all of them. The task records it for whoever
   * counts the votes, because the service does not count them.
   */
  quorum?: number
}

/**
 * Notification target
 */
type NotificationTarget = string | string[] | { id: string; contacts: Record<string, unknown> }

/**
 * Notification options
 */
interface NotifyOptions {
  target: NotificationTarget
  message: string
  via?: string
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  metadata?: Record<string, unknown>
}

/**
 * Notification result
 */
interface NotifyResult {
  sent: boolean
  messageId: string
  via: string[]
  recipients?: string[]
  sentAt: Date
  jobId: string
}

/**
 * Decide options
 */
interface DecideOptions {
  options: (string | { id?: string; label?: string; [key: string]: unknown })[]
  context?: string
  criteria?: string[]
}

/**
 * Decision result
 */
interface DecisionResult {
  choice: string | { id?: string; label?: string; [key: string]: unknown }
  reasoning: string
  confidence: number
  alternatives?: {
    option: string | { id?: string; label?: string; [key: string]: unknown }
    score: number
  }[]
  jobId: string
}

/** The JSON that a text is, or the object or array in it. `undefined` if there is none. */
function parseJson(text: string): unknown {
  const parts = ['{}', '[]']
    .map((signs) => ({ start: text.indexOf(signs[0]!), end: text.lastIndexOf(signs[1]!) + 1 }))
    .filter(({ start, end }) => start >= 0 && end > start)
    .sort((one, other) => one.start - other.start)
  for (const json of [text, parts[0] && text.slice(parts[0].start, parts[0].end)]) {
    try {
      if (json !== undefined) return JSON.parse(json)
    } catch {
      // Try the next one
    }
  }
  return undefined
}

/**
 * Ask AI options
 */
interface AskAIOptions {
  context?: Record<string, unknown>
  schema?: Record<string, unknown>
  track?: boolean
}

/**
 * Cloudflare Workers AI interface
 */
interface AIBinding {
  run(
    model: string,
    input: {
      prompt?: string
      messages?: { role: string; content: string }[]
      max_tokens?: number
    }
  ): Promise<unknown>
}

// Cloudflare's generated RPC type narrows unknown payloads to never.
type WorkerStateStub = Pick<WorkerStateDO, Exclude<keyof WorkerStateDO, keyof DurableObject>>

/**
 * Environment bindings
 */
export interface Env extends WorkersAIVariables {
  AI?: AIBinding | undefined
  WORKER_STATE: ScopeOwners<WorkerStateStub>
  /** The scope that DigitalWorkersService serves. It refuses connections when this is absent. */
  WORKER_SCOPE?: Scope
}

/**
 * Generate a unique ID
 */
function generateId(): string {
  return crypto.randomUUID()
}

/**
 * Check if a JSON payload is serializable (no circular references)
 */
function isSerializable(obj: unknown): boolean {
  try {
    JSON.stringify(obj)
    return true
  } catch {
    return false
  }
}

// =============================================================================
// WorkerStateDO
// =============================================================================

/** How an error names a worker: with the start of its id, because a caller may send any text as one */
const named = (id: string) => `"${id.length > 60 ? `${id.slice(0, 60)}…` : id}"`

const missing = (workerId: string) => ({ denied: `Worker ${named(workerId)} not found` })

const cannotSend = { denied: 'Payload contains circular references or is not serializable' }

/** Why a worker gets no message, or undefined if it gets it */
function unreachable(id: string, receiver: WorkerInstance | undefined): string | undefined {
  if (!receiver) return `Receiver worker ${named(id)} not found`
  return receiver.status === 'terminated'
    ? `Cannot send to terminated worker ${named(id)}`
    : undefined
}

/** How many of the workers that a task does not reach the refusal names */
const NAMED_IN_REFUSAL = 5

function firstReasons(errors: Error[]): string {
  const reasons = errors.slice(0, NAMED_IN_REFUSAL).map(({ message }) => message)
  const more = errors.length - reasons.length
  return [...reasons, ...(more > 0 ? [`and ${more} more`] : [])].join('; ')
}

/**
 * Durable Object that owns every worker, message and coordination task in one scope.
 *
 * The host selects the instance, so nothing here accepts or reports a scope.
 * Everything is read from storage, whose operations hold the input gate, so each
 * check and its write happen in one owner turn.
 */
export class WorkerStateDO extends DurableObject<Env> {
  /** Never repeats, so that dates also give the order of creation */
  readonly #now = ascendingDates()

  #worker(id: string): Promise<WorkerInstance | undefined> {
    return this.ctx.storage.get(`worker:${id}`)
  }

  #put(entries: [string, unknown][]): Promise<void> {
    return putAll(this.ctx.storage, entries)
  }

  #message<T>(
    from: string,
    receiver: WorkerInstance,
    type: string,
    payload: T
  ): [string, WorkerMessage<T>] {
    const message: WorkerMessage<T> = {
      id: generateId(),
      from,
      to: receiver.id,
      type,
      payload,
      timestamp: this.#now(),
      acknowledged: receiver.status === 'running',
    }
    return [`message:${receiver.id}:${message.id}`, message]
  }

  async spawn(options: SpawnOptions = {}): Promise<WorkerInstance> {
    const id = generateId()
    const now = this.#now()
    const worker: WorkerInstance = {
      id,
      name: options.name ?? `worker-${id.slice(0, 8)}`,
      status: 'running',
      type: options.type ?? 'agent',
      tier: options.tier,
      createdAt: now,
      updatedAt: now,
      metadata: options.metadata,
    }
    await this.#put([[`worker:${id}`, worker]])
    return worker
  }

  /** Returns false for a worker that does not exist or is terminated. */
  async setStatus(id: string, status: 'running' | 'paused' | 'terminated'): Promise<boolean> {
    const worker = await this.#worker(id)
    if (!worker || worker.status === 'terminated') return false
    await this.#put([[`worker:${id}`, { ...worker, status, updatedAt: this.#now() }]])
    return true
  }

  async send<T>(
    fromId: string,
    toId: string,
    type: string,
    payload: T
  ): Promise<Answer<WorkerMessage<T>>> {
    const sender = await this.#worker(fromId)
    const receiver = await this.#worker(toId)
    if (!sender) return { denied: `Sender worker ${named(fromId)} not found` }
    if (sender.status === 'terminated') {
      return { denied: `Cannot send from terminated worker ${named(fromId)}` }
    }
    const reason = unreachable(toId, receiver)
    if (reason) return { denied: reason }
    if (!isSerializable(payload)) return cannotSend
    const entry = this.#message(fromId, receiver!, type, payload)
    await this.#put([entry])
    return { value: entry[1] }
  }

  async receive<T>(
    workerId: string,
    options: ReceiveOptions = {}
  ): Promise<Answer<WorkerMessage<T>[]>> {
    if (!(await this.#worker(workerId))) return missing(workerId)
    const { type, acknowledged, limit } = options
    const stored = await this.ctx.storage.list<WorkerMessage<T>>({ prefix: `message:${workerId}:` })
    let messages = [...stored.values()].sort((a, b) => Number(a.timestamp) - Number(b.timestamp))
    if (type) messages = messages.filter((m) => m.type === type)
    if (acknowledged !== undefined) {
      messages = messages.filter((m) => m.acknowledged === acknowledged)
    }
    return { value: limit !== undefined && limit > 0 ? messages.slice(0, limit) : messages }
  }

  async acknowledge(workerId: string, messageId: string): Promise<Answer<boolean>> {
    if (!(await this.#worker(workerId))) return missing(workerId)
    const key = `message:${workerId}:${messageId}`
    const message = await this.ctx.storage.get<WorkerMessage>(key)
    if (!message) return { value: false }
    await this.#put([[key, { ...message, acknowledged: true }]])
    return { value: true }
  }

  async broadcast<T>(
    fromId: string,
    toIds: string[],
    type: string,
    payload: T
  ): Promise<BroadcastResult[]> {
    const results: BroadcastResult[] = []
    for (const workerId of toIds) {
      const answer = await this.send(fromId, workerId, type, payload)
      results.push(
        'denied' in answer
          ? { workerId, success: false, error: answer.denied }
          : { workerId, success: true, messageId: answer.value.id }
      )
    }
    return results
  }

  async getState(workerId: string): Promise<Answer<WorkerInstance | null>> {
    if (!workerId) return { denied: 'Worker ID is required' }
    return { value: (await this.#worker(workerId)) ?? null }
  }

  async setState(workerId: string, options: SetStateOptions): Promise<Answer<void>> {
    const worker = await this.#worker(workerId)
    if (!worker) return missing(workerId)
    if (worker.status === 'terminated') {
      return { denied: `Cannot update terminated worker ${named(workerId)}` }
    }
    const updated: WorkerInstance = {
      ...worker,
      ...(options.metadata && { metadata: { ...worker.metadata, ...options.metadata } }),
      // Always later than before
      updatedAt: new Date(Math.max(Number(this.#now()), Number(worker.updatedAt) + 1)),
    }
    await this.#put([[`worker:${workerId}`, updated]])
    return { value: undefined }
  }

  async list(options: ListOptions = {}): Promise<WorkerInstance[]> {
    const { status, type, tier, limit, includeTerminated } = options
    const stored = await this.ctx.storage.list<WorkerInstance>({ prefix: 'worker:' })
    const workers = [...stored.values()]
      .sort((a, b) => Number(a.createdAt) - Number(b.createdAt))
      .filter(
        (w) =>
          (includeTerminated || w.status !== 'terminated') &&
          (!status || w.status === status) &&
          (!type || w.type === type) &&
          (!tier || w.tier === tier)
      )
    return limit !== undefined && limit > 0 ? workers.slice(0, limit) : workers
  }

  /**
   * Record a task and give its first message to the workers that exist and are not terminated. The
   * `errors` of the task name the others. A worker that is named twice counts once, except in a
   * pipeline, where each name is a step.
   *
   * A task that nobody can complete is refused, and then nothing is recorded or sent: one that
   * reaches no worker, a pipeline without all of its workers, or a consensus without enough of them.
   */
  async coordinate<T>(
    type: CoordinationTask['type'],
    ids: string[],
    message: { type: string; payload: T },
    fromId?: string,
    quorum?: number
  ): Promise<Answer<CoordinationTask<T>>> {
    const workerIds = type === 'pipeline' ? ids : [...new Set(ids)]
    if (workerIds.length === 0) {
      return {
        denied: `At least one worker is required for ${type === 'fanout' ? 'fanOut' : type}`,
      }
    }
    if (!isSerializable(message.payload)) return cannotSend
    if (fromId !== undefined) {
      const sender = await this.#worker(fromId)
      if (!sender) return { denied: `Sender worker ${named(fromId)} not found` }
      if (sender.status === 'terminated') {
        return { denied: `Cannot send from terminated worker ${named(fromId)}` }
      }
    }

    const receivers: WorkerInstance[] = []
    const errors: Error[] = []
    for (const id of workerIds) {
      const receiver = await this.#worker(id)
      const reason = unreachable(id, receiver)
      if (receiver && !reason) receivers.push(receiver)
      else errors.push(new Error(reason))
    }
    if (receivers.length === 0) {
      return { denied: `The task reached no worker: ${firstReasons(errors)}` }
    }
    const needed = { fanout: 1, race: 1, pipeline: workerIds.length, consensus: quorum }[type]
    const required = needed ?? workerIds.length
    if (receivers.length < required) {
      return {
        denied: `The ${type} needs ${required} workers, but reaches only ${
          receivers.length
        }: ${firstReasons(errors)}`,
      }
    }

    const task: CoordinationTask<T> = {
      id: generateId(),
      type,
      workers: workerIds,
      status: 'running',
      ...(quorum !== undefined && { quorum }),
      ...(errors.length > 0 && { errors }),
    }
    await this.#put([
      [`task:${task.id}`, task],
      ...(type === 'pipeline' ? receivers.slice(0, 1) : receivers).map((receiver) =>
        this.#message(fromId ?? 'system', receiver, message.type, message.payload)
      ),
    ])
    return { value: task }
  }

  async getTaskStatus<T>(taskId: string): Promise<CoordinationTask<T> | null> {
    return (await this.ctx.storage.get<CoordinationTask<T>>(`task:${taskId}`)) ?? null
  }
}

// =============================================================================
// DigitalWorkersServiceCore (RpcTarget)
// =============================================================================

/** Generate a job ID for tracking */
const generateJobId = () => `job_${generateId()}`

/**
 * Core digital workers service - extends RpcTarget for RPC communication
 *
 * Provides worker lifecycle management, messaging, and coordination.
 *
 * The host supplies a grant from configuration or an authenticated session.
 * The scope stays fixed for the connection and access is checked on every call.
 */
export class DigitalWorkersServiceCore extends RpcTarget {
  readonly #env: Env
  readonly #owner: () => Promise<WorkerStateStub>

  constructor(env: Env, grant: ScopeGrant) {
    super()
    this.#env = env
    this.#owner = bindOwner(env.WORKER_STATE, grant, 'WORKER_STATE to WorkerStateDO')
  }

  // ===========================================================================
  // Worker Lifecycle Management
  // ===========================================================================

  /** Spawn a new worker instance */
  async spawn(options: SpawnOptions = {}): Promise<WorkerInstance> {
    return (await this.#owner()).spawn(options)
  }

  /** Terminate a worker */
  async terminate(workerId: string): Promise<boolean> {
    return (await this.#owner()).setStatus(workerId, 'terminated')
  }

  /** Pause a worker */
  async pause(workerId: string): Promise<boolean> {
    return (await this.#owner()).setStatus(workerId, 'paused')
  }

  /** Resume a paused worker */
  async resume(workerId: string): Promise<boolean> {
    return (await this.#owner()).setStatus(workerId, 'running')
  }

  // ===========================================================================
  // Worker Communication / Messaging
  // ===========================================================================

  /** Send a message from one worker to another */
  async send<T = unknown>(
    fromId: string,
    toId: string,
    type: string,
    payload: T
  ): Promise<WorkerMessage<T>> {
    return accepted(await (await this.#owner()).send(fromId, toId, type, payload))
  }

  /** Receive messages for a worker */
  async receive<T = unknown>(
    workerId: string,
    options: ReceiveOptions = {}
  ): Promise<WorkerMessage<T>[]> {
    return accepted(await (await this.#owner()).receive<T>(workerId, options))
  }

  /** Acknowledge a message */
  async acknowledge(workerId: string, messageId: string): Promise<boolean> {
    return accepted(await (await this.#owner()).acknowledge(workerId, messageId))
  }

  /** Broadcast a message to multiple workers */
  async broadcast<T = unknown>(
    fromId: string,
    toIds: string[],
    type: string,
    payload: T
  ): Promise<BroadcastResult[]> {
    return (await this.#owner()).broadcast(fromId, toIds, type, payload)
  }

  // ===========================================================================
  // Worker State Management
  // ===========================================================================

  /** Get worker state */
  async getState(workerId: string): Promise<WorkerInstance | null> {
    return accepted(await (await this.#owner()).getState(workerId))
  }

  /** Set worker state (update metadata) */
  async setState(workerId: string, options: SetStateOptions): Promise<void> {
    accepted(await (await this.#owner()).setState(workerId, options))
  }

  /** List workers with optional filtering */
  async list(options: ListOptions = {}): Promise<WorkerInstance[]> {
    return (await this.#owner()).list(options)
  }

  // ===========================================================================
  // Worker Coordination Patterns
  // ===========================================================================

  /** Fan out work to multiple workers (parallel execution) */
  async fanOut<T = unknown>(
    coordinatorId: string,
    workerIds: string[],
    type: string,
    payload: T
  ): Promise<CoordinationTask<T>> {
    const owner = await this.#owner()
    return accepted(await owner.coordinate('fanout', workerIds, { type, payload }, coordinatorId))
  }

  /** Create a sequential processing pipeline */
  async pipeline<T = unknown>(
    workerIds: string[],
    type: string,
    payload: T
  ): Promise<CoordinationTask<T>> {
    const owner = await this.#owner()
    return accepted(await owner.coordinate('pipeline', workerIds, { type, payload }))
  }

  /** Create a race (first to complete wins) */
  async race<T = unknown>(
    workerIds: string[],
    type: string,
    payload: T
  ): Promise<CoordinationTask<T>> {
    const owner = await this.#owner()
    return accepted(await owner.coordinate('race', workerIds, { type, payload }))
  }

  /** Create a consensus task (all must agree, or as many as the quorum says) */
  async consensus<T = unknown>(
    workerIds: string[],
    type: string,
    payload: T,
    options: ConsensusOptions = {}
  ): Promise<CoordinationTask<T>> {
    const owner = await this.#owner()
    const { quorum } = options
    if (
      quorum !== undefined &&
      !(Number.isInteger(quorum) && quorum >= 1 && quorum <= new Set(workerIds).size)
    ) {
      throw new RangeError(
        `quorum must be from 1 to the number of different workers, but is ${quorum}`
      )
    }
    const message = { type, payload }
    return accepted(await owner.coordinate('consensus', workerIds, message, undefined, quorum))
  }

  /** Get coordination task status */
  async getTaskStatus<T = unknown>(taskId: string): Promise<CoordinationTask<T> | null> {
    return (await this.#owner()).getTaskStatus<T>(taskId)
  }

  // ===========================================================================
  // Stateless Actions
  // ===========================================================================

  // These store nothing. Asking for the owner still checks that access holds.

  /**
   * Not supported: always rejects, because this service has no transports to send with.
   *
   * Call `notify()` of `digital-workers` with your transports instead.
   */
  async notify(_options: NotifyOptions): Promise<NotifyResult> {
    await this.#owner()
    throw new Error(
      'notify() is not supported by the worker service, which has no transports. Nothing was sent. Call notify() of digital-workers with your transports instead.'
    )
  }

  /**
   * Make a decision between options using AI (stateless action)
   *
   * Uses the AI binding to evaluate options and make a decision. Throws when there is no
   * binding, or when the AI fails or gives no valid decision.
   * Does not require a spawned worker.
   *
   * @param options - Decision options including choices and context
   * @returns Decision result with choice, reasoning, confidence, and job ID
   */
  async decide(options: DecideOptions): Promise<DecisionResult> {
    await this.#owner()
    const { options: choices, context, criteria } = options
    const jobId = generateJobId()

    // Validate options
    if (!choices || choices.length < 2) {
      throw new Error('At least two options are required for a decision')
    }

    const labels = choices.map((opt) =>
      typeof opt === 'string' ? opt : opt.label ?? opt.id ?? opt
    )

    // Build prompt
    let prompt = `You are a decision-making assistant. Given the following options, choose the best one and explain your reasoning.

Options:
${numbered(labels)}
`

    if (context) {
      prompt += `\nContext: ${context}\n`
    }

    if (criteria && criteria.length > 0) {
      prompt += `\nEvaluation criteria: ${criteria.join(', ')}\n`
    }

    prompt += `
Please respond in the following JSON format:
{
  "choice_index": <number 0-based index of chosen option>,
  "reasoning": "<string explaining the decision>",
  "confidence": <number between 0 and 1>,
  "scores": [<list of scores 0-1 for each option>]
}

Respond only with valid JSON.`

    const reply = parseJson(await this.#askModel('decide()', prompt)) as
      | {
          choice_index?: unknown
          reasoning?: unknown
          confidence?: unknown
          scores?: unknown
        }
      | null
      | undefined
    const index = reply?.choice_index
    const choice = typeof index === 'number' ? choices[index] : undefined
    if (
      choice === undefined ||
      typeof reply?.reasoning !== 'string' ||
      typeof reply.confidence !== 'number'
    ) {
      throw new Error('decide() failed: the AI gave no valid decision')
    }

    // A score that the AI did not give is left out
    const scores: unknown[] = Array.isArray(reply.scores) ? reply.scores : []
    const alternatives = choices.flatMap((option, i) => {
      const score = scores[i]
      return typeof score === 'number' ? [{ option, score: Math.max(0, Math.min(1, score)) }] : []
    })

    return {
      choice,
      reasoning: reply.reasoning,
      confidence: Math.max(0, Math.min(1, reply.confidence)),
      ...(alternatives.length > 0 && { alternatives }),
      jobId,
    }
  }

  /** The text that the AI binding answers. Throws if there is none, never a made-up one. */
  async #askModel(method: string, prompt: string): Promise<string> {
    const { AI } = this.#env
    if (!AI) throw new Error(`${method} failed: the worker has no AI binding named AI`)
    const { model, contextWindow } = workersAIModel(this.#env)
    const max_tokens = outputLimit(prompt, contextWindow)
    let answer: unknown
    try {
      const messages = [{ role: 'user', content: prompt }]
      answer = await AI.run(model, { messages, max_tokens })
    } catch (error) {
      const reason = requestFailed(model, error)
      throw new Error(`${method} failed: the AI failed: ${reason}`, { cause: error })
    }
    if (isCutOff(answer, max_tokens, contextWindow)) {
      throw new Error(`${method} failed: the answer of the AI was too long and was cut off`)
    }
    const text = answerText(answer).trim()
    if (!text) throw new Error(`${method} failed: the AI gave no answer`)
    return text
  }

  /**
   * Ask AI a question (stateless action)
   *
   * Uses the AI binding to answer questions with optional context and schema. Throws when
   * there is no binding, or when the AI fails or its answer does not fit the schema.
   * Does not require a spawned worker.
   *
   * @param question - The question to ask
   * @param options - Optional context, schema, or tracking options
   * @returns Answer string, structured response (if schema provided), or tracked response object
   */
  async askAI(
    question: string,
    options: AskAIOptions = {}
  ): Promise<string | Record<string, unknown> | { answer: string; jobId: string }> {
    await this.#owner()
    const { context, schema, track } = options
    const jobId = generateJobId()

    // Validate question
    if (!question || question.trim() === '') {
      throw new Error('Question is required')
    }

    // Build prompt
    let prompt = question

    if (context) {
      prompt = `Context information:
${JSON.stringify(context, null, 2)}

Question: ${question}`
    }

    if (schema) {
      prompt += `

Please respond in JSON format matching this schema:
${JSON.stringify(schema, null, 2)}

Respond only with valid JSON.`
    }

    const answer = await this.#askModel('askAI()', prompt)

    if (schema) {
      const value = parseJson(answer)
      if (value === undefined) throw new Error('askAI() failed: the AI gave no valid JSON')
      if (isDeeperThan(500, value)) {
        throw new Error('askAI() failed: the answer of the AI is nested too deeply')
      }
      if (!fits(value, schema)) {
        throw new Error('askAI() failed: the answer of the AI does not fit the schema')
      }
      return value as Record<string, unknown>
    }

    // Handle tracking
    if (track) {
      return { answer, jobId }
    }

    return answer
  }
}

// =============================================================================
// DigitalWorkersService (WorkerEntrypoint)
// =============================================================================

/**
 * Digital Workers Service - WorkerEntrypoint for RPC access
 *
 * Provides `open()` method that returns an RpcTarget service
 * with all worker management methods. It serves the single scope in the
 * WORKER_SCOPE variable. A host with several tenants authenticates each caller and
 * constructs DigitalWorkersServiceCore with that caller's grant.
 *
 * @example
 * ```typescript
 * // In consuming worker
 * const workers = env.DIGITAL_WORKERS.open()
 * const worker = await workers.spawn({ name: 'my-agent' })
 * await workers.send(worker.id, otherWorkerId, 'task', { data: 'hello' })
 * ```
 */
export class DigitalWorkersService extends WorkerEntrypoint<Env> {
  /**
   * Open the digital workers service.
   * Takes no arguments. A caller must not be able to choose a scope.
   *
   * @returns DigitalWorkersServiceCore instance for RPC calls
   */
  open(): DigitalWorkersServiceCore {
    const scope = this.env.WORKER_SCOPE
    if (!scope) throw new Error('missing_scope: set the WORKER_SCOPE variable')
    return new DigitalWorkersServiceCore(this.env, { scope })
  }

  /**
   * Alias of {@link open} for code that holds a direct instance of this class.
   *
   * @deprecated Use `open()`. This works only on a direct instance: on a service
   * binding `connect` is the built-in method that opens a TCP socket, so the call
   * never reaches this class.
   */
  connect(): DigitalWorkersServiceCore {
    return this.open()
  }
}

/**
 * Default export for Cloudflare Workers
 */
export default DigitalWorkersService
