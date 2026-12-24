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

import {
  canFindBudgets,
  currentBudget,
  cover,
  currentCall,
  runInBudget,
  takeAnswer,
  type CallGroup,
} from './budget-context.js'
import { getLogger } from './logger.js'
import { catalogName, findModelPricing, wholeTimesFactor } from './model-pricing.js'
import { surcharge, type Surcharged } from './surcharge.js'

// ============================================================================
// Types
// ============================================================================

/** Token usage for a single request. Not a sum: the price can depend on the length of the prompt. */
export interface TokenUsage extends Surcharged {
  /** All tokens of the prompt, those from a cache too */
  inputTokens: number
  /**
   * Those of `inputTokens` that the provider read from its cache, such as from `cacheTokens()`. They have a
   * price of their own if it is known, else that of the input.
   */
  cachedInputTokens?: number | undefined
  /** Those of `inputTokens` that the provider wrote to its cache. Their price is found in the same way. */
  cacheWriteInputTokens?: number | undefined
  /** Those of `cacheWriteInputTokens` that stay in the cache for an hour, which Anthropic charges more for */
  cacheWrite1hInputTokens?: number | undefined
  outputTokens: number
  model?: string
  /**
   * The provider of a model object that was called itself, such as `openai.responses`. Then `o1` has the price of
   * `openai/o1`, and not that of the model that the alias gives. See `catalogName()`.
   */
  provider?: string | undefined
  /**
   * The dollars that the provider charged, such as from `reportedCost()`. They count instead of any price, also
   * instead of `customPricing`. Only a positive amount counts.
   */
  reportedCost?: number | undefined
  /** The price of this request, instead of `customPricing` and the known prices */
  pricing?: ModelPricing | undefined
}

/** Model pricing per million tokens */
export interface ModelPricing {
  inputPricePerMillion: number
  /** The price of input tokens that the provider reads from its cache. Without it, they cost as much as others. */
  cachedInputPricePerMillion?: number
  /**
   * The price of input tokens that the provider writes to its cache. Without it, they cost as much as others.
   * The catalog has that for the shortest time, such as 5 minutes.
   */
  cacheWriteInputPricePerMillion?: number
  /** The price of those that it keeps for an hour. Without it, twice that of the input, as Anthropic charges. */
  cacheWrite1hInputPricePerMillion?: number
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
  /** See `ModelPricing` */
  cachedInputPricePerMillion?: number
  cacheWriteInputPricePerMillion?: number
  cacheWrite1hInputPricePerMillion?: number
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
export interface RequestInfo extends Surcharged {
  requestId: string
  model: string
  startTime: number
  endTime: number
  inputTokens: number
  outputTokens: number
  /** See `TokenUsage`, also for the next three */
  cachedInputTokens?: number | undefined
  cacheWriteInputTokens?: number | undefined
  cacheWrite1hInputTokens?: number | undefined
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

/** How many calls a tracker keeps, to warn when `recordUsage()` gets one of them again */
const MAX_CALLS = 100

let hasWarnedOfRepeat = false

const chargedCost = (reported: unknown): number | undefined => countable(reported) || undefined

/** A number that a budget can count. A NaN would make every sum NaN, and then no limit stops anything. */
const countable = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

const countableUsage = <U extends TokenUsage>(usage: U): U => ({
  ...usage,
  inputTokens: countable(usage.inputTokens),
  outputTokens: countable(usage.outputTokens),
})

const isRate = (rate: number | undefined): rate is number =>
  typeof rate === 'number' && Number.isFinite(rate) && rate >= 0

const isPrice = (price: LongPromptPricing | ModelPricing): boolean =>
  isRate(price.inputPricePerMillion) && isRate(price.outputPricePerMillion)

const hasPrices = (price: ModelPricing): boolean =>
  [price, ...(price.longPrompts ?? [])].every(isPrice)

const isSameUsage = (one: TokenUsage, other: TokenUsage): boolean =>
  one.inputTokens === other.inputTokens && one.outputTokens === other.outputTokens

const sumOf = (steps: TokenUsage[]): TokenUsage => ({
  inputTokens: steps.reduce((sum, { inputTokens }) => sum + inputTokens, 0),
  outputTokens: steps.reduce((sum, { outputTokens }) => sum + outputTokens, 0),
})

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

  /** A new try would find the same budget */
  readonly retryable = false

  /** For `.map()`: the results that there are, in their places */
  readonly results?: unknown[]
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
  /** Streams that have not ended, whose usage is an estimate */
  private pending: Set<{ usage: () => TokenUsage; model: string; pricing: ModelPricing }> =
    new Set()
  /** The last calls that were recorded by themselves, for a warning of `recordUsage()` */
  private calls: CallGroup[] = []

  private readonly config: BudgetConfig

  /** @param parent - Another budget that everything here counts in too */
  constructor(config: BudgetConfig = {}, private readonly parent?: BudgetTracker) {
    this.config = {
      maxRequestHistory: 100,
      ...config,
    }
  }

  /**
   * Record token usage from a request. Throws a `BudgetExceededError` if a limit is passed.
   *
   * `withBudget()` records the calls of this package by itself, so use this there only for calls of other
   * libraries. It always counts, also what is counted already. Then it warns once. A number of tokens that is
   * missing, negative or not finite counts as 0.
   */
  recordUsage(given: TokenUsage): void {
    const usage = countableUsage(given)
    const middleware = takeAnswer()
    if (!middleware) this.warnIfCounted(usage)
    const call = middleware ? middleware.around : currentCall()
    const trackers = this.withParents()
    if (middleware && call?.isRequest) {
      // The request does not count this answer again if it is its own
      const { answer } = middleware
      call.last = { answer, usage }
      call.recorded.set(answer, new Set([...(call.recorded.get(answer) ?? []), ...trackers]))
      if (answer === call.answer) {
        for (const each of trackers) {
          call.pending.get(each)?.()
          call.pending.delete(each)
        }
      }
    }
    for (const each of trackers) {
      if (call && !call.isRequest) cover(call, each, usage)
      each.add(usage)
    }

    // After all have it, so that an outer budget knows what passed the limit of an inner one
    for (const each of trackers) {
      each.checkLimitsAfterRecording()
      each.checkAlerts()
    }
  }

  /** @internal This budget and those around it, from the inside out */
  withParents(): BudgetTracker[] {
    return [this, ...(this.parent?.withParents() ?? [])]
  }

  /** @internal Throws if this budget or one around it has nothing left for another call */
  assertSomethingLeft(): void {
    for (const each of this.withParents()) {
      const { maxTokens, maxCost } = each.config
      const tokens = each.getTotalTokens()
      if (maxTokens !== undefined && tokens >= maxTokens) {
        const message = `Token budget exceeded: ${tokens} tokens of ${maxTokens} are used, so no call is made`
        throw new BudgetExceededError(message, 'tokens', maxTokens, tokens)
      }
      const cost = each.getTotalCost()
      if (maxCost !== undefined && cost >= maxCost) {
        const message = `Cost budget exceeded: $${cost.toFixed(
          4
        )} of $${maxCost} are used, so no call is made`
        throw new BudgetExceededError(message, 'cost', maxCost, cost)
      }
    }
  }

  /**
   * @internal Counts a call here only, without a check. `alias` is the name that the caller gave the model, and
   * `pricing` a price instead of the list price. That of `customPricing` comes before it.
   */
  addCall(usage: TokenUsage, alias?: string, pricing?: ModelPricing): void {
    const model = this.nameWithPrice(usage.model, alias)
    const price =
      !this.customPrice(model) &&
      pricing &&
      wholeTimesFactor(pricing, this.surchargeOn(model, usage))
    this.add({ ...usage, model, ...(price && { pricing: price }) })
  }

  /** @internal Counts the usage of a stream as it is at each moment, until the returned function is called */
  addPending(usage: () => TokenUsage, alias?: string): () => void {
    const model = this.nameWithPrice(usage().model, alias)
    const entry = { usage, model, pricing: this.getPricing(model, usage().provider) }
    this.pending.add(entry)
    return () => this.pending.delete(entry)
  }

  /** @internal Keeps a call, for a warning when `recordUsage()` gets it too */
  remember(call: CallGroup): void {
    for (const each of this.withParents()) {
      each.calls.push(call)
      if (each.calls.length > MAX_CALLS) each.calls.shift()
    }
  }

  /** Warns once if this looks like the usage of a call that is counted already */
  private warnIfCounted(usage: TokenUsage): void {
    if (hasWarnedOfRepeat || usage.inputTokens + usage.outputTokens === 0) return
    const isRepeat = this.calls.some(({ steps }) => {
      const same = steps.filter((step) => this.hasSamePrice(step, usage))
      return [...same, sumOf(same)].some((each) => isSameUsage(each, usage))
    })
    if (!isRepeat) return
    hasWarnedOfRepeat = true
    getLogger().warn(
      'recordUsage() got the usage of a call that seems to be counted already. withBudget() counts the ' +
        'calls of ai-functions by itself, so this one counts twice. Remove recordUsage() for them, and keep ' +
        'it for calls of other libraries.'
    )
  }

  /** Whether both can be the same model. A name can be an alias of the other. */
  private hasSamePrice(one: TokenUsage, other: TokenUsage): boolean {
    if (one.model === undefined || other.model === undefined || one.model === other.model)
      return true
    const [first, second] = [one, other].map(
      ({ model = NO_MODEL, provider }) =>
        this.customPrice(model) ?? findModelPricing(catalogName(model, provider))
    )
    if (!first || !second || first.assumedModel || second.assumedModel) return true
    return (
      first.inputPricePerMillion === second.inputPricePerMillion &&
      first.outputPricePerMillion === second.outputPricePerMillion
    )
  }

  /** The name that the caller gave the model, if only that one has a custom price */
  private nameWithPrice(model = NO_MODEL, alias?: string): string {
    return alias !== undefined && !this.customPrice(model) && this.customPrice(alias)
      ? alias
      : model
  }

  private add(usage: TokenUsage): void {
    const counted = countableUsage(usage)
    const { inputTokens, outputTokens, model = NO_MODEL, reportedCost } = counted
    const given = usage.pricing && hasPrices(usage.pricing) ? usage.pricing : undefined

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
      chargedCost(reportedCost) ??
      this.calculateCost(counted, given ?? this.getPricing(model, usage.provider)) *
        (given ? 1 : this.surchargeOn(model, usage))
    this.usageByModel[model].cost += cost
  }

  /** The usage of each model, with that of streams until now */
  private currentUsage(): BudgetSnapshot['usageByModel'] {
    const current: BudgetSnapshot['usageByModel'] = Object.create(null)
    for (const [model, usage] of Object.entries(this.usageByModel)) current[model] = { ...usage }
    for (const { usage, model, pricing } of this.pending) {
      const tokens = usage()
      const counted = countableUsage(tokens)
      const { inputTokens, outputTokens, reportedCost } = counted
      const total = (current[model] ??= { inputTokens: 0, outputTokens: 0, cost: 0 })
      total.inputTokens += inputTokens
      total.outputTokens += outputTokens
      total.cost +=
        chargedCost(reportedCost) ??
        this.calculateCost(counted, pricing) * this.surchargeOn(model, tokens)
    }
    return current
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
      cachedInputTokens: info.cachedInputTokens,
      cacheWriteInputTokens: info.cacheWriteInputTokens,
      cacheWrite1hInputTokens: info.cacheWrite1hInputTokens,
      serviceTier: info.serviceTier,
      isRegional: info.isRegional,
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
        {
          inputTokens: Math.floor(estimatedTokens / 2),
          outputTokens: Math.ceil(estimatedTokens / 2),
        },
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
   * @internal Check and trigger alerts
   */
  checkAlerts(): void {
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
    return [...this.pending].reduce(
      (sum, { usage }) => sum + usage().inputTokens,
      this.totalInputTokens
    )
  }

  /**
   * Get total output tokens
   */
  getTotalOutputTokens(): number {
    return [...this.pending].reduce(
      (sum, { usage }) => sum + usage().outputTokens,
      this.totalOutputTokens
    )
  }

  /**
   * Get total tokens (input + output)
   */
  getTotalTokens(): number {
    return this.getTotalInputTokens() + this.getTotalOutputTokens()
  }

  /**
   * Get total cost in USD
   */
  getTotalCost(): number {
    return Object.values(this.currentUsage()).reduce((total, { cost }) => total + cost, 0)
  }

  /**
   * Get cost breakdown by model
   */
  getCostByModel(): Record<string, number> {
    const result: Record<string, number> = {}
    for (const [model, { cost }] of Object.entries(this.currentUsage())) result[model] = cost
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
    this.pending.clear()
    this.calls = []
  }

  /**
   * Export current state for persistence
   */
  export(): BudgetSnapshot {
    return {
      totalInputTokens: this.getTotalInputTokens(),
      totalOutputTokens: this.getTotalOutputTokens(),
      totalCost: this.getTotalCost(),
      usageByModel: { ...this.currentUsage() },
      triggeredThresholds: Array.from(this.triggeredThresholds),
    }
  }

  /**
   * Import previously exported state
   */
  import(snapshot: BudgetSnapshot): void {
    this.totalInputTokens = countable(snapshot.totalInputTokens)
    this.totalOutputTokens = countable(snapshot.totalOutputTokens)
    this.usageByModel = Object.create(null)
    for (const [model, usage] of Object.entries(snapshot.usageByModel)) {
      this.usageByModel[model] = { ...countableUsage(usage), cost: countable(usage.cost) }
    }
    this.triggeredThresholds = new Set(snapshot.triggeredThresholds)
  }

  /**
   * Get pricing for a model
   */
  private getPricing(model: string, provider?: string): ModelPricing {
    // Check custom pricing first
    const custom = this.customPrice(model)
    if (custom) return custom

    const pricing = findModelPricing(catalogName(model, provider))
    if (!pricing || pricing.assumedModel) warnUnknownModel(model, pricing)
    return pricing ?? DEFAULT_PRICING
  }

  /** A custom price counts as it is */
  private surchargeOn(model: string, usage: TokenUsage): number {
    return this.customPrice(model) ? 1 : surcharge(catalogName(model, usage.provider), usage)
  }

  private customPrice(model: string): ModelPricing | undefined {
    const { customPricing } = this.config
    const price =
      customPricing && Object.hasOwn(customPricing, model) ? customPricing[model] : undefined
    return price && hasPrices(price) ? price : undefined
  }

  /**
   * Calculate the cost of one request
   */
  private calculateCost(usage: TokenUsage, pricing: ModelPricing): number {
    const { inputTokens, outputTokens } = usage
    const long = pricing.longPrompts
      ?.filter(({ aboveTokens }) => inputTokens > aboveTokens)
      .sort((a, b) => b.aboveTokens - a.aboveTokens)[0]
    const price = long ?? pricing
    const { inputPricePerMillion, outputPricePerMillion } = price
    const orInput = (rate: number | undefined) => (isRate(rate) ? rate : inputPricePerMillion)
    const cached = Math.min(countable(usage.cachedInputTokens), inputTokens)
    const forHour = Math.min(countable(usage.cacheWrite1hInputTokens), inputTokens - cached)
    const written = Math.min(
      Math.max(countable(usage.cacheWriteInputTokens), forHour),
      inputTokens - cached
    )
    const hourPrice = price.cacheWrite1hInputPricePerMillion
    const inputCost =
      ((inputTokens - cached - written) / 1_000_000) * inputPricePerMillion +
      (cached / 1_000_000) * orInput(price.cachedInputPricePerMillion) +
      ((written - forHour) / 1_000_000) * orInput(price.cacheWriteInputPricePerMillion) +
      (forHour / 1_000_000) * (isRate(hourPrice) ? hourPrice : 2 * inputPricePerMillion)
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
    this.requestId = options.requestId ?? crypto.randomUUID()
    if (options.userId !== undefined) this.userId = options.userId
    if (options.tenantId !== undefined) this.tenantId = options.tenantId
    if (options.parentRequestId !== undefined) this.parentRequestId = options.parentRequestId
    this.depth = (options as { depth?: number }).depth ?? 0
    if (options.metadata !== undefined) this.metadata = options.metadata

    // Generate trace/span IDs for W3C traceparent
    this.traceId = crypto.randomUUID().replace(/-/g, '')
    this.spanId = crypto.randomUUID().replace(/-/g, '').slice(0, 16)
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

/** The budget around, for runtimes without AsyncLocalStorage. Calls do not use it: it can be of another request. */
let fallbackTracker: BudgetTracker | undefined
let hasWarned = false

/**
 * Runs a function in a new budget, inside the one around it. If it returns a promise or a template, that
 * settles in the budget too, because a template only starts when somebody waits for it.
 */
export function openBudget<T>(config: BudgetConfig, fn: (tracker: BudgetTracker) => T): T {
  const settleInside = (tracker: BudgetTracker): T => {
    const result = fn(tracker)
    const isPromise =
      typeof (result as PromiseLike<unknown> | null | undefined)?.then === 'function'
    return isPromise ? (Promise.resolve(result) as T) : result
  }
  if (canFindBudgets()) {
    const tracker = new BudgetTracker(config, currentBudget())
    return runInBudget(tracker, () => settleInside(tracker))
  }

  if (!hasWarned) {
    hasWarned = true
    getLogger().warn(
      'A budget of withBudget() or withContext() cannot count calls by itself, because this runtime has no ' +
        'AsyncLocalStorage. In a Worker, set the compatibility flag "nodejs_compat". ' +
        'Until then, only recordUsage() and budgetMiddleware() count.'
    )
  }
  const parent = fallbackTracker
  const close = () => {
    fallbackTracker = parent
  }
  const tracker = new BudgetTracker(config, parent)
  fallbackTracker = tracker
  let result: T
  try {
    result = settleInside(tracker)
  } catch (error) {
    close()
    throw error
  }
  if (result instanceof Promise) return result.finally(close) as T
  close()
  return result
}

/**
 * Execute a function with a budget. All calls of this package inside it count: texts, objects, streams,
 * templates, `.map()`, batches and `AgenticLoop`. Embeddings and calls of other libraries do not, unless you
 * give them to `tracker.recordUsage()`.
 *
 * - **The limit is checked before each request** to a model, also between the steps of a call with tools.
 *   Once nothing is left, a call throws a `BudgetExceededError` and sends nothing. The request that passes
 *   the limit still gives its answer, and requests that are already on their way end normally.
 * - **An answer that is paid for counts** also when it was cut off or does not fit the schema. A request
 *   without an answer counts nothing. For a stream that did not come to its end, an estimate counts.
 * - **Nested budgets** each count what is inside them, and each limit stops it.
 * - An answer from `cacheMiddleware()` counts nothing.
 * - **A call inside a model or a middleware** counts as a call of its own.
 *
 * @example
 * ```ts
 * const story = await withBudget({ maxCost: 0.5 }, async (tracker) => {
 *   const { text } = await generateText({ model: 'sonnet', prompt: 'Write a story' })
 *   console.log(tracker.getTotalCost())
 *   return text
 * })
 * ```
 */
export async function withBudget<T>(
  options: WithBudgetOptions,
  fn: (tracker: BudgetTracker, ctx?: RequestContext) => Promise<T>
): Promise<T> {
  const { userId, tenantId, ...budgetConfig } = options

  const ctxOptions: RequestContextOptions = {}
  if (userId !== undefined) ctxOptions.userId = userId
  if (tenantId !== undefined) ctxOptions.tenantId = tenantId
  const ctx = userId || tenantId ? createRequestContext(ctxOptions) : undefined

  return openBudget(budgetConfig, async (tracker) => await fn(tracker, ctx))
}
