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

export interface RunStepOptions<T> {
  log: GenerationLog
  /** Make the model call for one object; return its value and what it cost. */
  call: (object: StepObject) => Promise<{ value: T; usage: SpendUsage; model?: string }>
  /** The run's spend ledger (ceiling, replay mode, report). */
  ledger?: SpendLedger
  /** Upper estimate of one call, checked against the ledger's ceiling (default 0). */
  estimateUsd?: (object: StepObject) => number
  /** Run only these pairs (for example the stale list); others are left alone. */
  only?: readonly StalePair[]
  now?: () => string
}

export interface RunStepResult<T> {
  /** Each object's value, from the call or from the log. */
  results: Map<string, T>
  called: number
  reused: number
}

/**
 * Run one step over objects. Each call is appended to the log before its
 * value is returned; a pair already logged at this version with these inputs
 * is answered from the log (free). A thrown call stops the run; what was
 * logged before it stays, so the rerun resumes after it.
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
  const now = options.now ?? (() => new Date().toISOString())
  const upstream = Object.fromEntries((step.dependsOn ?? []).map((d) => [d, graph.get(d).version]))
  const results = new Map<string, T>()
  let called = 0
  let reused = 0
  const { ledger } = options
  for (const object of objects) {
    if (!appliesTo(step, object) || (only && !only.has(object.id))) continue
    const inputHash = graph.inputHash(stepName, object)
    const key = responseCacheKey(`step:${stepName}@${step.version}`, {
      objectId: object.id,
      inputHash,
      upstream,
    })
    const logged = await options.log.get(key)
    if (logged) {
      reused++
      results.set(object.id, logged.output as T)
      ledger?.record({
        kind: step.kind === 'compute' ? 'compute' : 'generate',
        model: logged.model ?? step.model ?? 'model',
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        cached: true,
        key,
        label: `${stepName}:${object.id}`,
      })
      continue
    }
    const estimate = options.estimateUsd?.(object) ?? 0
    const kind = step.kind === 'compute' ? 'compute' : 'generate'
    const model = step.model ?? 'model'
    if (ledger?.replay) ledger.miss(kind, model, estimate)
    ledger?.reserve(kind, model, estimate)
    const { value, usage, model: usedModel } = await options.call(object)
    called++
    const entry: GenerationEntry = {
      key,
      step: stepName,
      version: step.version,
      objectId: object.id,
      inputHash,
      upstream,
      ...(usedModel ?? step.model ? { model: usedModel ?? step.model } : {}),
      ...usage,
      output: value,
      at: now(),
    }
    await options.log.append(entry)
    ledger?.record({
      kind,
      model: usedModel ?? model,
      ...usage,
      key,
      label: `${stepName}:${object.id}`,
    })
    results.set(object.id, value)
  }
  return { results, called, reused }
}
