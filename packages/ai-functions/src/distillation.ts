/**
 * `agentic` → `code` cascade distillation gate
 *
 * Tracks converged trace/eval outcomes over a bounded sliding window, promotes
 * a distilled `code` implementation ahead of the `agentic` LLM path strictly
 * when `sampleCount >= minSamples && passRate >= promoteThreshold` (default
 * `0.95`), and automatically demotes / falls back to the `agentic` path if
 * post-promotion pass rate drops below `demoteThreshold` (default `0.90`) or
 * the distilled code throws an exception.
 *
 * @packageDocumentation
 */

// ============================================================================
// Types
// ============================================================================

export type DistillationStage = 'agentic' | 'code'

export interface DistillationOutcome {
  /** Which execution path produced this outcome */
  stage: DistillationStage
  /** Whether the outcome passed evaluation / verification */
  passed: boolean
  /** Estimated USD cost of the execution (default 0) */
  costUsd?: number
  /** Observed latency in milliseconds (default 0) */
  latencyMs?: number
  /** Optional epoch ms timestamp (defaults to `Date.now()`) */
  timestamp?: number
}

export interface DistillationMetrics {
  /** Number of outcomes in the bounded sliding window */
  sampleCount: number
  /** Number of passing outcomes in the window */
  passCount: number
  /** Number of failing outcomes in the window */
  failCount: number
  /** Exact pass rate over the window (`passCount / sampleCount`, 0 when empty) */
  passRate: number
  /** Mean USD cost per attempt over the window */
  avgCostUsd: number
  /**
   * Cost per **accepted** (passing) outcome in USD (`totalCostUsd / passCount`).
   * Returns `0` when there are no costs, or `Infinity` when costs > 0 and `passCount === 0`.
   */
  usdPerOutcome: number
  /** Mean latency in milliseconds over the window */
  latencyMs: number
}

export interface DistillationSavings {
  /** `agentic.usdPerOutcome - code.usdPerOutcome` (positive means code saves money) */
  usdPerOutcomeDelta: number
  /** `(agentic.usdPerOutcome - code.usdPerOutcome) / agentic.usdPerOutcome` (0 if unavailable) */
  costReductionRatio: number
  /** `agentic.latencyMs - code.latencyMs` (positive means code is faster) */
  latencyMsDelta: number
  /** `(agentic.latencyMs - code.latencyMs) / agentic.latencyMs` (0 if unavailable) */
  latencyReductionRatio: number
}

export interface DistillationTransitionEvent {
  id?: string
  from: DistillationStage
  to: DistillationStage
  reason: string
  timestamp: number
  metrics: DistillationMetrics
}

export interface DistillationStatus {
  id?: string
  stage: DistillationStage
  promoted: boolean
  promotions: number
  demotions: number
  lastTransitionAt?: number
  lastTransitionReason?: string
  agentic: DistillationMetrics
  code: DistillationMetrics
  savings: DistillationSavings
}

export interface DistillationGateOptions {
  /** Optional identifier for logging / telemetry */
  id?: string
  /** Minimum agentic outcomes required before promoting to code (@default 20) */
  minSamples?: number
  /** Minimum agentic pass rate required to promote to code (@default 0.95) */
  promoteThreshold?: number
  /** Post-promotion code pass rate below which the gate auto-demotes (@default 0.90) */
  demoteThreshold?: number
  /** Minimum post-promotion code samples before pass-rate demotion triggers (@default 1) */
  minDemoteSamples?: number
  /** Bounded sliding window capacity per stage (@default 100) */
  windowSize?: number
  /** Immediately demote and fall back to agentic if code throws (@default true) */
  demoteOnError?: boolean
  /** Fall back to agentic in `execute()` when code returns an output that fails eval (@default true) */
  fallbackOnFail?: boolean
  /** Optional callback fired whenever the gate promotes or demotes */
  onTransition?: (event: DistillationTransitionEvent) => void
}

export interface DistillationExecuteHandlers<TInput, TOutput> {
  /** Distilled deterministic code implementation */
  code: (input: TInput) => TOutput | Promise<TOutput>
  /** Agentic / LLM fallback implementation */
  agentic: (input: TInput) => Promise<TOutput>
  /** Optional eval predicate to verify output quality (@default `() => true`) */
  evaluate?: (output: TOutput, input: TInput) => boolean | Promise<boolean>
  /** Optional cost estimator in USD for each execution */
  estimateCostUsd?: (stage: DistillationStage, output: TOutput, input: TInput) => number
}

export interface DistillationExecutionResult<TOutput> {
  output: TOutput
  /** Stage that produced the returned output */
  stage: DistillationStage
  /** True when the code path was tried and fell back to the agentic path */
  fellBack: boolean
  /** Original error if the code path threw before fallback */
  fallbackError?: unknown
  /** Whether the returned output passed evaluation */
  passed: boolean
  /** Estimated USD cost of the returned execution */
  costUsd: number
  /** Total latency in milliseconds for the returned execution */
  latencyMs: number
}

// ============================================================================
// Cost estimator helper
// ============================================================================

/**
 * Compute cost-per-accepted-outcome and mean latency from aggregated counters.
 */
export function estimateOutcomeCost(input: {
  totalCostUsd: number
  sampleCount: number
  passCount: number
  totalLatencyMs: number
}): DistillationMetrics {
  const { totalCostUsd, sampleCount, passCount, totalLatencyMs } = input
  const failCount = Math.max(0, sampleCount - passCount)
  const passRate = sampleCount > 0 ? passCount / sampleCount : 0
  const avgCostUsd = sampleCount > 0 ? totalCostUsd / sampleCount : 0
  const usdPerOutcome = passCount > 0 ? totalCostUsd / passCount : totalCostUsd > 0 ? Infinity : 0
  const latencyMs = sampleCount > 0 ? totalLatencyMs / sampleCount : 0

  return {
    sampleCount,
    passCount,
    failCount,
    passRate,
    avgCostUsd,
    usdPerOutcome,
    latencyMs,
  }
}

// ============================================================================
// O(1) bounded sliding window
// ============================================================================

interface WindowSample {
  passed: boolean
  costUsd: number
  latencyMs: number
}

class SlidingOutcomeWindow {
  private readonly buffer: Array<WindowSample | undefined>
  private head = 0
  private count = 0
  private passCount = 0
  private totalCostUsd = 0
  private totalLatencyMs = 0

  constructor(private readonly capacity: number) {
    this.buffer = new Array<WindowSample | undefined>(capacity)
  }

  push(sample: WindowSample): void {
    if (this.count === this.capacity) {
      const evicted = this.buffer[this.head]
      if (evicted) {
        if (evicted.passed) this.passCount--
        this.totalCostUsd -= evicted.costUsd
        this.totalLatencyMs -= evicted.latencyMs
      }
    } else {
      this.count++
    }

    this.buffer[this.head] = sample
    this.head = (this.head + 1) % this.capacity
    if (sample.passed) this.passCount++
    this.totalCostUsd += sample.costUsd
    this.totalLatencyMs += sample.latencyMs

    // Guard against floating-point drift on long streams
    if (this.totalCostUsd < 0) this.totalCostUsd = 0
    if (this.totalLatencyMs < 0) this.totalLatencyMs = 0
  }

  clear(): void {
    this.buffer.fill(undefined)
    this.head = 0
    this.count = 0
    this.passCount = 0
    this.totalCostUsd = 0
    this.totalLatencyMs = 0
  }

  metrics(): DistillationMetrics {
    return estimateOutcomeCost({
      totalCostUsd: this.totalCostUsd,
      sampleCount: this.count,
      passCount: this.passCount,
      totalLatencyMs: this.totalLatencyMs,
    })
  }
}

// ============================================================================
// DistillationGate
// ============================================================================

const DEFAULT_MIN_SAMPLES = 20
const DEFAULT_PROMOTE_THRESHOLD = 0.95
const DEFAULT_DEMOTE_THRESHOLD = 0.9
const DEFAULT_MIN_DEMOTE_SAMPLES = 1
const DEFAULT_WINDOW_SIZE = 100

/**
 * Gate that promotes a distilled `code` path ahead of an `agentic` LLM path
 * once convergence criteria are met, and auto-demotes on regression or error.
 */
export class DistillationGate {
  private readonly id?: string
  private readonly minSamples: number
  private readonly promoteThreshold: number
  private readonly demoteThreshold: number
  private readonly minDemoteSamples: number
  private readonly demoteOnError: boolean
  private readonly fallbackOnFail: boolean
  private readonly onTransition?: (event: DistillationTransitionEvent) => void

  private readonly agenticWindow: SlidingOutcomeWindow
  private readonly codeWindow: SlidingOutcomeWindow

  private currentStage: DistillationStage = 'agentic'
  private promotions = 0
  private demotions = 0
  private lastTransitionAt?: number
  private lastTransitionReason?: string

  constructor(options: DistillationGateOptions = {}) {
    const minSamples = options.minSamples ?? DEFAULT_MIN_SAMPLES
    const promoteThreshold = options.promoteThreshold ?? DEFAULT_PROMOTE_THRESHOLD
    const demoteThreshold = options.demoteThreshold ?? DEFAULT_DEMOTE_THRESHOLD
    const minDemoteSamples = options.minDemoteSamples ?? DEFAULT_MIN_DEMOTE_SAMPLES
    const windowSize = options.windowSize ?? DEFAULT_WINDOW_SIZE

    if (!Number.isInteger(minSamples) || minSamples < 1) {
      throw new RangeError(`minSamples must be an integer >= 1 (received ${minSamples})`)
    }
    if (!Number.isInteger(windowSize) || windowSize < 1) {
      throw new RangeError(`windowSize must be an integer >= 1 (received ${windowSize})`)
    }
    if (!Number.isInteger(minDemoteSamples) || minDemoteSamples < 1) {
      throw new RangeError(
        `minDemoteSamples must be an integer >= 1 (received ${minDemoteSamples})`
      )
    }
    if (promoteThreshold < 0 || promoteThreshold > 1) {
      throw new RangeError(
        `promoteThreshold must be between 0 and 1 (received ${promoteThreshold})`
      )
    }
    if (demoteThreshold < 0 || demoteThreshold > 1) {
      throw new RangeError(
        `demoteThreshold must be between 0 and 1 (received ${demoteThreshold})`
      )
    }
    if (demoteThreshold > promoteThreshold) {
      throw new RangeError(
        `demoteThreshold (${demoteThreshold}) cannot exceed promoteThreshold (${promoteThreshold})`
      )
    }

    if (options.id !== undefined) this.id = options.id
    this.minSamples = minSamples
    this.promoteThreshold = promoteThreshold
    this.demoteThreshold = demoteThreshold
    this.minDemoteSamples = minDemoteSamples
    this.demoteOnError = options.demoteOnError ?? true
    this.fallbackOnFail = options.fallbackOnFail ?? true
    if (options.onTransition !== undefined) this.onTransition = options.onTransition

    this.agenticWindow = new SlidingOutcomeWindow(windowSize)
    this.codeWindow = new SlidingOutcomeWindow(windowSize)
  }

  /** Active execution stage (`'agentic'` or `'code'`). */
  get stage(): DistillationStage {
    return this.currentStage
  }

  /** Returns `true` when the distilled `code` path is currently promoted. */
  shouldUseCode(): boolean {
    return this.currentStage === 'code'
  }

  /**
   * Record a trace/eval outcome for either stage and evaluate promotion/demotion rules.
   */
  recordOutcome(outcome: DistillationOutcome): DistillationStatus {
    const sample: WindowSample = {
      passed: outcome.passed,
      costUsd: Math.max(0, outcome.costUsd ?? 0),
      latencyMs: Math.max(0, outcome.latencyMs ?? 0),
    }
    const now = outcome.timestamp ?? Date.now()

    if (outcome.stage === 'agentic') {
      this.agenticWindow.push(sample)
      if (this.currentStage === 'agentic') {
        const metrics = this.agenticWindow.metrics()
        if (metrics.sampleCount >= this.minSamples && metrics.passRate >= this.promoteThreshold) {
          this.transition(
            'code',
            `promoted: agentic passRate=${metrics.passRate.toFixed(4)} >= ${this.promoteThreshold} over ${metrics.sampleCount} samples`,
            now,
            metrics
          )
          // Fresh window for post-promotion code monitoring
          this.codeWindow.clear()
        }
      }
    } else {
      this.codeWindow.push(sample)
      if (this.currentStage === 'code') {
        const metrics = this.codeWindow.metrics()
        if (metrics.sampleCount >= this.minDemoteSamples && metrics.passRate < this.demoteThreshold) {
          this.transition(
            'agentic',
            `demoted: code passRate=${metrics.passRate.toFixed(4)} < ${this.demoteThreshold} over ${metrics.sampleCount} samples`,
            now,
            metrics
          )
          // Require fresh convergence before re-promoting (prevents flapping)
          this.agenticWindow.clear()
        }
      }
    }

    return this.getStatus()
  }

  /**
   * Execute via the active stage (`code` when promoted, otherwise `agentic`).
   * Automatically demotes and falls back to `agentic` if `code` throws or fails eval.
   */
  async execute<TInput, TOutput>(
    input: TInput,
    handlers: DistillationExecuteHandlers<TInput, TOutput>
  ): Promise<DistillationExecutionResult<TOutput>> {
    const evaluate = handlers.evaluate ?? (() => true)
    const estimateCostUsd = handlers.estimateCostUsd ?? (() => 0)

    if (this.currentStage === 'code') {
      const started = performance.now()
      try {
        const output = await handlers.code(input)
        const latencyMs = performance.now() - started
        const passed = Boolean(await evaluate(output, input))
        const costUsd = Math.max(0, estimateCostUsd('code', output, input))
        this.recordOutcome({ stage: 'code', passed, costUsd, latencyMs })

        if (!passed && this.fallbackOnFail) {
          const fallback = await this.runAgentic(input, handlers.agentic, evaluate, estimateCostUsd)
          return { ...fallback, fellBack: true }
        }
        return { output, stage: 'code', fellBack: false, passed, costUsd, latencyMs }
      } catch (error) {
        const latencyMs = performance.now() - started
        this.codeWindow.push({ passed: false, costUsd: 0, latencyMs })
        if (this.demoteOnError) {
          const metrics = this.codeWindow.metrics()
          this.transition(
            'agentic',
            `demoted: code threw ${error instanceof Error ? error.message : String(error)}`,
            Date.now(),
            metrics
          )
          this.agenticWindow.clear()
        }
        const fallback = await this.runAgentic(input, handlers.agentic, evaluate, estimateCostUsd)
        return { ...fallback, fellBack: true, fallbackError: error }
      }
    }

    const result = await this.runAgentic(input, handlers.agentic, evaluate, estimateCostUsd)
    return { ...result, fellBack: false }
  }

  /** Current status, sliding-window metrics, and agentic → code savings delta. */
  getStatus(): DistillationStatus {
    const agentic = this.agenticWindow.metrics()
    const code = this.codeWindow.metrics()
    const hasBothCosts =
      agentic.sampleCount > 0 &&
      code.sampleCount > 0 &&
      Number.isFinite(agentic.usdPerOutcome) &&
      Number.isFinite(code.usdPerOutcome)
    const hasBothLatencies = agentic.sampleCount > 0 && code.sampleCount > 0

    const usdPerOutcomeDelta = hasBothCosts ? agentic.usdPerOutcome - code.usdPerOutcome : 0
    const costReductionRatio =
      hasBothCosts && agentic.usdPerOutcome > 0 ? usdPerOutcomeDelta / agentic.usdPerOutcome : 0
    const latencyMsDelta = hasBothLatencies ? agentic.latencyMs - code.latencyMs : 0
    const latencyReductionRatio =
      hasBothLatencies && agentic.latencyMs > 0 ? latencyMsDelta / agentic.latencyMs : 0

    return {
      ...(this.id !== undefined ? { id: this.id } : {}),
      stage: this.currentStage,
      promoted: this.currentStage === 'code',
      promotions: this.promotions,
      demotions: this.demotions,
      ...(this.lastTransitionAt !== undefined ? { lastTransitionAt: this.lastTransitionAt } : {}),
      ...(this.lastTransitionReason !== undefined
        ? { lastTransitionReason: this.lastTransitionReason }
        : {}),
      agentic,
      code,
      savings: {
        usdPerOutcomeDelta,
        costReductionRatio,
        latencyMsDelta,
        latencyReductionRatio,
      },
    }
  }

  /** Reset sliding windows and return to `'agentic'` stage. */
  reset(): void {
    this.agenticWindow.clear()
    this.codeWindow.clear()
    this.currentStage = 'agentic'
    this.promotions = 0
    this.demotions = 0
    delete this.lastTransitionAt
    delete this.lastTransitionReason
  }

  private async runAgentic<TInput, TOutput>(
    input: TInput,
    agentic: (input: TInput) => Promise<TOutput>,
    evaluate: (output: TOutput, input: TInput) => boolean | Promise<boolean>,
    estimateCostUsd: (stage: DistillationStage, output: TOutput, input: TInput) => number
  ): Promise<Omit<DistillationExecutionResult<TOutput>, 'fellBack'>> {
    const started = performance.now()
    const output = await agentic(input)
    const latencyMs = performance.now() - started
    const passed = Boolean(await evaluate(output, input))
    const costUsd = Math.max(0, estimateCostUsd('agentic', output, input))
    this.recordOutcome({ stage: 'agentic', passed, costUsd, latencyMs })
    return { output, stage: 'agentic', passed, costUsd, latencyMs }
  }

  private transition(
    to: DistillationStage,
    reason: string,
    timestamp: number,
    metrics: DistillationMetrics
  ): void {
    const from = this.currentStage
    if (from === to) return
    this.currentStage = to
    if (to === 'code') this.promotions++
    else this.demotions++
    this.lastTransitionAt = timestamp
    this.lastTransitionReason = reason
    this.onTransition?.({
      ...(this.id !== undefined ? { id: this.id } : {}),
      from,
      to,
      reason,
      timestamp,
      metrics,
    })
  }
}

/** Convenience factory for {@link DistillationGate}. */
export function createDistillationGate(options?: DistillationGateOptions): DistillationGate {
  return new DistillationGate(options)
}
