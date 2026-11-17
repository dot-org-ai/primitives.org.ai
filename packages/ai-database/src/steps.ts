/**
 * Step definitions, staleness and the generation log (cascade design, slices 5
 * and 6).
 *
 * - A step is named `Noun.verb` (`Product.map`, `Offer.extract`), has a
 *   version, a kind, the steps it depends on, and an input projection: the
 *   fields of its object it reads. {@link defineSteps} validates the graph
 *   (unknown dependencies, cycles) and orders it.
 * - {@link StepGraph.stale} compares the definitions and the objects with the
 *   generation log and lists exactly the step-object pairs to run again, each
 *   with its reason: never run, the step's version changed, the fields it
 *   reads changed, or a step it depends on is stale or changed version. It
 *   runs nothing.
 * - {@link runStep} runs one step over objects (or only the pairs it is
 *   given). Every model call is appended to the {@link GenerationLog} with its
 *   tokens and cost before its answer is returned to any gate; a pair already
 *   in the log (same step version, same inputs) is answered from it, so a
 *   killed run restarts with no repeated call. Calls are charged to the run's
 *   spend ledger when one is passed.
 * - A bulk extract step runs many calls side by side and must survive the
 *   ones that fail: {@link createStepRunner} (and `runStep` with
 *   `onError: 'continue'`) bounds the calls in flight, holds each call's worst
 *   case against the ledger's ceiling while it is in flight, returns an
 *   outcome per pair (done, failed, deferred: not cached or over the ceiling,
 *   stopped), stops early when the first calls all fail or most recent ones
 *   do, and can run every call on an offline stand-in.
 *
 * @packageDocumentation
 */

import {
  JsonlResponseCache,
  MemoryResponseCache,
  canonicalJson,
  responseCacheKey,
  type ResponseCacheStore,
  type SpendLedger,
  type SpendUsage,
} from 'ai-functions'

// =============================================================================
// Definitions
// =============================================================================

/** extract copies what a source says; judge decides in our words; compute is code; reconcile settles shared things. */
export type StepKind = 'extract' | 'judge' | 'compute' | 'reconcile'

export interface StepDefinition {
  /** `Noun.verb`: the object type, a dot, the step (`Product.map`). */
  name: string
  /** Bump when a prompt, schema or definition the step uses changes. */
  version: string
  kind: StepKind
  /** Steps whose output this one reads, for the same object or upstream. */
  dependsOn?: string[]
  /**
   * The fields of the object this step reads (its input projection), or a
   * function returning them. A change to them makes the pair stale. Default:
   * the whole object.
   */
  inputs?: readonly string[] | ((data: Record<string, unknown>) => unknown)
  /** The model class it runs on (`fast`, `strong`, `lite`), informational. */
  model?: string
}

/** A definition with its object type resolved. */
export interface ResolvedStep extends StepDefinition {
  /** The object type the step runs on: the part of the name before the dot. */
  appliesTo: string
}

/** An object a step runs on. */
export interface StepObject {
  id: string
  /** Its type; a step runs on objects of its `appliesTo` type. Absent: any step may run on it. */
  type?: string
  data: Record<string, unknown>
}

/** A pair to run, with why. */
export interface StalePair {
  step: string
  objectId: string
  reason: string
}

// =============================================================================
// Generation log
// =============================================================================

/** One logged call: what ran, on what, at which versions, what it cost, what came back. */
export interface GenerationEntry extends SpendUsage {
  key: string
  step: string
  version: string
  objectId: string
  /** Hash of the step's input projection for this object. */
  inputHash: string
  /** The version of each step it depends on, when it ran. */
  upstream: Record<string, string>
  model?: string
  output: unknown
  at: string
}

/** Append-only record of every call, read back on resume. */
export interface GenerationLog {
  get(key: string): Promise<GenerationEntry | undefined>
  append(entry: GenerationEntry): Promise<void>
  /** Every entry, oldest first. */
  entries(): Promise<GenerationEntry[]>
}

class StoreGenerationLog implements GenerationLog {
  constructor(private readonly store: ResponseCacheStore<GenerationEntry>) {}
  async get(key: string): Promise<GenerationEntry | undefined> {
    return this.store.get(key)
  }
  async append(entry: GenerationEntry): Promise<void> {
    await this.store.set(entry.key, entry)
  }
  async entries(): Promise<GenerationEntry[]> {
    return [...(await this.store.entries!())].map((e) => e.value)
  }
}

/** An in-memory {@link GenerationLog}. */
export class MemoryGenerationLog extends StoreGenerationLog {
  constructor() {
    super(new MemoryResponseCache<GenerationEntry>())
  }
}

/** A JSONL {@link GenerationLog}: one line per call, appended as it arrives (Node only). */
export class JsonlGenerationLog extends StoreGenerationLog {
  constructor(readonly path: string) {
    super(new JsonlResponseCache<GenerationEntry>(path))
  }
}

// =============================================================================
// The graph
// =============================================================================

export interface StepGraph {
  /** Step names, every step after the steps it depends on. */
  readonly order: readonly string[]
  get(name: string): ResolvedStep
  /** The hash of a step's input projection for an object. */
  inputHash(step: string, object: StepObject): string
  /** The step-object pairs to run again, in step order. Runs nothing. */
  stale(objects: readonly StepObject[], log: Iterable<GenerationEntry>): StalePair[]
}

function hashText(text: string): string {
  return responseCacheKey('step-input', text)
}

function project(step: StepDefinition, data: Record<string, unknown>): unknown {
  if (typeof step.inputs === 'function') return step.inputs(data)
  if (step.inputs) return Object.fromEntries(step.inputs.map((f) => [f, data[f] ?? null]))
  return data
}

const appliesTo = (step: ResolvedStep, object: StepObject) =>
  object.type === undefined || object.type === step.appliesTo

/** Validate and order step definitions. */
export function defineSteps(definitions: readonly StepDefinition[]): StepGraph {
  const steps = new Map<string, ResolvedStep>()
  for (const d of definitions) {
    if (steps.has(d.name)) throw new Error(`defineSteps: step ${d.name} is defined twice`)
    const dot = d.name.indexOf('.')
    if (dot <= 0) throw new Error(`defineSteps: ${d.name} is not named Noun.verb`)
    steps.set(d.name, { ...d, appliesTo: d.name.slice(0, dot) })
  }
  for (const s of steps.values()) {
    for (const dep of s.dependsOn ?? []) {
      if (!steps.has(dep)) throw new Error(`defineSteps: ${s.name} depends on unknown step ${dep}`)
    }
  }
  const order: string[] = []
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (name: string, path: string[]) => {
    if (state.get(name) === 'done') return
    if (state.get(name) === 'visiting') {
      throw new Error(`defineSteps: dependency cycle ${[...path, name].join(' -> ')}`)
    }
    state.set(name, 'visiting')
    for (const dep of steps.get(name)!.dependsOn ?? []) visit(dep, [...path, name])
    state.set(name, 'done')
    order.push(name)
  }
  for (const name of steps.keys()) visit(name, [])

  const get = (name: string): ResolvedStep => {
    const s = steps.get(name)
    if (!s) throw new Error(`unknown step ${name}`)
    return s
  }
  const inputHash = (name: string, object: StepObject) =>
    hashText(canonicalJson(project(get(name), object.data)))

  return {
    order,
    get,
    inputHash,
    stale(objects, log) {
      const latest = new Map<string, GenerationEntry>()
      for (const e of log) latest.set(`${e.step}\u0000${e.objectId}`, e)
      const staleSet = new Set<string>()
      const out: StalePair[] = []
      for (const name of order) {
        const step = get(name)
        for (const object of objects) {
          if (!appliesTo(step, object)) continue
          const pair = `${name}\u0000${object.id}`
          const run = latest.get(pair)
          let reason: string | undefined
          if (!run) reason = 'never run'
          else if (run.version !== step.version)
            reason = `version ${run.version} -> ${step.version}`
          else if (run.inputHash !== inputHash(name, object)) reason = 'inputs changed'
          else {
            for (const dep of step.dependsOn ?? []) {
              if (staleSet.has(`${dep}\u0000${object.id}`)) {
                reason = `depends on ${dep}, which is stale`
                break
              }
              if (run.upstream[dep] !== get(dep).version) {
                reason = `depends on ${dep}, now version ${get(dep).version} (ran on ${
                  run.upstream[dep] ?? 'none'
                })`
                break
              }
            }
          }
          if (reason) {
            staleSet.add(pair)
            out.push({ step: name, objectId: object.id, reason })
          }
        }
      }
      return out
    },
  }
}

// =============================================================================
// Running a step
// =============================================================================

/** What one model call returns. */
export interface StepCallResult<T> {
  value: T
  usage: SpendUsage
  model?: string
  /** The call was answered by a cache of its own (free): recorded as a cached answer. */
  cached?: boolean
}

/** How one step asks for one object. */
export interface StepCall<T> {
  /** Make the model call for one object; return its value and what it cost. */
  call: (object: StepObject) => Promise<StepCallResult<T>>
  /** Typical cost of one call, checked against the ledger's ceiling (default 0). */
  estimateUsd?: (object: StepObject) => number
  /**
   * The most one call can cost. It is held while the call is in flight, so
   * calls side by side cannot pass the ceiling together (default: the estimate).
   */
  worstCaseUsd?: (object: StepObject) => number
  /** The offline stand-in for the call: free, deterministic, logged apart from real answers. */
  standIn?: (object: StepObject) => T | Promise<T>
}

/** What happened to one step-object pair. */
export type StepOutcome<T> =
  | {
      status: 'done'
      value: T
      /** Answered from the log (or the call's own cache): no new call was paid for. */
      reused: boolean
    }
  | { status: 'failed'; error: Error }
  | {
      status: 'deferred'
      /** `notCached`: replay mode and no logged answer. `overBudget`: it could pass the ceiling. */
      why: 'notCached' | 'overBudget'
      error: Error
    }
  | { status: 'stopped'; reason: string }

/** When a run gives up: its first calls all failed, or most of its recent ones did. */
export interface StopRule {
  /** Stop when the first this-many calls all fail (default 3). */
  first?: number
  /** Stop when more than `failures` of the last `window` calls failed (default 10 of 20). */
  window?: number
  failures?: number
}

export interface StepRunnerOptions {
  log: GenerationLog
  /** The run's spend ledger (ceiling, replay mode, report). */
  ledger?: SpendLedger
  /** Calls in flight at once (default 1). */
  concurrency?: number
  /** When to give up (default: the first 3 calls all fail, or over 10 of the last 20); false: never. */
  stopAfter?: StopRule | false
  /** Run every call on its stand-in: no model, no cost. A step with no stand-in fails. */
  offline?: boolean
  /**
   * The log key for a pair. Default: a hash of the step, its version, the
   * object id, its input hash and the upstream versions (a stand-in's answer
   * has a key of its own). Override it to resume from a cache keyed otherwise.
   */
  key?: (
    step: ResolvedStep,
    object: StepObject,
    parts: { inputHash: string; upstream: Record<string, string>; standIn: boolean }
  ) => string
  now?: () => string
}

export interface StepRunnerTotals {
  /** Calls made (a stand-in's answers included). */
  called: number
  /** Pairs answered from the log or the call's own cache. */
  reused: number
  failed: number
  deferred: number
  /** Why the run gave up; empty while it has not. */
  stopped: string
}

/** Runs step-object pairs side by side under one ceiling; see {@link createStepRunner}. */
export interface StepRunner {
  /** Run one pair. It never throws for a failed or refused call: read the outcome. */
  run<T>(step: string, object: StepObject, call: StepCall<T>): Promise<StepOutcome<T>>
  totals(): StepRunnerTotals
}

const ZERO_USAGE: SpendUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 }
const asError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

/**
 * A runner for bulk steps. Pairs may be run from anywhere, in any order; the
 * runner bounds how many calls are in flight, answers a logged pair from the
 * log, holds each call's worst case against the ledger's ceiling, appends
 * every answer to the log before returning it, and gives up early when the
 * calls keep failing. One failed call does not stop the others.
 */
export function createStepRunner(graph: StepGraph, options: StepRunnerOptions): StepRunner {
  const { ledger, log } = options
  const now = options.now ?? (() => new Date().toISOString())
  const width = Math.max(1, options.concurrency ?? 1)
  const rule: Required<StopRule> | null =
    options.stopAfter === false
      ? null
      : {
          first: options.stopAfter?.first ?? 3,
          window: options.stopAfter?.window ?? 20,
          failures: options.stopAfter?.failures ?? 10,
        }
  const totals: StepRunnerTotals = { called: 0, reused: 0, failed: 0, deferred: 0, stopped: '' }
  let running = 0
  const waiting: Array<() => void> = []
  let held = 0
  let attempts = 0
  let firstFailures = 0
  const recent: boolean[] = []

  const note = (ok: boolean, err?: Error) => {
    recent.push(ok)
    if (rule && recent.length > rule.window) recent.shift()
    if (ok || !rule) return
    if (attempts <= rule.first) firstFailures++
    if (attempts >= rule.first && firstFailures >= rule.first && !recent.includes(true)) {
      totals.stopped = `the first ${attempts} calls all failed (${String(err?.message).slice(
        0,
        200
      )}); stopping before spending more`
    } else if (recent.length >= rule.window && recent.filter((x) => !x).length > rule.failures) {
      totals.stopped = `more than ${rule.failures} of the last ${rule.window} calls failed; stopping`
    }
  }
  const acquire = async () => {
    if (running < width) {
      running++
      return
    }
    await new Promise<void>((resolve) => waiting.push(resolve))
  }
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else running--
  }

  return {
    totals: () => ({ ...totals }),
    async run<T>(stepName: string, object: StepObject, call: StepCall<T>): Promise<StepOutcome<T>> {
      const step = graph.get(stepName)
      const standIn = Boolean(options.offline)
      const upstream = Object.fromEntries(
        (step.dependsOn ?? []).map((d) => [d, graph.get(d).version])
      )
      const inputHash = graph.inputHash(stepName, object)
      const key = options.key
        ? options.key(step, object, { inputHash, upstream, standIn })
        : responseCacheKey(`step:${stepName}@${step.version}${standIn ? ':stand-in' : ''}`, {
            objectId: object.id,
            inputHash,
            upstream,
          })
      const kind = step.kind === 'compute' ? 'compute' : 'generate'
      const model = standIn ? 'stand-in' : step.model ?? 'model'
      const label = `${stepName}:${object.id}`
      await acquire()
      try {
        if (totals.stopped) return { status: 'stopped', reason: totals.stopped }
        const logged = await log.get(key)
        if (logged) {
          totals.reused++
          note(true)
          ledger?.record({
            kind,
            model: logged.model ?? model,
            ...ZERO_USAGE,
            cached: true,
            key,
            label,
          })
          return { status: 'done', value: logged.output as T, reused: true }
        }
        const estimate = standIn ? 0 : call.estimateUsd?.(object) ?? 0
        const worst = standIn ? 0 : Math.max(estimate, call.worstCaseUsd?.(object) ?? 0)
        if (ledger && !standIn) {
          try {
            if (ledger.replay) ledger.miss(kind, model, estimate)
            // The ledger refuses (and counts) a call that, with those in flight, could pass the ceiling.
            ledger.reserve(kind, model, held + worst)
          } catch (err) {
            totals.deferred++
            return {
              status: 'deferred',
              why: asError(err).name === 'ReplayMiss' ? 'notCached' : 'overBudget',
              error: asError(err),
            }
          }
        }
        if (standIn && !call.standIn) {
          totals.failed++
          return {
            status: 'failed',
            error: new Error(`${stepName} has no stand-in, and the run is offline`),
          }
        }
        held += worst
        attempts++
        let result: StepCallResult<T>
        try {
          result = standIn
            ? { value: await call.standIn!(object), usage: ZERO_USAGE, model }
            : await call.call(object)
        } catch (err) {
          const error = asError(err)
          // A call that goes through a ledgered cache of its own is refused the same two ways.
          held -= worst
          if (error.name === 'ReplayMiss' || error.name === 'SpendLedgerExceeded') {
            attempts--
            totals.deferred++
            return {
              status: 'deferred',
              why: error.name === 'ReplayMiss' ? 'notCached' : 'overBudget',
              error,
            }
          }
          totals.failed++
          note(false, error)
          return { status: 'failed', error }
        }
        const usedModel = result.model ?? (standIn ? model : step.model)
        // What the call cost goes on the ledger in the same tick as its hold is released, before the log
        // is written: a call in flight is always either held or spent, and a failed write loses no cost.
        held -= worst
        ledger?.record({
          kind,
          model: usedModel ?? model,
          ...(result.cached ? ZERO_USAGE : result.usage),
          ...(result.cached ? { cached: true } : {}),
          key,
          label,
        })
        await log.append({
          key,
          step: stepName,
          version: step.version,
          objectId: object.id,
          inputHash,
          upstream,
          ...(usedModel ? { model: usedModel } : {}),
          ...result.usage,
          output: result.value,
          at: now(),
        })
        if (result.cached) totals.reused++
        else totals.called++
        note(true)
        return { status: 'done', value: result.value, reused: Boolean(result.cached) }
      } finally {
        release()
      }
    },
  }
}

export interface RunStepOptions<T> extends StepCall<T> {
  log: GenerationLog
  /** The run's spend ledger (ceiling, replay mode, report). */
  ledger?: SpendLedger
  /** Run only these pairs (for example the stale list); others are left alone. */
  only?: readonly StalePair[]
  /** Calls in flight at once (default 1). */
  concurrency?: number
  /**
   * `stop` (default): a call that throws, or that the ledger refuses, stops
   * the run with that error. `continue`: it is reported in `failed` or
   * `deferred` and the other objects still run (a bulk extract step).
   */
  onError?: 'stop' | 'continue'
  /** With `continue`: when to give up (see {@link StepRunnerOptions.stopAfter}). */
  stopAfter?: StopRule | false
  /** Run on the stand-in instead of the model. */
  offline?: boolean
  /** The log key for a pair (see {@link StepRunnerOptions.key}). */
  key?: StepRunnerOptions['key']
  now?: () => string
}

export interface RunStepResult<T> {
  /** Each object's value, from the call or from the log. */
  results: Map<string, T>
  called: number
  reused: number
  /** `onError: 'continue'`: the objects whose call threw. */
  failed: Map<string, Error>
  /** `onError: 'continue'`: the objects left for a later pass, and why. */
  deferred: Map<string, 'notCached' | 'overBudget'>
  /** Why the run gave up before the end; absent when it did not. */
  stopped?: string
}

/**
 * Run one step over objects. Each call is appended to the log before its
 * value is returned; a pair already logged at this version with these inputs
 * is answered from the log (free). By default a thrown call stops the run;
 * what was logged before it stays, so the rerun resumes after it. With
 * `onError: 'continue'` and a `concurrency`, it is a bulk step: calls run side
 * by side under the ledger's ceiling and each object ends done, failed or
 * deferred.
 */
export async function runStep<T>(
  graph: StepGraph,
  stepName: string,
  objects: readonly StepObject[],
  options: RunStepOptions<T>
): Promise<RunStepResult<T>> {
  const step = graph.get(stepName)
  const only = options.only
    ? new Set(options.only.filter((p) => p.step === stepName).map((p) => p.objectId))
    : null
  const keepGoing = options.onError === 'continue'
  const runner = createStepRunner(graph, {
    log: options.log,
    ...(options.ledger ? { ledger: options.ledger } : {}),
    concurrency: options.concurrency ?? 1,
    stopAfter: keepGoing ? options.stopAfter ?? {} : false,
    ...(options.offline ? { offline: true } : {}),
    ...(options.key ? { key: options.key } : {}),
    ...(options.now ? { now: options.now } : {}),
  })
  const todo = objects.filter((o) => appliesTo(step, o) && (!only || only.has(o.id)))
  const results = new Map<string, T>()
  const failed = new Map<string, Error>()
  const deferred = new Map<string, 'notCached' | 'overBudget'>()
  let next = 0
  let thrown: Error | undefined
  const worker = async () => {
    while (next < todo.length && !thrown) {
      const object = todo[next++]!
      const outcome = await runner.run(stepName, object, options)
      if (outcome.status === 'done') results.set(object.id, outcome.value)
      else if (outcome.status === 'stopped') return
      else if (!keepGoing) thrown ??= outcome.error
      else if (outcome.status === 'failed') failed.set(object.id, outcome.error)
      else deferred.set(object.id, outcome.why)
    }
  }
  const width = Math.max(1, Math.min(options.concurrency ?? 1, todo.length))
  await Promise.all(Array.from({ length: width }, worker))
  if (thrown) throw thrown
  const totals = runner.totals()
  return {
    results,
    called: totals.called,
    reused: totals.reused,
    failed,
    deferred,
    ...(totals.stopped ? { stopped: totals.stopped } : {}),
  }
}
