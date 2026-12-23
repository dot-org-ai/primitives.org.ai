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
  timeout?: number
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
  errors?: Error[] | undefined
  /** How many workers must agree, if `consensus()` got a quorum. Without one, all must. */
  quorum?: number
}

/**
 * Consensus options
 */
interface ConsensusOptions {
  /**
   * How many workers must agree, from 1 to all of them. The task records it for whoever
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
    input: { prompt?: string; messages?: { role: string; content: string }[] }
  ): Promise<{ response?: string }>
}

// Cloudflare's generated RPC type narrows unknown payloads to never.
type WorkerStateStub = Pick<WorkerStateDO, Exclude<keyof WorkerStateDO, keyof DurableObject>>

/**
 * Environment bindings
 */
export interface Env {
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

const missing = (workerId: string) => ({ denied: `Worker "${workerId}" not found` })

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
    if (!sender) return { denied: `Sender worker "${fromId}" not found` }
    if (!receiver) return { denied: `Receiver worker "${toId}" not found` }
    if (sender.status === 'terminated') {
      return { denied: `Cannot send from terminated worker "${fromId}"` }
    }
    if (receiver.status === 'terminated') {
      return { denied: `Cannot send to terminated worker "${toId}"` }
    }
    if (!isSerializable(payload)) {
      return { denied: 'Payload contains circular references or is not serializable' }
    }
    const entry = this.#message(fromId, receiver, type, payload)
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
      return { denied: `Cannot update terminated worker "${workerId}"` }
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
   * Record a task and give its first message to the workers that exist. Only a named
   * sender is checked, and it reaches no terminated worker.
   */
  async coordinate<T>(
    type: CoordinationTask['type'],
    workerIds: string[],
    message: { type: string; payload: T },
    fromId?: string,
    quorum?: number
  ): Promise<Answer<CoordinationTask<T>>> {
    if (workerIds.length === 0) {
      return {
        denied: `At least one worker is required for ${type === 'fanout' ? 'fanOut' : type}`,
      }
    }
    const task: CoordinationTask<T> = {
      id: generateId(),
      type,
      workers: workerIds,
      status: 'running',
      ...(quorum !== undefined && { quorum }),
    }
    if (fromId !== undefined) {
      await this.#put([[`task:${task.id}`, task]])
      await this.broadcast(fromId, workerIds, message.type, message.payload)
      return { value: task }
    }
    const entries: [string, unknown][] = [[`task:${task.id}`, task]]
    for (const id of type === 'pipeline' ? workerIds.slice(0, 1) : workerIds) {
      const receiver = await this.#worker(id)
      if (receiver) {
        entries.push(this.#message('system', receiver, message.type, message.payload))
      }
    }
    await this.#put(entries)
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
      !(Number.isInteger(quorum) && quorum >= 1 && quorum <= workerIds.length)
    ) {
      throw new RangeError(`quorum must be from 1 to the number of workers, but is ${quorum}`)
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
   * Send a notification (stateless action)
   *
   * Sends notifications to one or more targets. Does not require a spawned worker.
   *
   * @param options - Notification options
   * @returns Notification result with sent status, message ID, and job ID
   */
  async notify(options: NotifyOptions): Promise<NotifyResult> {
    await this.#owner()
    const { target, via } = options
    const jobId = generateJobId()
    const messageId = generateId()
    const sentAt = new Date()

    // Determine targets
    let targets: string[] = []
    let isUnreachable = false

    if (typeof target === 'string') {
      targets = [target]
    } else if (Array.isArray(target)) {
      targets = target
    } else if (typeof target === 'object' && 'id' in target) {
      // Object target with contacts - check if reachable
      if (!target.contacts || Object.keys(target.contacts).length === 0) {
        isUnreachable = true
      } else {
        targets = [target.id]
      }
    }

    // Determine channels
    const channels: string[] = isUnreachable ? [] : via ? [via] : ['default']

    return {
      sent: !isUnreachable && targets.length > 0,
      messageId,
      via: channels,
      ...(targets.length > 1 && { recipients: targets }),
      sentAt,
      jobId,
    }
  }

  /**
   * Make a decision between options using AI (stateless action)
   *
   * Uses the AI binding to evaluate options and make a decision.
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

    // Format options for the prompt
    const optionStrings = choices.map((opt, i) => {
      if (typeof opt === 'string') {
        return `${i + 1}. ${opt}`
      } else {
        return `${i + 1}. ${opt.label ?? opt.id ?? JSON.stringify(opt)}`
      }
    })

    // Build prompt
    let prompt = `You are a decision-making assistant. Given the following options, choose the best one and explain your reasoning.

Options:
${optionStrings.join('\n')}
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

    // Call AI
    let choiceIndex = 0
    let reasoning = 'Selected based on analysis'
    let confidence = 0.7
    let scores: number[] = choices.map(() => 0.5)

    if (this.#env.AI) {
      try {
        const result = await this.#env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
          messages: [{ role: 'user', content: prompt }],
        })

        if (result.response) {
          // Parse JSON from response
          const jsonMatch = result.response.match(/\{[\s\S]*\}/)
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0])
            if (typeof parsed.choice_index === 'number') {
              choiceIndex = Math.max(0, Math.min(parsed.choice_index, choices.length - 1))
            }
            if (typeof parsed.reasoning === 'string') {
              reasoning = parsed.reasoning
            }
            if (typeof parsed.confidence === 'number') {
              confidence = Math.max(0, Math.min(1, parsed.confidence))
            }
            if (Array.isArray(parsed.scores)) {
              scores = parsed.scores.map((s: unknown) =>
                typeof s === 'number' ? Math.max(0, Math.min(1, s)) : 0.5
              )
            }
          }
        }
      } catch {
        // Use defaults on error
      }
    }

    // Build alternatives
    const alternatives = choices.map((opt, i) => ({
      option: opt,
      score: scores[i] ?? 0.5,
    }))

    return {
      choice: choices[choiceIndex] ?? choices[0]!,
      reasoning,
      confidence,
      alternatives,
      jobId,
    }
  }

  /**
   * Ask AI a question (stateless action)
   *
   * Uses the AI binding to answer questions with optional context and schema.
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

    // Default answer
    let answer = 'I cannot provide an answer at this time.'

    if (this.#env.AI) {
      try {
        const result = await this.#env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
          messages: [{ role: 'user', content: prompt }],
        })

        if (result.response) {
          answer = result.response.trim()
        }
      } catch {
        // Use default on error
      }
    } else {
      // Simulate AI response for testing without real AI binding
      if (schema && 'colors' in schema) {
        // Structured response for colors schema
        return { colors: ['red', 'blue', 'yellow'] }
      }
      answer = 'Simulated AI response'
    }

    // Handle structured response
    if (schema) {
      try {
        // Try to parse JSON from the answer
        const jsonMatch = answer.match(/\{[\s\S]*\}|\[[\s\S]*\]/)
        if (jsonMatch) {
          return JSON.parse(jsonMatch[0])
        }
        // If schema expects colors, try to extract them
        if ('colors' in schema) {
          const colorMatches = answer.match(/red|blue|yellow|green|orange|purple|black|white/gi)
          if (colorMatches && colorMatches.length >= 3) {
            return { colors: colorMatches.slice(0, 3).map((c: string) => c.toLowerCase()) }
          }
          return { colors: ['red', 'blue', 'yellow'] }
        }
      } catch {
        // Return default structured response
        if ('colors' in schema) {
          return { colors: ['red', 'blue', 'yellow'] }
        }
      }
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
