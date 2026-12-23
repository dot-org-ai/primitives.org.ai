/**
 * Budget Tracking and Request Tracing for AI Functions
 *
 * Provides:
 * - Token counting and estimation
 * - Cost tracking by model
 * - Budget limits with alerts
 * - Request ID generation and tracing
 * - User/tenant context isolation
 *
 * @packageDocumentation
 */

import { randomUUID } from 'crypto'
import { getLogger } from './logger.js'
import { findModelPricing } from './model-pricing.js'

// ============================================================================
// Types
// ============================================================================

/** Token usage for a single request. Not a sum: the price can depend on the length of the prompt. */
export interface TokenUsage {
  /** All tokens of the prompt, those from a cache too */
  inputTokens: number
  outputTokens: number
  model?: string
  /**
   * The dollars that the provider charged, such as from `reportedCost()`. They count instead of any price, also
   * instead of `customPricing`. Only a positive amount counts.
   */
  reportedCost?: number | undefined
}

/** Model pricing per million tokens */
export interface ModelPricing {
  inputPricePerMillion: number
  outputPricePerMillion: number
  /** The prices of a whole request whose prompt is longer. The highest limit that it exceeds counts. */
  longPrompts?: LongPromptPricing[]
  /** The model whose price this is, if `findModelPricing` got only a part of a name, such as `gpt-6` */
  assumedModel?: string
}

/**
 * The prices of a request with a prompt of more than `aboveTokens`, tokens from a cache included. For a
 * price from 200,000 tokens on, that is 199,999.
 */
export interface LongPromptPricing {
  aboveTokens: number
  inputPricePerMillion: number
  outputPricePerMillion: number
}

/** Budget configuration */
export interface BudgetConfig {
  /** Maximum total tokens allowed */
  maxTokens?: number
  /** Maximum cost in USD */
  maxCost?: number
  /** Alert thresholds as fractions (e.g., [0.5, 0.8, 1.0]) */
  alertThresholds?: number[]
  /** Callback when threshold is reached */
  onAlert?: (alert: BudgetAlert) => void
  /** Prices by exact model name, before those of `findModelPricing`. Unknown models cost $1/$3, with a warning. */
  customPricing?: Record<string, ModelPricing>
  /** Maximum number of requests to keep in history */
  maxRequestHistory?: number
}

/** Budget alert payload */
export interface BudgetAlert {
  threshold: number
  currentUsage: number
  limit: number
  type: 'tokens' | 'cost'
}

/** Check budget options */
export interface CheckBudgetOptions {
  estimatedTokens?: number
  model?: string
}

/** Remaining budget info */
export interface RemainingBudget {
  tokens?: number
  cost?: number
}

/** Request info for tracking */
export interface RequestInfo {
  requestId: string
  model: string
  startTime: number
  endTime: number
  inputTokens: number
  outputTokens: number
  /** See `TokenUsage` */
  reportedCost?: number | undefined
  duration?: number
}

/** Stored request with computed duration */
interface StoredRequest extends RequestInfo {
  duration: number
}

/** Budget snapshot for export/import */
export interface BudgetSnapshot {
  totalInputTokens: number
  totalOutputTokens: number
  totalCost: number
  usageByModel: Record<string, { inputTokens: number; outputTokens: number; cost: number }>
  triggeredThresholds: number[]
}

/** Request context options */
export interface RequestContextOptions {
  requestId?: string
  userId?: string
  tenantId?: string
  parentRequestId?: string
  metadata?: Record<string, unknown>
}

/** Request context with tracing */
export interface IRequestContext {
  requestId: string
  userId?: string
  tenantId?: string
  parentRequestId?: string
  depth: number
  metadata?: Record<string, unknown>
  createChild(options?: Partial<RequestContextOptions>): IRequestContext
  toTraceHeaders(): Record<string, string>
  toTraceparent(): string
}

/** The price of a model that neither the caller nor the catalog knows. */
const DEFAULT_PRICING: ModelPricing = { inputPricePerMillion: 1, outputPricePerMillion: 3 }

/** The name of the usage of requests that name no model */
const NO_MODEL = 'default'

const unknownModels = new Set<string>()

function warnUnknownModel(model: string, assumed?: ModelPricing): void {
  if (model === NO_MODEL || unknownModels.has(model)) return
  unknownModels.add(model)
  const { inputPricePerMillion, outputPricePerMillion } = assumed ?? DEFAULT_PRICING
  const dollars = (price: number) => Number(price.toPrecision(6)) // not 0.39999999999999997
  const what = assumed ? `the price of ${assumed.assumedModel},` : 'the default of'
  getLogger().warn(
    `The price of the model "${model}" is unknown, so budgets count ${what} ` +
      `$${dollars(inputPricePerMillion)} per million input tokens and $${dollars(
        outputPricePerMillion
      )} per million ` +
      'output tokens. A maxCost may not stop it in time. Set its price in customPricing.'
  )
}

// ============================================================================
// Token Counter
// ============================================================================

/** Message format for token counting */
interface Message {
  role: string
  content: string
}

/**
 * Token counter for estimating token usage
 *
 * Uses a simple character-based estimation that works across models.
 * For production, consider integrating tiktoken for more accurate counts.
 */
export class TokenCounter {
  /** Average characters per token (rough estimate) */
  private readonly charsPerToken = 4

  /** Overhead tokens per message for formatting */
  private readonly messageOverhead = 4

  /**
   * Estimate tokens for a text string
   */
  estimateTokens(text: string, _model?: string): number {
    if (!text) return 0

    // Count characters
    const charCount = text.length

    // Rough estimate: ~4 chars per token for English
    // Unicode characters may use more tokens
    const unicodeChars = Array.from(text).filter((char) => char.charCodeAt(0) > 127).length
    const asciiChars = charCount - unicodeChars

    // ASCII chars: ~4 per token, Unicode: ~2 per token (rough)
    const asciiTokens = Math.ceil(asciiChars / this.charsPerToken)
    const unicodeTokens = Math.ceil(unicodeChars / 2)

    return asciiTokens + unicodeTokens
  }

  /**
   * Count tokens in a message array including formatting overhead
   */
  countMessageTokens(messages: Message[], model?: string): number {
    let total = 0

    for (const message of messages) {
      // Content tokens
      total += this.estimateTokens(message.content, model)
      // Role tokens (user, assistant, system)
      total += this.estimateTokens(message.role, model)
      // Message formatting overhead
      total += this.messageOverhead
    }

    return total
  }
}

// ============================================================================
// Budget Exceeded Error
// ============================================================================

/**
 * Error thrown when budget is exceeded
 */
export class BudgetExceededError extends Error {
  constructor(
    message: string,
    public readonly type: 'tokens' | 'cost',
    public readonly limit: number,
    public readonly current: number,
    public readonly requested?: number
  ) {
    super(message)
    this.name = 'BudgetExceededError'
  }
}

// ============================================================================
// Budget Tracker
// ============================================================================

/**
 * Tracks token usage and costs with budget limits
 */
export class BudgetTracker {
  private totalInputTokens = 0
  private totalOutputTokens = 0
  private usageByModel: Record<
    string,
    { inputTokens: number; outputTokens: number; cost: number }
  > = Object.create(null) // so that no model name, such as `constructor`, is there from the start
  private triggeredThresholds: Set<number> = new Set()
  private requests: StoredRequest[] = []

  private readonly config: BudgetConfig

  constructor(config: BudgetConfig = {}) {
    this.config = {
      maxRequestHistory: 100,
      ...config,
    }
  }

  /**
   * Record token usage from a request
   */
  recordUsage(usage: TokenUsage): void {
    const { inputTokens, outputTokens, model = NO_MODEL, reportedCost = 0 } = usage

    this.totalInputTokens += inputTokens
    this.totalOutputTokens += outputTokens

    // Track by model
    if (!this.usageByModel[model]) {
      this.usageByModel[model] = { inputTokens: 0, outputTokens: 0, cost: 0 }
    }
    this.usageByModel[model].inputTokens += inputTokens
    this.usageByModel[model].outputTokens += outputTokens

    // Calculate cost for this usage
    const cost =
      Number.isFinite(reportedCost) && reportedCost > 0
        ? reportedCost
        : this.calculateCost(inputTokens, outputTokens, this.getPricing(model))
    this.usageByModel[model].cost += cost

    // Check for budget exceeded
    this.checkLimitsAfterRecording()

    // Check for alerts
    this.checkAlerts()
  }

  /**
   * Record a complete request with timing info
   */
  recordRequest(info: RequestInfo): void {
    const duration = info.endTime - info.startTime
    const storedRequest: StoredRequest = {
      ...info,
      duration,
    }

    this.requests.push(storedRequest)

    // Trim history if needed
    const maxHistory = this.config.maxRequestHistory ?? 100
    while (this.requests.length > maxHistory) {
      this.requests.shift()
    }

    // Also record the token usage
    this.recordUsage({
      inputTokens: info.inputTokens,
      outputTokens: info.outputTokens,
      model: info.model,
      reportedCost: info.reportedCost,
    })
  }

  /**
   * Get all recorded requests
   */
  getRequests(): StoredRequest[] {
    return [...this.requests]
  }

  /**
   * Check if a proposed request would exceed budget
   */
  checkBudget(options: CheckBudgetOptions): void {
    const { estimatedTokens = 0, model = NO_MODEL } = options

    // Check token limit
    if (this.config.maxTokens !== undefined) {
      const projectedTotal = this.getTotalTokens() + estimatedTokens
      if (projectedTotal > this.config.maxTokens) {
        throw new BudgetExceededError(
          `Token budget exceeded: ${projectedTotal} tokens would exceed limit of ${this.config.maxTokens}`,
          'tokens',
          this.config.maxTokens,
          this.getTotalTokens(),
          estimatedTokens
        )
      }
    }

    // Check cost limit
    if (this.config.maxCost !== undefined) {
      const pricing = this.getPricing(model)
      // Estimate cost assuming half input, half output
      const estimatedCost = this.calculateCost(
        Math.floor(estimatedTokens / 2),
        Math.ceil(estimatedTokens / 2),
        pricing
      )
      const projectedCost = this.getTotalCost() + estimatedCost

      if (projectedCost > this.config.maxCost) {
        throw new BudgetExceededError(
          `Cost budget exceeded: $${projectedCost.toFixed(4)} would exceed limit of $${
            this.config.maxCost
          }`,
          'cost',
          this.config.maxCost,
          this.getTotalCost(),
          estimatedCost
        )
      }
    }
  }

  /**
   * Check limits after recording and throw if exceeded
   */
  private checkLimitsAfterRecording(): void {
    // Check token limit
    if (this.config.maxTokens !== undefined) {
      if (this.getTotalTokens() > this.config.maxTokens) {
        throw new BudgetExceededError(
          `Token budget exceeded: ${this.getTotalTokens()} tokens exceeds limit of ${
            this.config.maxTokens
          }`,
          'tokens',
          this.config.maxTokens,
          this.getTotalTokens()
        )
      }
    }

    // Check cost limit
    if (this.config.maxCost !== undefined) {
      const currentCost = this.getTotalCost()
      if (currentCost > this.config.maxCost) {
        throw new BudgetExceededError(
          `Cost budget exceeded: $${currentCost.toFixed(4)} exceeds limit of $${
            this.config.maxCost
          }`,
          'cost',
          this.config.maxCost,
          currentCost
        )
      }
    }
  }

  /**
   * Check and trigger alerts
   */
  private checkAlerts(): void {
    if (!this.config.alertThresholds || !this.config.onAlert) return

    // Check token-based alerts
    if (this.config.maxTokens !== undefined) {
      const usage = this.getTotalTokens() / this.config.maxTokens

      for (const threshold of this.config.alertThresholds) {
        if (usage >= threshold && !this.triggeredThresholds.has(threshold)) {
          this.triggeredThresholds.add(threshold)
          this.config.onAlert({
            threshold,
            currentUsage: this.getTotalTokens(),
            limit: this.config.maxTokens,
            type: 'tokens',
          })
        }
      }
    }

    // Check cost-based alerts
    if (this.config.maxCost !== undefined) {
      const costUsage = this.getTotalCost() / this.config.maxCost

      for (const threshold of this.config.alertThresholds) {
        // Use a different key to not conflict with token thresholds
        const costThresholdKey = threshold + 1000
        if (costUsage >= threshold && !this.triggeredThresholds.has(costThresholdKey)) {
          this.triggeredThresholds.add(costThresholdKey)
          this.config.onAlert({
            threshold,
            currentUsage: this.getTotalCost(),
            limit: this.config.maxCost,
            type: 'cost',
          })
        }
      }
    }
  }

  /**
   * Get total input tokens
   */
  getTotalInputTokens(): number {
    return this.totalInputTokens
  }

  /**
   * Get total output tokens
   */
  getTotalOutputTokens(): number {
    return this.totalOutputTokens
  }

  /**
   * Get total tokens (input + output)
   */
  getTotalTokens(): number {
    return this.totalInputTokens + this.totalOutputTokens
  }

  /**
   * Get total cost in USD
   */
  getTotalCost(): number {
    let total = 0
    for (const model of Object.keys(this.usageByModel)) {
      const usage = this.usageByModel[model]
      if (usage) {
        total += usage.cost
      }
    }
    return total
  }

  /**
   * Get cost breakdown by model
   */
  getCostByModel(): Record<string, number> {
    const result: Record<string, number> = {}
    for (const model of Object.keys(this.usageByModel)) {
      const usage = this.usageByModel[model]
      if (usage) {
        result[model] = usage.cost
      }
    }
    return result
  }

  /**
   * Get remaining budget
   */
  getRemainingBudget(): RemainingBudget {
    const result: RemainingBudget = {}

    if (this.config.maxTokens !== undefined) {
      result.tokens = Math.max(0, this.config.maxTokens - this.getTotalTokens())
    }

    if (this.config.maxCost !== undefined) {
      result.cost = Math.max(0, this.config.maxCost - this.getTotalCost())
    }

    return result
  }

  /**
   * Reset all tracking
   */
  reset(): void {
    this.totalInputTokens = 0
    this.totalOutputTokens = 0
    this.usageByModel = Object.create(null)
    this.triggeredThresholds.clear()
    this.requests = []
  }

  /**
   * Export current state for persistence
   */
  export(): BudgetSnapshot {
    return {
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalCost: this.getTotalCost(),
      usageByModel: { ...this.usageByModel },
      triggeredThresholds: Array.from(this.triggeredThresholds),
    }
  }

  /**
   * Import previously exported state
   */
  import(snapshot: BudgetSnapshot): void {
    this.totalInputTokens = snapshot.totalInputTokens
    this.totalOutputTokens = snapshot.totalOutputTokens
    this.usageByModel = Object.assign(Object.create(null), snapshot.usageByModel)
    this.triggeredThresholds = new Set(snapshot.triggeredThresholds)
  }

  /**
   * Get pricing for a model
   */
  private getPricing(model: string): ModelPricing {
    // Check custom pricing first
    const { customPricing } = this.config
    if (customPricing && Object.hasOwn(customPricing, model)) {
      return customPricing[model]!
    }

    const pricing = findModelPricing(model)
    if (!pricing || pricing.assumedModel) warnUnknownModel(model, pricing)
    return pricing ?? DEFAULT_PRICING
  }

  /**
   * Calculate the cost of one request
   */
  private calculateCost(inputTokens: number, outputTokens: number, pricing: ModelPricing): number {
    const long = pricing.longPrompts
      ?.filter(({ aboveTokens }) => inputTokens > aboveTokens)
      .sort((a, b) => b.aboveTokens - a.aboveTokens)[0]
    const { inputPricePerMillion, outputPricePerMillion } = long ?? pricing
    const inputCost = (inputTokens / 1_000_000) * inputPricePerMillion
    const outputCost = (outputTokens / 1_000_000) * outputPricePerMillion
    return inputCost + outputCost
  }
}

// ============================================================================
// Request Context
// ============================================================================

/**
 * Request context for tracing and user isolation
 */
export class RequestContext implements IRequestContext {
  readonly requestId: string
  readonly userId?: string
  readonly tenantId?: string
  readonly parentRequestId?: string
  readonly depth: number
  readonly metadata?: Record<string, unknown>

  private readonly traceId: string
  private readonly spanId: string

  constructor(options: RequestContextOptions & { depth?: number } = {}) {
    this.requestId = options.requestId ?? randomUUID()
    if (options.userId !== undefined) this.userId = options.userId
    if (options.tenantId !== undefined) this.tenantId = options.tenantId
    if (options.parentRequestId !== undefined) this.parentRequestId = options.parentRequestId
    this.depth = (options as { depth?: number }).depth ?? 0
    if (options.metadata !== undefined) this.metadata = options.metadata

    // Generate trace/span IDs for W3C traceparent
    this.traceId = randomUUID().replace(/-/g, '')
    this.spanId = randomUUID().replace(/-/g, '').slice(0, 16)
  }

  /**
   * Create a child context that inherits from this one
   */
  createChild(options: Partial<RequestContextOptions> = {}): RequestContext {
    // Destructure to separate metadata from other options
    const { metadata: childMetadata, ...restOptions } = options

    return new RequestContext({
      userId: this.userId,
      tenantId: this.tenantId,
      parentRequestId: this.requestId,
      ...restOptions,
      metadata: {
        ...this.metadata,
        ...childMetadata,
      },
      depth: this.depth + 1,
    } as RequestContextOptions & { depth: number })
  }

  /**
   * Serialize to trace headers
   */
  toTraceHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'x-request-id': this.requestId,
    }

    if (this.userId) {
      headers['x-user-id'] = this.userId
    }

    if (this.tenantId) {
      headers['x-tenant-id'] = this.tenantId
    }

    if (this.parentRequestId) {
      headers['x-parent-request-id'] = this.parentRequestId
    }

    return headers
  }

  /**
   * Generate W3C traceparent header
   * Format: version-trace_id-parent_id-flags
   */
  toTraceparent(): string {
    const version = '00'
    const flags = '01' // sampled
    return `${version}-${this.traceId}-${this.spanId}-${flags}`
  }

  /**
   * Create a RequestContext from trace headers
   */
  static fromHeaders(headers: Record<string, string>): RequestContext {
    const opts: RequestContextOptions = {}
    if (headers['x-request-id'] !== undefined) opts.requestId = headers['x-request-id']
    if (headers['x-user-id'] !== undefined) opts.userId = headers['x-user-id']
    if (headers['x-tenant-id'] !== undefined) opts.tenantId = headers['x-tenant-id']
    if (headers['x-parent-request-id'] !== undefined)
      opts.parentRequestId = headers['x-parent-request-id']
    return new RequestContext(opts)
  }
}

/**
 * Create a new request context
 */
export function createRequestContext(options: RequestContextOptions = {}): RequestContext {
  return new RequestContext(options)
}

// ============================================================================
// withBudget Wrapper
// ============================================================================

/** Options for withBudget */
export interface WithBudgetOptions extends BudgetConfig {
  userId?: string
  tenantId?: string
}

// Track nested budget contexts
let currentBudgetTracker: BudgetTracker | null = null

/**
 * Execute a function with budget tracking
 *
 * @example
 * ```ts
 * const result = await withBudget({ maxTokens: 1000 }, async (tracker) => {
 *   tracker.recordUsage({ inputTokens: 100, outputTokens: 50 })
 *   return 'success'
 * })
 * ```
 */
export async function withBudget<T>(
  options: WithBudgetOptions,
  fn: (tracker: BudgetTracker, ctx?: RequestContext) => Promise<T>
): Promise<T> {
  const { userId, tenantId, ...budgetConfig } = options

  const tracker = new BudgetTracker(budgetConfig)
  const ctxOptions: RequestContextOptions = {}
  if (userId !== undefined) ctxOptions.userId = userId
  if (tenantId !== undefined) ctxOptions.tenantId = tenantId
  const ctx = userId || tenantId ? createRequestContext(ctxOptions) : undefined

  // Track parent tracker for nested contexts
  const parentTracker = currentBudgetTracker

  // Create a wrapper tracker that propagates to parent
  const wrappedTracker = new Proxy(tracker, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)

      // Wrap recordUsage to propagate to parent
      if (prop === 'recordUsage' && parentTracker) {
        return (usage: TokenUsage) => {
          target.recordUsage(usage)
          parentTracker.recordUsage(usage)
        }
      }

      return value
    },
  })

  currentBudgetTracker = tracker

  try {
    return await fn(wrappedTracker, ctx)
  } finally {
    currentBudgetTracker = parentTracker
  }
}
