/**
 * Bind expanded scenarios to named noun/verb operations. Gherkin parsing, vocabulary
 * implementations, and the authority to issue a verdict live with callers.
 */

export { parseDeclarations } from './declarations.js'

export type BehaviorPhase = 'given' | 'when' | 'then'
export type BehaviorValue = null | boolean | number | string | BehaviorValue[] | { [key: string]: BehaviorValue }

export interface BehaviorStep {
  text: string
  line: number
  phase: BehaviorPhase | 'unknown'
  table?: readonly (readonly string[])[]
  docString?: string
}

export interface BehaviorCase<Step = BehaviorStep> {
  name: string
  line: number
  exampleLine?: number
  tags: readonly string[]
  steps: readonly Step[]
}

export interface BehaviorDocument<Step extends BehaviorStep = BehaviorStep> {
  uri: string
  cases: readonly BehaviorCase<Step>[]
}

export interface BehaviorBinding {
  phase: BehaviorPhase
  op: string
  args?: Record<string, BehaviorValue>
}

export interface BehaviorVocabulary {
  name: string
  /** Return null when this vocabulary does not recognize the complete step. */
  bind(step: Readonly<BehaviorStep>): BehaviorBinding | null
}

export interface BoundStep extends Required<BehaviorBinding> {
  vocabulary: string
  text: string
  line: number
}

export type BehaviorPlan = BehaviorDocument<BoundStep>

export interface BehaviorObservation {
  expected: BehaviorValue
  actual: BehaviorValue
  evidence?: BehaviorValue
}

export interface BehaviorRuntime<State> {
  createState(): State
  /** Mutate the fixture on Given/When, return one observation on each Then. */
  execute(state: State, step: Readonly<BoundStep>): BehaviorObservation | void
}

export interface BehaviorCheck extends BehaviorObservation {
  line: number
  text: string
  vocabulary: string
  op: string
  passed: boolean
}

export interface BehaviorReport {
  uri: string
  attested: false
  passed: boolean
  cases: Array<Omit<BehaviorCase, 'steps'> & { checks: BehaviorCheck[]; passed: boolean }>
}

// Copy at observation time. A later action can mutate the fixture, never the
// recorded evidence. Reject values JSON.stringify would silently omit or coerce.
function snapshot(value: unknown, at: string, seen = new Set<object>()): BehaviorValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'object' || seen.has(value)) throw new Error(`${at}: expected finite, acyclic JSON`)
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      if (Reflect.ownKeys(value).length !== value.length + 1) throw new Error(`${at}: expected a dense JSON array`)
      return Array.from(value, item => snapshot(item, at, seen))
    }
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) throw new Error(`${at}: expected a plain JSON object`)
    const record = value as Record<string, unknown>
    const keys = Object.keys(record)
    if (Reflect.ownKeys(record).length !== keys.length) throw new Error(`${at}: expected only enumerable JSON keys`)
    return Object.fromEntries(keys.sort().map(key => [key, snapshot(record[key], at, seen)]))
  } finally {
    seen.delete(value)
  }
}

function validLine(line: number): boolean {
  return Number.isSafeInteger(line) && line > 0
}

function namedArguments(value: unknown, at: string): Record<string, BehaviorValue> {
  const args = snapshot(value, at)
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error(`${at}: expected named arguments`)
  return args
}

function validate<Step extends BehaviorStep>(
  document: BehaviorDocument<Step>,
  checkStep?: (step: Step, at: string) => void
): void {
  if (!document.uri.trim() || !document.cases.length) throw new Error('Expected a source URI and at least one case')
  for (const scenario of document.cases) {
    const at = `${document.uri}:${scenario.line}`
    if (!validLine(scenario.line) || (scenario.exampleLine !== undefined && !validLine(scenario.exampleLine))) {
      throw new Error(`${at}: invalid case or example line`)
    }
    let started = false
    for (const step of scenario.steps) {
      if (!validLine(step.line) || !['given', 'when', 'then'].includes(step.phase) || !step.text.trim()) {
        throw new Error(`${document.uri}:${step.line}: invalid line, unsupported phase or empty step`)
      }
      if (step.table !== undefined && step.docString !== undefined) throw new Error(`${at}: conflicting step arguments`)
      if (step.phase === 'given' && started) throw new Error(`${at}: Given must precede actions and assertions`)
      if (step.phase !== 'given') started = true
      checkStep?.(step, `${document.uri}:${step.line}`)
    }
    if (scenario.steps.at(-1)?.phase !== 'then') throw new Error(`${at}: each case must end with a Then assertion`)
  }
}

/** Resolve every step before starting any simulation. Tags select only caller-supplied vocabularies. */
export function bindBehavior(document: BehaviorDocument, vocabularies: readonly BehaviorVocabulary[]): BehaviorPlan {
  validate(document)
  const registry = new Map<string, BehaviorVocabulary>()
  for (const vocabulary of vocabularies) {
    if (!vocabulary.name.trim() || registry.has(vocabulary.name)) {
      throw new Error(`Empty or duplicate vocabulary name: ${vocabulary.name}`)
    }
    registry.set(vocabulary.name, vocabulary)
  }
  const cases = document.cases.map(({ name, line, exampleLine, tags, steps }) => {
    const selected = new Set<BehaviorVocabulary>()
    for (const tag of tags) {
      if (!tag.startsWith('@vocabulary')) continue
      // Cucumber tokenizes a second @ as a new tag, even inside parentheses.
      const match = /^@vocabulary\(([\w.-]+):(\d+(?:\.\d+)*)\)$/.exec(tag)
      const vocabulary = match && registry.get(match[1] + '@' + match[2])
      if (!vocabulary) throw new Error(`${document.uri}:${line}: unknown vocabulary selector ${tag}`)
      selected.add(vocabulary)
    }
    const active = selected.size ? selected : vocabularies
    const bound = steps.map(step => {
      const at = `${document.uri}:${step.line}`
      let result: BoundStep | undefined
      for (const vocabulary of active) {
        const binding = vocabulary.bind(step)
        if (binding === null) continue
        if (result) throw new Error(`${at}: ambiguous step "${step.text}" (${result.vocabulary}, ${vocabulary.name})`)
        if (!binding || binding.phase !== step.phase || !binding.op?.trim()) {
          throw new Error(`${at}: invalid operation or phase mismatch for "${step.text}"`)
        }
        const args = namedArguments(binding.args === undefined ? {} : binding.args, at)
        result = { line: step.line, text: step.text, vocabulary: vocabulary.name, op: binding.op, phase: binding.phase, args }
      }
      if (!result) throw new Error(`${at}: unknown step "${step.text}"`)
      return result
    })
    return { name, line, ...(exampleLine === undefined ? {} : { exampleLine }), tags: [...tags], steps: bound }
  })
  return { uri: document.uri, cases }
}

/** Synchronous, advisory simulation. The runtime supplies observations, never pass/fail flags. */
export function runBehavior<State>(plan: BehaviorPlan, runtime: BehaviorRuntime<State>): BehaviorReport {
  // A serialized plan may not have come directly from bindBehavior. Check
  // every binding before creating state or invoking any host operation.
  validate(plan, ({ op, vocabulary, args }, at) => {
    if (!op?.trim() || !vocabulary?.trim()) throw new Error(`${at}: missing operation or vocabulary`)
    namedArguments(args, at)
  })
  const fixtures = new WeakSet<object>()
  const cases = plan.cases.map(({ steps, ...source }) => {
    const state = runtime.createState()
    if (state !== null && typeof state === 'object') {
      if (fixtures.has(state)) throw new Error(`${plan.uri}:${source.line}: reused case state`)
      fixtures.add(state)
    }
    const checks: BehaviorCheck[] = []
    for (const step of steps) {
      const { line, text, vocabulary, op, phase } = step
      const at = `${plan.uri}:${line}`
      const observed = runtime.execute(state, step)
      if (phase !== 'then') {
        if (observed !== undefined) throw new Error(`${at}: only Then may return an observation`)
        continue
      }
      if (!observed || !Object.hasOwn(observed, 'expected') || !Object.hasOwn(observed, 'actual')) {
        throw new Error(`${at}: Then must return expected and actual values`)
      }
      const expected = snapshot(observed.expected, at)
      const actual = snapshot(observed.actual, at)
      const evidence = observed.evidence === undefined ? {} : { evidence: snapshot(observed.evidence, at) }
      const passed = JSON.stringify(expected) === JSON.stringify(actual)
      checks.push({ line, text, vocabulary, op, expected, actual, ...evidence, passed })
    }
    return { ...source, checks, passed: checks.length > 0 && checks.every(check => check.passed) }
  })
  return { uri: plan.uri, attested: false, passed: cases.every(scenario => scenario.passed), cases }
}
