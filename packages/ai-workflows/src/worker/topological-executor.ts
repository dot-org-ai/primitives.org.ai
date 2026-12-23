/**
 * TopologicalExecutor - Parallel step execution based on dependency graph
 *
 * Executes workflow steps in parallel while respecting dependency ordering.
 * Uses topological sort to determine execution levels and runs steps
 * within each level concurrently.
 *
 * Features:
 * - Parallel execution of independent steps
 * - Durable execution via Cloudflare Workflows step.do()
 * - Progress callbacks for monitoring
 * - Error handling with rollback support
 * - Visualization helpers for debugging
 *
 * @example
 * ```typescript
 * import { TopologicalExecutor, DurableGraph } from 'ai-workflows/worker'
 *
 * // Create executor with steps
 * const executor = new TopologicalExecutor()
 *   .addStep('fetch-user', [], async (input) => {
 *     return { userId: input.id }
 *   })
 *   .addStep('fetch-orders', ['fetch-user'], async (input, results) => {
 *     return { orders: [] }
 *   })
 *   .addStep('fetch-prefs', ['fetch-user'], async (input, results) => {
 *     return { prefs: {} }
 *   })
 *   .addStep('aggregate', ['fetch-orders', 'fetch-prefs'], async (input, results) => {
 *     return { ...results['fetch-orders'], ...results['fetch-prefs'] }
 *   })
 *
 * // Execute with durable workflow
 * const result = await executor.run(step, { id: 'user-123' })
 * ```
 *
 * @example Run a WorkflowBuilder definition
 * ```typescript
 * const graph = DurableGraph.fromBuilder(builder)
 * const executor = new TopologicalExecutor(graph, { continueOnError: true })
 *
 * await executor.run(step, input) // Cloudflare Workflows: each step is checkpointed
 * await executor.run(input) // In process: nothing is persisted
 * ```
 *
 * @packageDocumentation
 */

import {
  DependencyGraph,
  CircularDependencyError,
  type DependencyType,
} from '../dependency-graph.js'

import {
  topologicalSort,
  getExecutionLevels,
  CycleDetectedError,
  type SortableNode,
  type ExecutionLevel,
} from '../graph/topological-sort.js'

import { createInMemoryDurableExecution, DurableStepError } from '../durable-execution.js'
import { parseDuration } from '../durable-duration.js'
import { setLocalTimeout } from '../local-timer.js'
import {
  assertMaxConcurrency,
  runSchedule,
  type DependencyTimeoutError,
  type ScheduleOptions,
} from './step-scheduler.js'
import { localSteps, runStep } from './run-step.js'
import { StepContext, type WorkflowStep, type StepConfig } from './durable-step.js'
import type {
  BuiltWorkflow,
  ExecutionContext as BuilderExecutionContext,
  StepDefinition as BuilderStepDefinition,
  WorkflowBuilderConfig,
} from './workflow-builder.js'

export type { ExecutionLevel } from '../graph/topological-sort.js'

// ============================================================================
// Types
// ============================================================================

/**
 * Function signature for step execution
 */
export type StepExecutor<TInput = unknown, TOutput = unknown> = (
  input: TInput,
  previousResults: Record<string, unknown>,
  context: ExecutionContext
) => Promise<TOutput>

/**
 * Definition of a step in the execution graph
 */
export interface StepDefinition<TInput = unknown, TOutput = unknown> {
  /** Unique step identifier */
  id: string
  /** IDs of steps this step depends on */
  dependencies: string[]
  /** The step function to execute */
  executor: StepExecutor<TInput, TOutput>
  /** Optional step configuration (retries, timeout) */
  config: StepConfig | undefined
  /** Dependency types (hard/soft) */
  dependencyTypes: Record<string, DependencyType> | undefined
  /** How long to wait for a dependency, by its ID. See `DependencyOptions.timeout`. */
  dependencyTimeouts?: Record<string, string | number>
  /** Produces a replacement result once the step has failed and used up its retries */
  onError?: (
    error: Error,
    input: TInput,
    previousResults: Record<string, unknown>,
    context: ExecutionContext
  ) => unknown
}

/**
 * Context provided during step execution
 */
export interface ExecutionContext {
  /** Current step ID */
  stepId: string
  /** Current execution level */
  level: number
  /** Total number of levels */
  totalLevels: number
  /** Steps completed so far */
  completedSteps: string[]
  /**
   * Attempt number for this step, from 1. In `onError`, that of the last attempt, or 0 if the Worker
   * restarted after it.
   */
  attempt: number
  /** Nested durable operations and sleep */
  step: StepContext
}

/**
 * Progress callback for monitoring execution
 */
export interface ProgressCallback {
  /** Called when a level starts */
  onLevelStart?: (level: number, steps: string[]) => void
  /** Called when a step starts */
  onStepStart?: (stepId: string, level: number) => void
  /** Called when a step completes */
  onStepComplete?: (stepId: string, level: number, result: unknown, duration: number) => void
  /** Called when a step fails */
  onStepError?: (stepId: string, level: number, error: Error) => void
  /** Called when a level completes */
  onLevelComplete?: (level: number, results: Record<string, unknown>) => void
}

/** Overall outcome of a run. `partial` means some steps succeeded and others did not. */
export type ExecutionStatus = 'complete' | 'partial' | 'failed'

/**
 * Outcome of a single step
 */
export interface StepExecutionResult<TOutput = unknown> {
  stepId: string
  status: 'complete' | 'failed'
  /** Step output, when it completed */
  result?: TOutput
  /** Failure, when it did not */
  error?: Error
  startTime: number
  endTime: number
  /** Milliseconds, including retries */
  duration: number
}

/**
 * Timing and status of a run
 */
export interface ExecutionMeta {
  levels: Array<{ level: number; duration: number; steps: string[] }>
  totalDuration: number
  status: ExecutionStatus
  /** Outcome of each step that ran, keyed by step ID */
  steps?: Record<string, StepExecutionResult>
}

/**
 * Details reported alongside the step outputs
 */
export interface ExecutionReport<T = Record<string, unknown>> {
  /** All step results keyed by step ID */
  results: T
  /** Results of the steps that succeeded. The same values as `results`. */
  partialResults: Partial<T>
  /** Execution metrics */
  metrics: {
    totalDuration: number
    levelDurations: number[]
    stepDurations: Record<string, number>
    parallelEfficiency: number
  }
  status: ExecutionStatus
  /** Steps with a result, including those restored from a checkpoint */
  succeeded: string[]
  /** Steps that threw, or whose hard dependency timed out */
  failed: string[]
  /** Steps that never ran because a hard dependency failed or was blocked */
  blocked: string[]
  /** The same steps as `blocked` */
  skippedSteps: string[]
  /** Errors keyed by the ID of the failed step */
  errors: Record<string, Error>
  /** One path from a root, through a failed step, to each last step it blocked */
  affectedChains: string[][]
  /** Execution order (actual order steps completed in) */
  executionOrder: string[]
}

/**
 * Result of executing the graph: step outputs keyed by step ID, plus `_meta`.
 *
 * Report fields share this object with the step outputs. If a step ID matches a
 * report field such as `status`, read its output from `results` instead.
 */
export type ExecutionResult<T = Record<string, unknown>> = T & {
  _meta: ExecutionMeta
} & Partial<ExecutionReport<T>>

/** An {@link ExecutionResult} returned by a run, with every report field present */
export type GraphRunResult<T = Record<string, unknown>> = ExecutionResult<T> & ExecutionReport<T>

/**
 * What will run, and in which order
 */
export interface ExecutionPlan {
  levels: Array<{ level: number; steps: string[] }>
  totalSteps: number
  /** Size of the largest level */
  maxParallelism: number
  /** Longest dependency chain, from root to leaf */
  criticalPath: string[]
}

/**
 * Progress of a run. Contains only step IDs and outputs, so it can be stored and
 * passed to {@link ExecutorConfig.resumeFrom} if the outputs are serializable.
 */
export interface ExecutionSnapshot {
  completedSteps: string[]
  failedSteps: string[]
  blockedSteps: string[]
  results: Record<string, unknown>
}

/**
 * Configuration for TopologicalExecutor
 */
export interface ExecutorConfig {
  /** Continue execution on step failure (for soft dependencies) */
  continueOnError?: boolean
  /**
   * Maximum number of steps running at once (default: unlimited). A step keeps its
   * place while it retries, and while it runs on after a dependency timeout.
   */
  maxConcurrency?: number
  /** Progress callbacks */
  progress?: ProgressCallback
  /** Config of the steps that have none. Without `retries`, Workflows adds 5: see `StepConfig`. */
  defaultStepConfig?: StepConfig
  /**
   * Keep completed results on this executor, so that calling `run(input)` again
   * resumes instead of repeating them. Use one executor per logical run: results
   * are kept even if the input changes. Ignored when a workflow step is supplied,
   * because Cloudflare Workflows checkpoints each instance itself.
   */
  enableCheckpoints?: boolean
  /** Treat the steps completed in this snapshot as done, and run the rest */
  resumeFrom?: Pick<ExecutionSnapshot, 'completedSteps' | 'results'>
}

/** Mutable state of one run */
interface RunState {
  results: Record<string, unknown>
  completed: Set<string>
  errors: Map<string, Error>
  blocked: Set<string>
}

const emptyRunState = (): RunState => ({
  results: {},
  completed: new Set(),
  errors: new Map(),
  blocked: new Set(),
})

const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error))

const isWorkflowStep = (value: unknown): value is WorkflowStep =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as WorkflowStep).do === 'function' &&
  typeof (value as WorkflowStep).sleep === 'function'

/** Rejects if one attempt takes too long. As in Workflows, the attempt itself is not cancelled. */
async function withTimeout<T>(
  name: string,
  timeout: number,
  attempt: () => Promise<T>
): Promise<T> {
  let cancel!: () => void
  const expired = new Promise<never>((_resolve, reject) => {
    cancel = setLocalTimeout(
      () => reject(new Error(`Step "${name}" timed out after ${timeout}ms`)),
      timeout
    )
  })
  try {
    return await Promise.race([attempt(), expired])
  } finally {
    cancel()
  }
}

/** Runs steps in this process. Honors retries and timeouts, and persists nothing. */
function createLocalWorkflowStep(): WorkflowStep {
  const execution = createInMemoryDurableExecution()
  const local: WorkflowStep = {
    async do<T>(
      name: string,
      configOrCallback: StepConfig | (() => Promise<T>),
      maybeCallback?: () => Promise<T>
    ): Promise<T> {
      const [config, callback] =
        typeof configOrCallback === 'function'
          ? [{}, configOrCallback]
          : [configOrCallback, maybeCallback!]
      const { retries, timeout } = config
      const attempt =
        timeout === undefined ? callback : () => withTimeout(name, parseDuration(timeout), callback)
      try {
        // Workflows counts retries. The in-memory adapter counts total attempts.
        return await execution.step(
          name,
          retries ? { retries: { ...retries, limit: retries.limit + 1 } } : {},
          attempt
        )
      } catch (error) {
        throw error instanceof DurableStepError ? error.cause : error
      }
    },
    sleep: (_name, duration) => execution.sleep(duration),
    sleepUntil: (_name, timestamp) => execution.sleepUntil(new Date(timestamp)),
  }
  localSteps.add(local)
  return local
}

/**
 * Store each wait's outcome in a durable step. Without it, a replay would find the
 * dependency already complete and could take the other branch.
 */
function recordWaitIn(workflowStep: WorkflowStep): NonNullable<ScheduleOptions['recordWait']> {
  return (name, timeout, wait) =>
    workflowStep.do(
      name,
      // Outlast the wait itself, whatever the Workflows default timeout is
      { retries: { limit: 5, delay: 1_000 }, timeout: timeout + 60_000 },
      wait
    )
}

// ============================================================================
// TopologicalExecutor
// ============================================================================

/**
 * TopologicalExecutor - Execute steps in parallel based on dependency graph
 *
 * Provides parallel execution of workflow steps while respecting dependencies.
 * Steps at the same execution level run concurrently, while levels execute
 * sequentially.
 */
export class TopologicalExecutor<TInput = unknown> {
  private steps: Map<string, StepDefinition> = new Map()
  private config: ExecutorConfig
  private state: RunState = emptyRunState()

  constructor(config?: ExecutorConfig)
  /** Execute the steps of a graph. `config` overrides the graph's own. */
  constructor(graph: DurableGraph<TInput>, config?: ExecutorConfig)
  constructor(graphOrConfig: DurableGraph<TInput> | ExecutorConfig = {}, config?: ExecutorConfig) {
    if (graphOrConfig instanceof DurableGraph) {
      this.config = { ...graphOrConfig.config, ...config }
      for (const step of graphOrConfig.getSteps()) this.steps.set(step.id, step)
    } else {
      this.config = graphOrConfig
    }
    assertMaxConcurrency(this.config.maxConcurrency)
  }

  /**
   * Add a complete step definition, replacing any step with the same ID
   */
  addDefinition(definition: StepDefinition): this {
    this.steps.set(definition.id, definition)
    return this
  }

  /**
   * Get all step definitions in the order they were added
   */
  getSteps(): StepDefinition[] {
    return Array.from(this.steps.values())
  }

  /**
   * Get a step definition by ID
   */
  getStep(id: string): StepDefinition | undefined {
    return this.steps.get(id)
  }

  /**
   * Get the number of steps
   */
  getStepCount(): number {
    return this.steps.size
  }

  /**
   * Get the size of the largest level
   */
  getMaxParallelism(): number {
    return Math.max(0, ...this.getExecutionLevels().map((level) => level.nodes.length))
  }

  /**
   * Get the longest dependency chain, counted in steps, from root to leaf
   */
  getCriticalPath(): string[] {
    const levels = this.getExecutionLevels()
    const last = levels.at(-1)?.nodes[0]
    return last === undefined ? [] : this.longestPathTo(last, levels)
  }

  /**
   * Describe what `run` will do
   */
  getExecutionPlan(): ExecutionPlan {
    return {
      levels: this.getExecutionLevels().map(({ level, nodes }) => ({ level, steps: nodes })),
      totalSteps: this.getStepCount(),
      maxParallelism: this.getMaxParallelism(),
      criticalPath: this.getCriticalPath(),
    }
  }

  /**
   * Get the progress of the current or most recent run
   */
  getStateSnapshot(): ExecutionSnapshot {
    return {
      completedSteps: [...this.state.completed],
      failedSteps: [...this.state.errors.keys()],
      blockedSteps: [...this.state.blocked],
      results: { ...this.state.results },
    }
  }

  /**
   * Add a step to the executor
   *
   * @param id - Unique step identifier
   * @param dependencies - IDs of steps this step depends on
   * @param executor - Function to execute
   * @param config - Optional step configuration
   * @returns this (for chaining)
   */
  addStep<TOutput>(
    id: string,
    dependencies: string[],
    executor: StepExecutor<TInput, TOutput>,
    config?: StepConfig
  ): this {
    this.steps.set(id, {
      id,
      dependencies,
      executor: executor as StepExecutor,
      config: config ?? this.config.defaultStepConfig,
      dependencyTypes: undefined,
    })
    return this
  }

  /**
   * Add a step, giving the type and timeout of each dependency
   */
  addStepWithTypes<TOutput>(
    id: string,
    dependencies: Array<{ id: string; type?: DependencyType; timeout?: string | number }>,
    executor: StepExecutor<TInput, TOutput>,
    config?: StepConfig
  ): this {
    const depIds = dependencies.map((d) => d.id)
    const depTypes: Record<string, DependencyType> = {}
    const depTimeouts: Record<string, string | number> = {}
    for (const dep of dependencies) {
      depTypes[dep.id] = dep.type ?? 'hard'
      if (dep.timeout !== undefined) depTimeouts[dep.id] = dep.timeout
    }

    this.steps.set(id, {
      id,
      dependencies: depIds,
      executor: executor as StepExecutor,
      config: config ?? this.config.defaultStepConfig,
      dependencyTypes: depTypes,
      dependencyTimeouts: depTimeouts,
    })
    return this
  }

  /**
   * Get the dependency graph
   */
  getGraph(): DependencyGraph {
    const graph = new DependencyGraph()

    // Add nodes in topological order to ensure dependencies exist
    const nodes: SortableNode[] = Array.from(this.steps.values()).map((s) => ({
      id: s.id,
      dependencies: s.dependencies,
    }))

    const sorted = topologicalSort(nodes)
    if (sorted.hasCycle) {
      throw new CycleDetectedError(sorted.cyclePath ?? ['unknown'])
    }

    // Add nodes without dependencies first
    for (const id of sorted.order) {
      const step = this.steps.get(id)!
      if (step.dependencies.length === 0) {
        graph.addNode(id)
      }
    }

    // Add nodes with dependencies
    for (const id of sorted.order) {
      const step = this.steps.get(id)!
      if (step.dependencies.length > 0) {
        const firstDep = step.dependencies[0]
        const depType = firstDep !== undefined ? step.dependencyTypes?.[firstDep] ?? 'hard' : 'hard'
        graph.addNode(id, {
          dependsOn: step.dependencies,
          type: depType,
        })
      }
    }

    return graph
  }

  /**
   * Get execution levels for parallel execution
   */
  getExecutionLevels(): ExecutionLevel[] {
    const nodes: SortableNode[] = Array.from(this.steps.values()).map((s) => ({
      id: s.id,
      dependencies: s.dependencies,
    }))
    return getExecutionLevels(nodes)
  }

  /**
   * Validate the graph (check for cycles, missing deps)
   */
  validate(): { valid: boolean; errors: string[] } {
    const errors: string[] = []

    const nodes: SortableNode[] = Array.from(this.steps.values()).map((s) => ({
      id: s.id,
      dependencies: s.dependencies,
    }))

    // Check for cycles
    const result = topologicalSort(nodes)
    if (result.hasCycle) {
      errors.push(`Circular dependency detected: ${result.cyclePath?.join(' -> ')}`)
    }

    // Check for missing dependencies
    const stepIds = new Set(this.steps.keys())
    for (const step of this.steps.values()) {
      for (const dep of step.dependencies) {
        if (!stepIds.has(dep)) {
          errors.push(`Step '${step.id}' depends on missing step '${dep}'`)
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    }
  }

  /**
   * Execute the graph with durable semantics
   *
   * Each step runs in `workflowStep.do()` under its own ID, so when Cloudflare
   * replays an instance, completed steps return their stored output.
   *
   * @param workflowStep - Cloudflare Workflows step object
   * @param input - Input to pass to all steps
   * @returns Step outputs keyed by step ID, plus an execution report
   */
  run(workflowStep: WorkflowStep, input: TInput): Promise<GraphRunResult>

  /**
   * Execute the graph in this process, without durability
   *
   * Retries and step timeouts apply as in Workflows: a timeout covers one attempt
   * and does not cancel it, so a timed-out attempt can overlap its retry. There are
   * no defaults, so a step without `retries` runs once and one without `timeout` can
   * run forever.
   *
   * @param input - Input to pass to all steps
   */
  run(input: TInput): Promise<GraphRunResult>

  async run(...args: [WorkflowStep, TInput] | [TInput]): Promise<GraphRunResult> {
    // A lone workflow step is a durable run without input, not an input.
    const durable = args.length > 1 || isWorkflowStep(args[0])
    const workflowStep = durable ? (args[0] as WorkflowStep) : createLocalWorkflowStep()
    const input = (durable ? args[1] : args[0]) as TInput

    const validation = this.validate()
    if (!validation.valid) {
      throw new Error(`Invalid execution graph: ${validation.errors.join(', ')}`)
    }

    const state = this.startState(durable)
    const { results, completed, errors, blocked } = state
    const levels = this.getExecutionLevels()
    const steps: Record<string, StepExecutionResult> = {}
    const levelStarts = new Map<number, number>()
    const levelMetrics: ExecutionMeta['levels'] = []
    const executionOrder: string[] = []
    const startTime = Date.now()

    const recordStep = (
      outcome: Pick<StepExecutionResult, 'stepId' | 'status' | 'result' | 'error'>,
      stepStartTime: number
    ): number => {
      const endTime = Date.now()
      const duration = endTime - stepStartTime
      steps[outcome.stepId] = { ...outcome, startTime: stepStartTime, endTime, duration }
      return duration
    }
    const failStep = (stepId: string, level: number, error: Error, stepStartTime: number) => {
      recordStep({ stepId, status: 'failed', error }, stepStartTime)
      errors.set(stepId, error)
      this.config.progress?.onStepError?.(stepId, level, error)
      if (!this.config.continueOnError) throw error
    }

    // Rejects as soon as one step fails, unless continueOnError records the failure instead
    await runSchedule({
      levels,
      maxConcurrency: this.config.maxConcurrency,
      dependencies: (stepId) => {
        const step = this.steps.get(stepId)!
        return step.dependencies.map((id) => ({
          id,
          soft: step.dependencyTypes?.[id] === 'soft',
          timeout: step.dependencyTimeouts?.[id],
        }))
      },
      isDone: (stepId) => completed.has(stepId),
      shouldRun: (stepId) => {
        const dependencies = this.hardDependencies(this.steps.get(stepId)!)
        const satisfied = dependencies.every((dep) => completed.has(dep))
        if (!satisfied) blocked.add(stepId)
        return satisfied
      },
      onDependencyTimeout: (error: DependencyTimeoutError, level) =>
        failStep(error.step, level, error, Date.now()),
      ...(durable && { recordWait: recordWaitIn(workflowStep) }),
      onLevelStart: ({ level, nodes }) => {
        levelStarts.set(level, Date.now())
        this.config.progress?.onLevelStart?.(level, nodes)
      },
      onLevelComplete: ({ level, nodes }) => {
        const duration = Date.now() - levelStarts.get(level)!
        levelMetrics.push({ level, duration, steps: nodes })
        this.config.progress?.onLevelComplete?.(level, results)
      },
      run: async (stepId, level) => {
        const stepStartTime = Date.now()
        this.config.progress?.onStepStart?.(stepId, level)

        let result: unknown
        try {
          result = await this.executeStep(workflowStep, this.steps.get(stepId)!, input, results, {
            stepId,
            level,
            totalLevels: levels.length,
            completedSteps: [...completed],
          })
        } catch (thrown) {
          return failStep(stepId, level, toError(thrown), stepStartTime)
        }

        const duration = recordStep({ stepId, status: 'complete', result }, stepStartTime)
        results[stepId] = result
        completed.add(stepId)
        executionOrder.push(stepId)
        this.config.progress?.onStepComplete?.(stepId, level, result, duration)
      },
    })
    // A step that outlives a dependency timeout can finish its level after later ones
    levelMetrics.sort((a, b) => a.level - b.level)

    const totalDuration = Date.now() - startTime
    const stepDurations = Object.fromEntries(
      Object.values(steps).map(({ stepId, duration }) => [stepId, duration])
    )
    const sequentialTime = Object.values(stepDurations).reduce((a, b) => a + b, 0)
    const status: ExecutionStatus =
      errors.size === 0 ? 'complete' : completed.size === 0 ? 'failed' : 'partial'

    const report: ExecutionReport = {
      results,
      partialResults: results,
      metrics: {
        totalDuration,
        levelDurations: levelMetrics.map(({ duration }) => duration),
        stepDurations,
        parallelEfficiency:
          sequentialTime > 0 && totalDuration > 0 ? sequentialTime / totalDuration : 1,
      },
      status,
      succeeded: [...completed],
      failed: [...errors.keys()],
      blocked: [...blocked],
      skippedSteps: [...blocked],
      errors: Object.fromEntries(errors),
      affectedChains: this.affectedChains(state, levels),
      executionOrder,
    }

    return {
      ...results,
      ...report,
      _meta: { levels: levelMetrics, totalDuration, status, steps },
    }
  }

  /** Begin a run, carrying over completed steps when resuming */
  private startState(durable: boolean): RunState {
    const previous =
      this.config.enableCheckpoints && !durable && this.state.completed.size > 0
        ? this.getStateSnapshot()
        : this.config.resumeFrom
    const state = emptyRunState()
    for (const stepId of previous?.completedSteps ?? []) {
      if (!this.steps.has(stepId)) continue
      state.completed.add(stepId)
      state.results[stepId] = previous?.results[stepId]
    }
    this.state = state
    return state
  }

  private hardDependencies(step: StepDefinition): string[] {
    return step.dependencies.filter((dep) => (step.dependencyTypes?.[dep] ?? 'hard') === 'hard')
  }

  /** Walk back from a step, always through a dependency on the level directly below */
  private longestPathTo(stepId: string, levels: ExecutionLevel[]): string[] {
    const levelOf = new Map(levels.flatMap(({ level, nodes }) => nodes.map((id) => [id, level])))
    const path = [stepId]
    for (let level = levelOf.get(stepId)! - 1; level >= 0; level--) {
      const dependencies = this.steps.get(path[0]!)!.dependencies
      path.unshift(dependencies.find((dep) => levelOf.get(dep) === level)!)
    }
    return path
  }

  /**
   * Report one chain per failed step and last blocked step. Listing every path
   * would grow exponentially with the depth of the graph.
   */
  private affectedChains({ errors, blocked }: RunState, levels: ExecutionLevel[]): string[][] {
    const chains: string[][] = []
    for (const failed of errors.keys()) {
      const queue = [this.longestPathTo(failed, levels)]
      const seen = new Set([failed])
      for (const chain of queue) {
        const dependents = [...blocked].filter((id) =>
          this.hardDependencies(this.steps.get(id)!).includes(chain.at(-1)!)
        )
        if (dependents.length === 0) chains.push(chain)
        for (const dependent of dependents) {
          if (seen.has(dependent)) continue
          seen.add(dependent)
          queue.push([...chain, dependent])
        }
      }
    }
    return chains
  }

  /**
   * Execute a single step with durability
   */
  private async executeStep(
    workflowStep: WorkflowStep,
    step: StepDefinition,
    input: TInput,
    previousResults: Record<string, unknown>,
    position: Omit<ExecutionContext, 'attempt' | 'step'>
  ): Promise<unknown> {
    const config = step.config ?? this.config.defaultStepConfig
    let attempt = 0
    const createContext = (): ExecutionContext => ({
      ...position,
      attempt,
      step: new StepContext(
        workflowStep,
        step.id,
        config,
        attempt,
        localSteps.has(workflowStep) ? 0 : undefined
      ),
    })
    // Workflows passes the number of the attempt, which a restart of the Worker does not reset
    const execute = async (context?: { attempt?: number }) => {
      attempt = context?.attempt ?? attempt + 1
      return step.executor(input, previousResults, createContext())
    }

    try {
      return await runStep(workflowStep, step.id, config, execute)
    } catch (error) {
      const { onError } = step
      if (!onError) throw error
      // Its own durable step, so a replay does not handle the same failure twice
      return workflowStep.do(`${step.id}:on-error`, async () =>
        onError(toError(error), input, previousResults, createContext())
      )
    }
  }

  /**
   * Visualize the execution graph as DOT format
   */
  toDot(): string {
    const graph = this.getGraph()
    return graph.toDot()
  }

  /**
   * Get graph as JSON for debugging
   */
  toJSON(): { steps: StepDefinition[]; levels: ExecutionLevel[] } {
    return {
      steps: Array.from(this.steps.values()),
      levels: this.getExecutionLevels(),
    }
  }
}

// ============================================================================
// DurableGraph
// ============================================================================

/**
 * DurableGraph - Dependency graph with durable execution support
 *
 * Extends DependencyGraph with execution capabilities using Cloudflare
 * Workflows durability. Provides a higher-level API for building and
 * executing workflow step graphs.
 *
 * @example
 * ```typescript
 * const graph = new DurableGraph<{ userId: string }>()
 *   .node('fetch-user', async (input) => {
 *     return await fetchUser(input.userId)
 *   })
 *   .node('fetch-orders', ['fetch-user'], async (input, results) => {
 *     return await fetchOrders(results['fetch-user'].id)
 *   })
 *
 * const result = await graph.execute(step, { userId: '123' })
 * ```
 */
export class DurableGraph<TInput = unknown> {
  /** Defaults for executors created from this graph */
  readonly config: ExecutorConfig
  private executor: TopologicalExecutor<TInput>
  private nodeMetadata: Map<string, { description?: string; tags?: string[] }> = new Map()

  constructor(config: ExecutorConfig = {}) {
    this.config = config
    this.executor = new TopologicalExecutor<TInput>(config)
  }

  /**
   * Create a graph from a workflow builder. Builds the workflow, so it throws if
   * the definition is invalid.
   */
  static fromBuilder<TInput = unknown>(
    builder: { build(): BuiltWorkflow },
    config?: ExecutorConfig
  ): DurableGraph<TInput> {
    return DurableGraph.fromBuilt<TInput>(builder.build(), config)
  }

  /**
   * Create a graph from a built workflow
   *
   * Keeps step functions, dependencies and their types, retry and timeout
   * settings (including workflow-wide defaults) and error handlers. Triggers
   * decide when a workflow starts, so they are not part of the graph.
   */
  static fromBuilt<TInput = unknown>(
    workflow: BuiltWorkflow,
    config?: ExecutorConfig
  ): DurableGraph<TInput> {
    const graph = new DurableGraph<TInput>(config)
    for (const step of workflow.steps) {
      graph.executor.addDefinition(fromBuilderStep(step, workflow.metadata))
    }
    return graph
  }

  /**
   * Add a step. The same as `node()`, with the dependencies after the function.
   */
  addStep<TOutput>(
    id: string,
    executor: StepExecutor<TInput, TOutput>,
    dependencies: string[] = [],
    config?: StepConfig
  ): this {
    this.executor.addStep(id, dependencies, executor, config)
    return this
  }

  /**
   * Get all step definitions in the order they were added
   */
  getSteps(): StepDefinition[] {
    return this.executor.getSteps()
  }

  /**
   * Get a step definition by ID
   */
  getStep(id: string): StepDefinition | undefined {
    return this.executor.getStep(id)
  }

  /**
   * Get the IDs of the steps that a step depends on
   */
  getDependencies(id: string): string[] {
    return [...(this.getStep(id)?.dependencies ?? [])]
  }

  /**
   * Get execution levels. The same as `levels()`.
   */
  getExecutionLevels(): ExecutionLevel[] {
    return this.executor.getExecutionLevels()
  }

  /**
   * Add a node (step) to the graph
   *
   * @param id - Unique node identifier
   * @param executor - Function to execute (if no dependencies)
   */
  node<TOutput>(id: string, executor: StepExecutor<TInput, TOutput>): this

  /**
   * Add a node with dependencies
   *
   * @param id - Unique node identifier
   * @param dependencies - IDs of nodes this node depends on
   * @param executor - Function to execute
   */
  node<TOutput>(id: string, dependencies: string[], executor: StepExecutor<TInput, TOutput>): this

  /**
   * Add a node with dependencies and config
   *
   * @param id - Unique node identifier
   * @param dependencies - IDs of nodes this node depends on
   * @param executor - Function to execute
   * @param config - Step configuration
   */
  node<TOutput>(
    id: string,
    dependencies: string[],
    executor: StepExecutor<TInput, TOutput>,
    config: StepConfig
  ): this

  /**
   * Implementation of node() overloads
   */
  node<TOutput>(
    id: string,
    depsOrExecutor: string[] | StepExecutor<TInput, TOutput>,
    executorOrConfig?: StepExecutor<TInput, TOutput> | StepConfig,
    maybeConfig?: StepConfig
  ): this {
    if (typeof depsOrExecutor === 'function') {
      // node(id, executor)
      this.executor.addStep(id, [], depsOrExecutor)
    } else if (typeof executorOrConfig === 'function') {
      // node(id, deps, executor) or node(id, deps, executor, config)
      this.executor.addStep(id, depsOrExecutor, executorOrConfig, maybeConfig)
    }
    return this
  }

  /**
   * Add metadata to a node
   */
  describe(id: string, metadata: { description?: string; tags?: string[] }): this {
    this.nodeMetadata.set(id, metadata)
    return this
  }

  /**
   * Get execution levels
   */
  levels(): ExecutionLevel[] {
    return this.executor.getExecutionLevels()
  }

  /**
   * Validate the graph
   *
   * @param options.strict - Throw on a missing dependency instead of returning it in `errors`
   * @throws CircularDependencyError if the graph has a cycle, with the cycle in `cyclePath`
   * @throws MissingNodeError in strict mode, if a step depends on one that does not exist
   */
  validate(options: { strict?: boolean } = {}): { valid: boolean; errors: string[] } {
    const { hasCycle, cyclePath } = topologicalSort(this.getSteps(), options)
    if (hasCycle) throw new CircularDependencyError(cyclePath ?? ['unknown'])
    return this.executor.validate()
  }

  /**
   * Execute the graph with durable semantics
   */
  async execute(workflowStep: WorkflowStep, input: TInput): Promise<GraphRunResult> {
    return this.executor.run(workflowStep, input)
  }

  /**
   * Get DOT visualization
   */
  toDot(): string {
    return this.executor.toDot()
  }

  /**
   * Get as JSON
   */
  toJSON(): ReturnType<TopologicalExecutor<TInput>['toJSON']> & {
    metadata: Record<string, { description?: string; tags?: string[] }>
  } {
    const metadata: Record<string, { description?: string; tags?: string[] }> = {}
    for (const [id, meta] of this.nodeMetadata) {
      metadata[id] = meta
    }
    return {
      ...this.executor.toJSON(),
      metadata,
    }
  }
}

// ============================================================================
// WorkflowBuilder conversion
// ============================================================================

/** Convert a builder step, giving its function the context that builder steps expect */
function fromBuilderStep(
  step: BuilderStepDefinition,
  defaults: WorkflowBuilderConfig = {}
): StepDefinition {
  const config: StepConfig = {
    ...(defaults.retries !== undefined && { retries: defaults.retries }),
    ...(defaults.timeout !== undefined && { timeout: defaults.timeout }),
    ...step.config,
  }
  const { errorHandler } = step

  // The builder also accepts DurableStep, whose function expects a StepContext
  const builderContext = (
    input: unknown,
    results: Record<string, unknown>,
    context: ExecutionContext
  ): BuilderExecutionContext & StepContext =>
    Object.assign(context.step, {
      input,
      results,
      getStepResult: <T = unknown>(stepName: string): T => {
        if (!(stepName in results)) {
          throw new Error(`Step "${stepName}" has not been executed yet`)
        }
        return results[stepName] as T
      },
    })

  return {
    id: step.name,
    dependencies: step.dependencies.map(({ name }) => name),
    dependencyTypes: Object.fromEntries(
      step.dependencies.map(({ name, options }) => [name, options?.type ?? 'hard'])
    ),
    dependencyTimeouts: Object.fromEntries(
      step.dependencies.flatMap(({ name, options }) =>
        options?.timeout === undefined ? [] : [[name, options.timeout]]
      )
    ),
    config: Object.keys(config).length > 0 ? config : undefined,
    executor: (input, results, context) => step.fn(input, builderContext(input, results, context)),
    ...(errorHandler && {
      onError: (error, input, results, context) =>
        errorHandler(error, builderContext(input, results, context)),
    }),
  }
}

// ============================================================================
// Convenience functions
// ============================================================================

/**
 * Create a new TopologicalExecutor
 */
export function createExecutor<TInput = unknown>(
  config?: ExecutorConfig
): TopologicalExecutor<TInput> {
  return new TopologicalExecutor<TInput>(config)
}

/**
 * Create a new DurableGraph
 */
export function createGraph<TInput = unknown>(config?: ExecutorConfig): DurableGraph<TInput> {
  return new DurableGraph<TInput>(config)
}
