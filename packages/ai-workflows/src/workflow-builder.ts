/**
 * WorkflowBuilder DSL - Fluent API for building durable workflows
 *
 * Provides a declarative DSL for workflow definition with:
 * - Sequential steps with .step()
 * - Parallel execution with .parallel()
 * - Conditional branching with .when().then().else()
 * - Loops with .loop() and .forEach()
 * - Error handling with .onError()
 * - Timeouts with .timeout()
 * - Retries with .retry()
 *
 * @example
 * ```typescript
 * import { workflow } from 'ai-workflows'
 *
 * const orderWorkflow = workflow('order-process')
 *   .step('validate', async (input) => ({ valid: true, ...input }))
 *   .when(ctx => ctx.result.valid)
 *   .then(
 *     workflow('charge-flow')
 *       .step('charge', async () => ({ charged: true }))
 *   )
 *   .step('fulfill', fulfillOrder)
 *   .timeout(5000)
 *   .retry({ attempts: 3, backoff: 'exponential' })
 *   .build()
 *
 * const result = await orderWorkflow.execute({ orderId: '123' })
 * ```
 *
 * @packageDocumentation
 */

// ============================================================================
// Type Definitions
// ============================================================================

/**
 * Retry configuration for steps
 */
export interface RetryConfig {
  /** Maximum number of attempts */
  attempts: number
  /** Backoff strategy */
  backoff?: 'constant' | 'linear' | 'exponential'
  /** Base delay in milliseconds */
  delay?: number
  /** Maximum delay cap in milliseconds */
  maxDelay?: number
  /** Add randomness to delays */
  jitter?: boolean
  /** Condition to determine if retry should happen */
  retryIf?: (error: Error, attempt: number) => boolean
}

/**
 * Loop options
 */
export interface LoopOptions {
  /** Maximum number of iterations (safety limit) */
  maxIterations?: number
  /** Throw error when max iterations exceeded */
  throwOnMaxIterations?: boolean
}

/**
 * ForEach options
 */
export interface ForEachOptions {
  /** Concurrency level for parallel iteration */
  concurrency?: number
}

/**
 * Step context passed to handlers and conditions
 */
export interface StepContext {
  /** Original workflow input */
  input: unknown
  /** Current accumulated result */
  result: Record<string, unknown>
  /** Current step name (available in error handlers) */
  currentStep?: string
  /**
   * Run the failed step once more, within its time limit. After `parallel()`, `loop()`, `forEach()`
   * and a condition, all of it runs again, also what succeeded. If it fails, this throws. If the
   * handler lets that error through, it is called again with it, up to 100 times.
   */
  retry: () => Promise<unknown>
  /** Skip to the next step with a result */
  skip: (result: unknown) => { __skip: true; result: unknown }
  /** Abort the workflow */
  abort: (reason?: string) => never
}

/**
 * Step definition stored in the builder
 */
export interface StepDefinition {
  /** Step type */
  type: 'step' | 'parallel' | 'conditional' | 'loop' | 'forEach'
  /** Step name (for regular steps) */
  name?: string
  /** Step function (for regular steps) */
  fn?: StepFunction<unknown, unknown>
  /** Parallel steps */
  parallelSteps?: Array<{ name: string; fn: StepFunction<unknown, unknown> }>
  /** Conditional configuration */
  conditional?: {
    condition: ConditionFunction
    thenBranch: WorkflowBuilder<unknown, unknown>
    elseBranch?: WorkflowBuilder<unknown, unknown> | StepFunction<unknown, unknown>
  }
  /** Loop configuration */
  loop?: {
    condition: ConditionFunction
    body: WorkflowBuilder<unknown, unknown>
    options?: LoopOptions
  }
  /** ForEach configuration */
  forEach?: {
    itemsSelector: (ctx: StepContext) => unknown[]
    body: WorkflowBuilder<unknown, unknown>
    options?: ForEachOptions
  }
  /** Timeout in milliseconds */
  timeout?: number
  /** Retry configuration */
  retry?: RetryConfig
  /** Error handler */
  errorHandler?: ErrorHandler
}

/**
 * Step function type
 */
export type StepFunction<TInput, TOutput> = (input: TInput, ctx?: StepContext) => Promise<TOutput>

/**
 * Condition function type
 */
export type ConditionFunction = (ctx: StepContext) => boolean | Promise<boolean>

/**
 * Error handler type
 */
export type ErrorHandler = (error: Error, ctx: StepContext) => unknown | Promise<unknown>

/**
 * Built workflow definition
 */
export interface BuiltWorkflow<TInput = unknown, TOutput = unknown> {
  /** Workflow name */
  readonly name: string
  /** All registered steps */
  readonly steps: ReadonlyArray<StepDefinition>
  /** Default retry configuration */
  readonly defaultRetryConfig?: RetryConfig
  /** Execute the workflow */
  execute: (input?: TInput) => Promise<TOutput>
}

/**
 * Conditional chain for .when().then().else()
 */
export interface ConditionalChain<TInput, TOutput> {
  /** Execute branch when condition is true */
  then(
    branch: WorkflowBuilder<unknown, unknown> | StepFunction<unknown, unknown>
  ): ConditionalChainWithThen<TInput, TOutput>
}

/**
 * Conditional chain after .then()
 */
export interface ConditionalChainWithThen<TInput, TOutput> {
  /** Execute branch when condition is false */
  else(
    branch: WorkflowBuilder<unknown, unknown> | StepFunction<unknown, unknown>
  ): WorkflowBuilder<TInput, TOutput>
  /** Add another step */
  step<TO = unknown>(name: string, fn: StepFunction<unknown, TO>): WorkflowBuilder<TInput, TOutput>
  /** Add parallel steps */
  parallel(
    steps: Array<{ name: string; fn: StepFunction<unknown, unknown> }>
  ): WorkflowBuilder<TInput, TOutput>
  /** Add conditional */
  when(condition: ConditionFunction): ConditionalChain<TInput, TOutput>
  /** Add loop */
  loop(
    condition: ConditionFunction,
    body: WorkflowBuilder<unknown, unknown>,
    options?: LoopOptions
  ): WorkflowBuilder<TInput, TOutput>
  /** Add forEach */
  forEach(
    itemsSelector: (ctx: StepContext) => unknown[],
    body: WorkflowBuilder<unknown, unknown>,
    options?: ForEachOptions
  ): WorkflowBuilder<TInput, TOutput>
  /** Set error handler */
  onError(handler: ErrorHandler): WorkflowBuilder<TInput, TOutput>
  /** Set timeout */
  timeout(ms: number | string): WorkflowBuilder<TInput, TOutput>
  /** Set retry config */
  retry(config: RetryConfig): WorkflowBuilder<TInput, TOutput>
  /** Build the workflow */
  build(): BuiltWorkflow<TInput, TOutput>
}

/**
 * Loop chain type
 */
export type LoopChain = WorkflowBuilder<unknown, unknown>

/**
 * Step chain type (same as WorkflowBuilder)
 */
export type StepChain = WorkflowBuilder<unknown, unknown>

/**
 * Workflow definition type alias
 */
export type WorkflowDefinition = BuiltWorkflow<unknown, unknown>

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Parse duration string to milliseconds
 */
function parseDuration(duration: string | number): number {
  if (typeof duration === 'number') return duration
  const match = duration.match(/^(\d+)(ms|s|m|h)?$/)
  if (!match || match[1] === undefined) return parseInt(duration, 10)
  const value = parseInt(match[1], 10)
  const unit = match[2] || 'ms'
  switch (unit) {
    case 's':
      return value * 1000
    case 'm':
      return value * 60 * 1000
    case 'h':
      return value * 60 * 60 * 1000
    default:
      return value
  }
}

/**
 * Calculate backoff delay
 */
function calculateBackoff(attempt: number, config: RetryConfig): number {
  const baseDelay = config.delay || 100
  let delay: number

  switch (config.backoff) {
    case 'linear':
      delay = baseDelay * attempt
      break
    case 'exponential':
      delay = baseDelay * Math.pow(2, attempt - 1)
      break
    case 'constant':
    default:
      delay = baseDelay
  }

  // Apply max delay cap
  if (config.maxDelay) {
    delay = Math.min(delay, config.maxDelay)
  }

  // Apply jitter
  if (config.jitter) {
    delay = delay * (0.5 + Math.random())
  }

  return delay
}

const RETRY_REFUSED = { loop: 'loop()', forEach: 'forEach()', conditional: 'a condition' }

/**
 * A part of an execution that can end while something in it still runs: at its time limit, or when
 * another branch has failed. What runs cannot be stopped, but nothing more must start.
 */
interface Scope {
  parent: Scope | undefined
  /** Why it has ended */
  end?: Error
  deadline?: { time: number; error: Error }
}

/** Throw if nothing more must start here */
function assertRunning(scope: Scope): void {
  for (let part: Scope | undefined = scope; part; part = part.parent) {
    // The timer cannot fire while nothing waits, so look at the clock too
    if (part.deadline && Date.now() >= part.deadline.time) part.end ??= part.deadline.error
    if (part.end) throw part.end
  }
}

function hasEnded(scope: Scope): boolean {
  try {
    assertRunning(scope)
    return false
  } catch {
    return true
  }
}

/** Whether a time limit holds here */
function hasLimit(scope: Scope | undefined): boolean {
  return !!scope && (!!scope.deadline || hasLimit(scope.parent))
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Execute with timeout
 */
async function withTimeout<T>(
  fn: (scope: Scope) => Promise<T>,
  ms: number,
  stepName: string | undefined,
  parent: Scope
): Promise<T> {
  const error = new Error(`Timeout: step "${stepName || 'unknown'}" exceeded ${ms}ms`)
  const scope: Scope = { parent, deadline: { time: Date.now() + ms, error } }
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      scope.end = error
      reject(error)
    }, ms)
  })
  try {
    return await Promise.race([fn(scope), limit])
  } catch (failure) {
    // The timer cannot fire while a step blocks, so its error can come first
    if (failure === error || Date.now() < scope.deadline!.time) throw failure
    error.cause = failure
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/** Run branches at the same time. When one fails, the others start nothing more. */
async function allBranches<Item, T>(
  items: Item[],
  parent: Scope,
  run: (item: Item, scope: Scope) => Promise<T>
): Promise<T[]> {
  const scope: Scope = { parent }
  try {
    return await Promise.all(items.map((item) => run(item, scope)))
  } catch (error) {
    scope.end = error instanceof Error ? error : new Error(String(error))
    throw error
  }
}

/**
 * Execute with retry
 */
async function withRetry<T>(fn: () => Promise<T>, config: RetryConfig, scope: Scope): Promise<T> {
  let lastError: Error | undefined
  for (let attempt = 1; attempt <= config.attempts; attempt++) {
    assertRunning(scope)
    try {
      return await fn()
    } catch (error) {
      lastError = error as Error

      // Check if we should retry
      if (hasEnded(scope) || (config.retryIf && !config.retryIf(lastError, attempt))) {
        throw lastError
      }

      // Don't wait after last attempt
      if (attempt < config.attempts) await sleep(calculateBackoff(attempt, config))
    }
  }
  throw lastError
}

// ============================================================================
// WorkflowBuilder Implementation
// ============================================================================

/**
 * WorkflowBuilder - Fluent DSL for building durable workflows
 */
export class WorkflowBuilder<TInput = unknown, TOutput = unknown> {
  /** Workflow name */
  readonly name: string

  private _steps: StepDefinition[] = []
  private _stepNames: Set<string> = new Set()
  private _defaultRetryConfig?: RetryConfig
  private _workflowErrorHandler?: ErrorHandler
  private _workflowTimeout?: number
  // Track if the last operation was a configuration (timeout/retry) without step
  private _lastOpWasConfig: boolean = false
  // Track which step index the last config applied to (-1 for workflow level)
  private _lastConfigStepIndex: number = -1
  // Track the step index that was most recently directly configured (for step-level config)
  private _lastDirectlyConfiguredStep: number = -1

  constructor(name: string) {
    if (!name || name.trim() === '') {
      throw new Error('Workflow name is required')
    }
    this.name = name
  }

  /**
   * Add a sequential step
   */
  step<TI = unknown, TO = unknown>(
    name: string,
    fn: StepFunction<TI, TO>
  ): WorkflowBuilder<TInput, TOutput> {
    // Defer duplicate check to build() for immutability
    this._steps.push({
      type: 'step',
      name,
      fn: fn as StepFunction<unknown, unknown>,
    })
    this._lastOpWasConfig = false
    this._lastConfigStepIndex = -1
    return this
  }

  /**
   * Add parallel steps
   */
  parallel(
    steps: Array<{ name: string; fn: StepFunction<unknown, unknown> }>
  ): WorkflowBuilder<TInput, TOutput> {
    this._steps.push({
      type: 'parallel',
      parallelSteps: steps,
    })
    this._lastOpWasConfig = false
    this._lastConfigStepIndex = -1
    return this
  }

  /**
   * Add conditional branching
   */
  when(condition: ConditionFunction): ConditionalChain<TInput, TOutput> {
    const append = (stepDef: StepDefinition): WorkflowBuilder<TInput, TOutput> => {
      this._steps.push(stepDef)
      this._lastOpWasConfig = false
      this._lastConfigStepIndex = -1
      return this
    }
    return {
      then(
        branch: WorkflowBuilder<unknown, unknown> | StepFunction<unknown, unknown>
      ): ConditionalChainWithThen<TInput, TOutput> {
        const thenBranch =
          branch instanceof WorkflowBuilder
            ? branch
            : workflow('inline-then').step('inline', branch as StepFunction<unknown, unknown>)

        // Create step definition but don't add it yet
        const stepDef: StepDefinition = {
          type: 'conditional',
          conditional: {
            condition,
            thenBranch: thenBranch as WorkflowBuilder<unknown, unknown>,
          },
        }

        return {
          else(
            elseBranch: WorkflowBuilder<unknown, unknown> | StepFunction<unknown, unknown>
          ): WorkflowBuilder<TInput, TOutput> {
            const resolvedElseBranch =
              elseBranch instanceof WorkflowBuilder
                ? elseBranch
                : workflow('inline-else').step(
                    'inline',
                    elseBranch as StepFunction<unknown, unknown>
                  )
            stepDef.conditional!.elseBranch = resolvedElseBranch as WorkflowBuilder<
              unknown,
              unknown
            >
            return append(stepDef)
          },
          step<TO = unknown>(
            name: string,
            fn: StepFunction<unknown, TO>
          ): WorkflowBuilder<TInput, TOutput> {
            return append(stepDef).step(name, fn)
          },
          parallel(
            steps: Array<{ name: string; fn: StepFunction<unknown, unknown> }>
          ): WorkflowBuilder<TInput, TOutput> {
            return append(stepDef).parallel(steps)
          },
          when(cond: ConditionFunction): ConditionalChain<TInput, TOutput> {
            return append(stepDef).when(cond)
          },
          loop(
            cond: ConditionFunction,
            body: WorkflowBuilder<unknown, unknown>,
            options?: LoopOptions
          ): WorkflowBuilder<TInput, TOutput> {
            return append(stepDef).loop(cond, body, options)
          },
          forEach(
            itemsSelector: (ctx: StepContext) => unknown[],
            body: WorkflowBuilder<unknown, unknown>,
            options?: ForEachOptions
          ): WorkflowBuilder<TInput, TOutput> {
            return append(stepDef).forEach(itemsSelector, body, options)
          },
          onError(handler: ErrorHandler): WorkflowBuilder<TInput, TOutput> {
            return append(stepDef).onError(handler)
          },
          timeout(ms: number | string): WorkflowBuilder<TInput, TOutput> {
            return append(stepDef).timeout(ms)
          },
          retry(config: RetryConfig): WorkflowBuilder<TInput, TOutput> {
            return append(stepDef).retry(config)
          },
          build(): BuiltWorkflow<TInput, TOutput> {
            return append(stepDef).build()
          },
        }
      },
    }
  }

  /**
   * Add a loop
   */
  loop(
    condition: ConditionFunction,
    body: WorkflowBuilder<unknown, unknown>,
    options?: LoopOptions
  ): WorkflowBuilder<TInput, TOutput> {
    this._steps.push({
      type: 'loop',
      loop: {
        condition,
        body,
        ...(options !== undefined && { options }),
      },
    })
    this._lastOpWasConfig = false
    this._lastConfigStepIndex = -1
    return this
  }

  /**
   * Add forEach iteration
   */
  forEach(
    itemsSelector: (ctx: StepContext) => unknown[],
    body: WorkflowBuilder<unknown, unknown>,
    options?: ForEachOptions
  ): WorkflowBuilder<TInput, TOutput> {
    this._steps.push({
      type: 'forEach',
      forEach: {
        itemsSelector,
        body,
        ...(options !== undefined && { options }),
      },
    })
    this._lastOpWasConfig = false
    this._lastConfigStepIndex = -1
    return this
  }

  /**
   * Set error handler for the most recent step or workflow
   *
   * Rules:
   * - If no steps exist, applies to workflow
   * - If last config (timeout/retry) was workflow-level, this is workflow-level too
   * - If last config was step-level, this applies to that same step
   * - If multiple steps since last config, this is workflow-level
   */
  onError(handler: ErrorHandler): WorkflowBuilder<TInput, TOutput> {
    const lastStepIndex = this._steps.length - 1

    // Determine if this should be workflow-level or step-level
    let isWorkflowLevel = false

    if (this._steps.length === 0) {
      isWorkflowLevel = true
    } else if (this._lastOpWasConfig && this._lastConfigStepIndex === -1) {
      // Last config was workflow-level (e.g., workflow timeout)
      isWorkflowLevel = true
    } else if (this._lastConfigStepIndex === lastStepIndex) {
      // Last config was for the most recent step - stay step-level
      isWorkflowLevel = false
    } else {
      // Check if multiple steps since last config
      const unconfiguredStepsCount = lastStepIndex - this._lastDirectlyConfiguredStep
      if (unconfiguredStepsCount > 1) {
        isWorkflowLevel = true
      } else if (unconfiguredStepsCount === 1) {
        // One unconfigured step - apply to that step
        isWorkflowLevel = false
        this._lastDirectlyConfiguredStep = lastStepIndex
      } else {
        isWorkflowLevel = false
      }
    }

    if (isWorkflowLevel) {
      // Workflow-level error handler
      if (this._workflowErrorHandler) {
        // Chain error handlers
        const previousHandler = this._workflowErrorHandler
        this._workflowErrorHandler = async (error, ctx) => {
          try {
            return await previousHandler(error, ctx)
          } catch (e) {
            return await handler(e as Error, ctx)
          }
        }
      } else {
        this._workflowErrorHandler = handler
      }
    } else {
      // Step-level error handler - apply to the step that was just configured
      const targetStepIndex =
        this._lastConfigStepIndex >= 0 ? this._lastConfigStepIndex : lastStepIndex
      const targetStep = this._steps[targetStepIndex]
      if (targetStep) {
        if (targetStep.errorHandler) {
          // Chain error handlers
          const previousHandler = targetStep.errorHandler
          targetStep.errorHandler = async (error, ctx) => {
            try {
              return await previousHandler(error, ctx)
            } catch (e) {
              return await handler(e as Error, ctx)
            }
          }
        } else {
          targetStep.errorHandler = handler
        }
      }
    }
    return this
  }

  /**
   * Set timeout for the most recent step or workflow
   *
   * Rules:
   * - If no steps exist, applies to workflow
   * - If called immediately after a step that was just configured (same step), applies to that step
   * - If called after a step that hasn't been configured yet (first config after that step), applies to that step
   * - If multiple steps were added since last config, this becomes workflow-level
   */
  timeout(ms: number | string): WorkflowBuilder<TInput, TOutput> {
    const timeout = parseDuration(ms)
    const lastStepIndex = this._steps.length - 1

    if (this._steps.length === 0) {
      // No steps - workflow level
      this._workflowTimeout = timeout
      this._lastConfigStepIndex = -1
    } else if (this._lastDirectlyConfiguredStep === lastStepIndex) {
      // Same step was already configured - still step level for this step
      const lastStep = this._steps[lastStepIndex]
      if (lastStep) {
        lastStep.timeout = timeout
      }
      this._lastConfigStepIndex = lastStepIndex
    } else if (
      this._lastDirectlyConfiguredStep === lastStepIndex - 1 ||
      this._lastDirectlyConfiguredStep === -1
    ) {
      // Previous step was configured, or no step configured yet
      // Check if there's only one unconfigured step (step-level) or multiple (workflow-level)
      const unconfiguredStepsCount = lastStepIndex - this._lastDirectlyConfiguredStep
      if (unconfiguredStepsCount === 1) {
        // Only one step since last config - apply to that step
        const lastStep = this._steps[lastStepIndex]
        if (lastStep) {
          lastStep.timeout = timeout
        }
        this._lastConfigStepIndex = lastStepIndex
        this._lastDirectlyConfiguredStep = lastStepIndex
      } else {
        // Multiple steps since last config - apply to workflow
        this._workflowTimeout = timeout
        this._lastConfigStepIndex = -1
      }
    } else {
      // More than one step was added since last config - workflow level
      this._workflowTimeout = timeout
      this._lastConfigStepIndex = -1
    }
    this._lastOpWasConfig = true
    return this
  }

  /**
   * Set retry configuration for the most recent step or workflow
   *
   * When called immediately after a step, applies to that step. After `parallel()`, it applies to
   * each of its steps alone. Throws after `loop()`, `forEach()` and a condition, because that would
   * repeat the steps inside which succeeded.
   * When no steps exist, applies as default for all steps, but not for those of another workflow
   * that is a part of this one.
   */
  retry(config: RetryConfig): WorkflowBuilder<TInput, TOutput> {
    const lastStep = this._steps[this._steps.length - 1]
    const isForLastStep =
      !this._lastOpWasConfig || this._lastConfigStepIndex === this._steps.length - 1
    if (lastStep && isForLastStep && lastStep.type !== 'step' && lastStep.type !== 'parallel') {
      throw new Error(
        `retry() is not supported for ${
          RETRY_REFUSED[lastStep.type]
        }. Set it for the steps inside, in the workflow that you give to it. The default of the outer workflow does not reach them.`
      )
    }
    if (lastStep && !this._lastOpWasConfig) {
      // Apply to last step
      lastStep.retry = config
      this._lastConfigStepIndex = this._steps.length - 1
    } else {
      // Apply as workflow default
      this._defaultRetryConfig = config
      this._lastConfigStepIndex = -1
    }
    this._lastOpWasConfig = true
    return this
  }

  /**
   * Build the workflow definition
   */
  build(): BuiltWorkflow<TInput, TOutput> {
    // Check for duplicate step names
    const names = new Set<string>()
    for (const step of this._steps) {
      if (step.type === 'step' && step.name) {
        if (names.has(step.name)) {
          throw new Error(`Duplicate step name: "${step.name}"`)
        }
        names.add(step.name)
      }
      if (step.type === 'parallel' && step.parallelSteps) {
        for (const ps of step.parallelSteps) {
          if (names.has(ps.name)) {
            throw new Error(`Duplicate step name: "${ps.name}"`)
          }
          names.add(ps.name)
        }
      }
    }

    // Create immutable copies
    const steps = this._steps.map((s) => ({ ...s }))
    const defaultRetryConfig = this._defaultRetryConfig
    const workflowErrorHandler = this._workflowErrorHandler
    const workflowTimeout = this._workflowTimeout
    const workflowName = this.name

    const execute = async (input: unknown, scope?: Scope) =>
      executeWorkflow(
        steps,
        input,
        defaultRetryConfig,
        workflowErrorHandler,
        workflowTimeout,
        scope
      )
    const built: BuiltWorkflow<TInput, TOutput> = {
      name: workflowName,
      steps: Object.freeze(steps),
      ...(defaultRetryConfig !== undefined && { defaultRetryConfig }),
      execute: async (input?: TInput): Promise<TOutput> => execute(input) as Promise<TOutput>,
    }
    executors.set(built, execute)
    return built
  }
}

// ============================================================================
// Workflow Execution
// ============================================================================

/** How to execute a built workflow as a part of another one */
const executors = new WeakMap<object, (input: unknown, scope: Scope) => Promise<unknown>>()

const executeInside = (
  body: WorkflowBuilder<unknown, unknown>,
  input: unknown,
  scope: Scope
): Promise<unknown> => {
  const built = body.build()
  // A workflow of another copy of this package is not in there, and takes no scope
  return executors.get(built)?.(input, scope) ?? built.execute(input)
}

/**
 * Whether a value has its content in fields, so that a copy of them is enough. A list, a `Map`, a `Date` or
 * an `Error` has another tag, and would lose its content.
 */
function hasOnlyFields(value: unknown): value is object {
  if (Object.prototype.toString.call(value) !== '[object Object]') return false
  const prototype: unknown = Object.getPrototypeOf(value)
  // That of a plain object has no prototype itself, also if it is from another realm
  const isPlain = prototype === null || Object.getPrototypeOf(prototype) === null
  return isPlain || Object.keys(value as object).length > 0
}

/**
 * The result of a workflow whose error handler returned this value. The fields of an object are added to
 * the results of the earlier steps. Any other value cannot be, so it is the result itself.
 */
function endWith(value: unknown, before: Record<string, unknown>): unknown {
  if (value == null) return before
  return hasOnlyFields(value) ? { ...before, ...value } : value
}

/**
 * Execute a workflow
 */
async function executeWorkflow(
  steps: StepDefinition[],
  input: unknown,
  defaultRetryConfig?: RetryConfig,
  workflowErrorHandler?: ErrorHandler,
  workflowTimeout?: number,
  outer: Scope = { parent: undefined }
): Promise<unknown> {
  let result: Record<string, unknown> = {}

  const createContext = (currentStep?: string): StepContext => ({
    input,
    result: { ...result },
    ...(currentStep !== undefined && { currentStep }),
    retry: async () => {
      throw new Error('retry() can only be called from an error handler')
    },
    skip: (skipResult: unknown) => ({ __skip: true as const, result: skipResult }),
    abort: (reason?: string) => {
      throw new Error(reason || 'Workflow aborted')
    },
  })

  let handlerFailure: { error: unknown } | undefined
  let current: string | undefined

  const executeSteps = async (scope: Scope): Promise<unknown> => {
    for (const step of steps) {
      assertRunning(scope)
      current = step.name

      try {
        result = await executeStep(step, input, result, createContext, scope, defaultRetryConfig)
      } catch (error) {
        // Nobody waits for the result any more
        if (hasEnded(scope)) throw error
        // Try step-level error handler first
        if (step.errorHandler) {
          result = await handleStepError(step, input, result, createContext, scope, error as Error)
        } else if (workflowErrorHandler) {
          // Try workflow-level error handler
          const ctx = createContext(step.name)
          let handlerResult
          try {
            handlerResult = await workflowErrorHandler(error as Error, ctx)
          } catch (failure) {
            handlerFailure = { error: failure }
            throw failure
          }
          // Stop execution after workflow error handler (don't continue to next step).
          // A number here is most often that of `errors.push()`, and was never the result.
          const isResult = typeof handlerResult === 'string' || typeof handlerResult === 'object'
          return isResult ? endWith(handlerResult, result) : result
        } else {
          throw error
        }
      }
    }

    return result
  }

  try {
    // If there's a workflow timeout, wrap the entire execution
    if (workflowTimeout) {
      return await withTimeout(executeSteps, workflowTimeout, 'workflow', outer)
    }
    return await executeSteps(outer)
  } catch (error) {
    // The handler does not get its own error
    const isOwn = handlerFailure !== undefined && handlerFailure.error === error
    if (workflowErrorHandler && !isOwn && !hasEnded(outer)) {
      // A step that ran out of time can still end while the handler runs
      const before = result
      const handlerResult = await workflowErrorHandler(error as Error, createContext(current))
      return endWith(handlerResult, before)
    }
    throw error
  }
}

/** How often the error handler of a step is asked before its error ends the workflow */
const MAX_HANDLER_CALLS = 100

/**
 * Ask the error handler of a step what to do, and again for each retry() that fails. Any other error
 * of the handler, such as that of abort(), ends the workflow.
 */
async function handleStepError(
  step: StepDefinition,
  input: unknown,
  result: Record<string, unknown>,
  createContext: (stepName?: string) => StepContext,
  scope: Scope,
  error: Error
): Promise<Record<string, unknown>> {
  // The handler decides on every attempt itself
  const { retry: _retry, ...once } = step
  let currentError = error

  for (let call = 0; call < MAX_HANDLER_CALLS; call++) {
    assertRunning(scope)
    let retried: Record<string, unknown> | undefined
    const failures = new Set<unknown>()

    const ctx: StepContext = {
      ...createContext(step.name),
      retry: async () => {
        assertRunning(scope)
        try {
          return (retried = await executeStep(once, input, result, createContext, scope))
        } catch (failure) {
          failures.add(failure)
          throw failure
        }
      },
    }

    try {
      const handled = await step.errorHandler!(currentError, ctx)
      if (retried) return retried
      if (handled && typeof handled === 'object' && '__skip' in handled) {
        return { ...result, ...(handled as unknown as { result: object }).result }
      }
      return { ...result, ...(handled as Record<string, unknown> | undefined) }
    } catch (failure) {
      if (!failures.has(failure)) throw failure
      currentError = failure as Error
    }
  }
  throw currentError
}

/**
 * Execute a single step
 */
async function executeStep(
  step: StepDefinition,
  input: unknown,
  currentResult: Record<string, unknown>,
  createContext: (stepName?: string) => StepContext,
  scope: Scope,
  defaultRetryConfig?: RetryConfig
): Promise<Record<string, unknown>> {
  const run = (inner: Scope) =>
    runStep(step, input, currentResult, createContext, inner, defaultRetryConfig)
  // A step limits the time itself, for each attempt
  const isGroup = step.type !== 'step'
  return isGroup && step.timeout ? withTimeout(run, step.timeout, step.type, scope) : run(scope)
}

async function runStep(
  step: StepDefinition,
  input: unknown,
  currentResult: Record<string, unknown>,
  createContext: (stepName?: string) => StepContext,
  scope: Scope,
  defaultRetryConfig?: RetryConfig
): Promise<Record<string, unknown>> {
  let result = { ...currentResult }
  const retryConfig = step.retry || defaultRetryConfig

  switch (step.type) {
    case 'step': {
      const execute = async () => {
        const ctx = createContext(step.name)
        const stepInput = Object.keys(result).length > 0 ? result : input
        const stepResult = await step.fn!(stepInput, ctx)
        return { ...result, ...(stepResult as Record<string, unknown>) }
      }

      let executeWithTimeout = execute
      if (step.timeout) {
        executeWithTimeout = () => withTimeout(execute, step.timeout!, step.name, scope)
      }

      if (retryConfig) {
        result = await withRetry(executeWithTimeout, retryConfig, scope)
      } else {
        result = await executeWithTimeout()
      }
      break
    }

    case 'parallel': {
      const stepInput = Object.keys(result).length > 0 ? result : input
      const results = await allBranches(step.parallelSteps!, scope, async (ps, branch) => {
        const ctx = createContext(ps.name)
        const run = async () => ps.fn(stepInput, ctx)
        return retryConfig ? withRetry(run, retryConfig, branch) : run()
      })
      step.parallelSteps!.forEach(({ name }, i) => (result[name] = results[i]))
      break
    }

    case 'conditional': {
      const ctx = createContext()
      const conditionResult = await step.conditional!.condition(ctx)

      if (conditionResult) {
        const thenResult = await executeInside(step.conditional!.thenBranch, result, scope)
        result = { ...result, ...(thenResult as Record<string, unknown>) }
      } else if (step.conditional!.elseBranch) {
        const elseBranch = step.conditional!.elseBranch
        if (elseBranch instanceof WorkflowBuilder) {
          const elseResult = await executeInside(elseBranch, result, scope)
          result = { ...result, ...(elseResult as Record<string, unknown>) }
        } else {
          const elseResult = await (elseBranch as StepFunction<unknown, unknown>)(result, ctx)
          result = { ...result, ...(elseResult as Record<string, unknown>) }
        }
      }
      break
    }

    case 'loop': {
      const { condition, body, options } = step.loop!
      const maxIterations = options?.maxIterations ?? Infinity
      let iterations = 0

      while (true) {
        assertRunning(scope)
        // Let the timer of the limit run if the steps never wait for anything
        if (iterations % 100 === 99 && hasLimit(scope)) await sleep(0)
        const ctx = createContext()
        ctx.result = result
        const shouldContinue = await condition(ctx)

        if (!shouldContinue) break

        iterations++
        if (iterations > maxIterations) {
          if (options?.throwOnMaxIterations) {
            throw new Error(`Max iterations exceeded: loop exceeded ${maxIterations} iterations`)
          }
          break
        }

        const loopResult = await executeInside(body, result, scope)
        result = { ...result, ...(loopResult as Record<string, unknown>) }
      }
      break
    }

    case 'forEach': {
      const { itemsSelector, body, options } = step.forEach!
      const ctx = createContext()
      ctx.result = result
      const items = itemsSelector(ctx)

      if (items.length === 0) {
        break
      }

      const concurrency = options?.concurrency ?? 1
      const forEachResults: unknown[] = []

      if (concurrency === 1) {
        // Sequential execution
        for (let i = 0; i < items.length; i++) {
          assertRunning(scope)
          const item = items[i]
          const itemInput = { item, index: i }
          const itemResult = await executeInside(body, itemInput, scope)
          forEachResults.push(itemResult)
        }
      } else {
        // Parallel execution with concurrency limit
        const chunks: unknown[][] = []
        for (let i = 0; i < items.length; i += concurrency) {
          chunks.push(items.slice(i, i + concurrency))
        }

        let index = 0
        for (const chunk of chunks) {
          assertRunning(scope)
          const chunkResults = await allBranches(chunk, scope, (item, branch) =>
            executeInside(body, { item, index: index++ }, branch)
          )
          forEachResults.push(...chunkResults)
        }
      }

      result = { ...result, forEachResults }
      break
    }
  }

  return result
}

// ============================================================================
// Factory Function
// ============================================================================

/**
 * Create a new workflow builder
 *
 * @param name - Workflow name (required)
 * @returns WorkflowBuilder instance
 *
 * @example
 * ```typescript
 * const orderWorkflow = workflow('order-process')
 *   .step('validate', async (input) => ({ valid: true }))
 *   .step('charge', async (input) => ({ charged: true }))
 *   .build()
 *
 * const result = await orderWorkflow.execute({ orderId: '123' })
 * ```
 */
export function workflow<TInput = unknown, TOutput = unknown>(
  name: string
): WorkflowBuilder<TInput, TOutput> {
  return new WorkflowBuilder<TInput, TOutput>(name)
}

// Re-export for convenience
export { workflow as default }
