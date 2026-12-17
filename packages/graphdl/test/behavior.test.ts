import { describe, expect, it } from 'vitest'

import {
  bindBehavior,
  runBehavior,
  type BehaviorCase,
  type BehaviorDocument,
  type BehaviorRuntime,
  type BehaviorValue,
  type BehaviorVocabulary,
} from '../src/behavior/index.js'

const source: BehaviorCase = {
  name: 'Close a ticket',
  line: 3,
  exampleLine: 11,
  tags: ['@smoke', '@vocabulary(support:1)'],
  steps: [
    { line: 4, phase: 'given', text: 'an open ticket', table: [['id'], ['4']] },
    { line: 5, phase: 'when', text: 'I close the ticket', docString: 'resolved' },
    { line: 6, phase: 'then', text: 'the ticket is closed' },
  ],
}

const support: BehaviorVocabulary = {
  name: 'support@1',
  bind(step) {
    if (step.text === 'an open ticket' && step.table?.[1]?.[0]) {
      return { phase: 'given', op: 'Ticket.open', args: { id: Number(step.table[1][0]) } }
    }
    if (step.text === 'I close the ticket' && step.docString) {
      return { phase: 'when', op: 'Ticket.close', args: { reason: step.docString } }
    }
    if (step.text === 'the ticket is closed') return { phase: 'then', op: 'Ticket.check' }
    return null
  },
}

const doc: BehaviorDocument = { uri: 'support.mdx', cases: [source] }
const plan = bindBehavior(doc, [support])
const simulate: BehaviorRuntime<number[]> = {
  createState: () => [],
  execute(ids, step) {
    if (step.op === 'Ticket.open') ids.push(Number(step.args['id']))
    if (step.phase === 'then') {
      return { expected: { closed: true, ids: [4] }, actual: { ids, closed: true }, evidence: ids }
    }
    return undefined
  },
}

describe('bindBehavior', () => {
  const other = { ...support, name: 'support@2' }

  it('selects a versioned vocabulary and binds table and doc string parameters to plain data', () => {
    expect(bindBehavior(doc, [support, other])).toEqual(plan)
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan)
    expect(plan.cases[0]!.steps.map(step => step.args)).toEqual([{ id: 4 }, { reason: 'resolved' }, {}])
  })

  it('rejects unknown, malformed, duplicate and ambiguous bindings', () => {
    const untagged = { ...doc, cases: [{ ...source, tags: [] }] }
    expect(() => bindBehavior(doc, [other])).toThrow(/unknown vocabulary/)
    expect(() => bindBehavior(doc, [support, support])).toThrow(/duplicate vocabulary/)
    expect(() => bindBehavior(untagged, [support, other])).toThrow(/support.mdx:4: ambiguous/)
    expect(() => bindBehavior(untagged, [])).toThrow(/support.mdx:4: unknown step/)
    expect(() => bindBehavior({ ...doc, cases: [{ ...source, tags: ['@vocabulary()'] }] }, [support])).toThrow()
    expect(() => bindBehavior({ ...doc, cases: [{ ...source, tags: ['@vocabulary(support', '@1)'] }] }, [support])).toThrow()
    expect(() => bindBehavior(doc, [{ ...support, bind: () => ({ op: 'X', phase: 'then' }) }])).toThrow(/phase mismatch/)
  })

  it('rejects missing assertions, unsupported phases and invalid source references', () => {
    const bindCase = (change: Partial<BehaviorCase>) =>
      bindBehavior({ ...doc, cases: [{ ...source, ...change }] }, [support])
    expect(() => bindBehavior({ ...doc, cases: [] }, [support])).toThrow(/at least one case/)
    expect(() => bindCase({ steps: [] })).toThrow(/Then/)
    expect(() => bindCase({ steps: source.steps.slice(0, 2) })).toThrow(/Then/)
    expect(() => bindCase({ steps: [{ ...source.steps[0]!, phase: 'unknown' }] })).toThrow(/unsupported phase/)
    expect(() => bindCase({ steps: [...source.steps, source.steps[0]!] })).toThrow(/Given must precede/)
    expect(() => bindCase({ exampleLine: 0 })).toThrow(/invalid case or example line/)
  })
})

describe('runBehavior', () => {
  it('keeps each example independent, compares JSON by value, and links to both row and assertion', () => {
    const bound = bindBehavior({ ...doc, cases: [source, { ...source, exampleLine: 12 }] }, [support])
    const report = runBehavior(bound, simulate)
    expect(report).toMatchObject({ uri: 'support.mdx', passed: true, attested: false })
    expect(report.cases[1]).toMatchObject({
      name: source.name, line: 3, exampleLine: 12, passed: true,
      checks: [{ line: 6, vocabulary: 'support@1', op: 'Ticket.check', evidence: [4], passed: true }],
    })
    expect(JSON.parse(JSON.stringify(report))).toEqual(report)
    const shared: number[] = []
    expect(() => runBehavior(bound, { ...simulate, createState: () => shared })).toThrow(/reused case state/)
  })

  it('preserves earlier evidence across repeated When/Then rounds and fails on any mismatch', () => {
    const steps = [...source.steps, ...source.steps.slice(1)]
    const bound = bindBehavior({ ...doc, cases: [{ ...source, steps }] }, [support])
    const report = runBehavior(bound, {
      createState: (): number[] => [],
      execute(ids, step) {
        if (step.phase === 'when') ids.push(4)
        if (step.phase === 'then') return { expected: [4], actual: ids, evidence: ids }
        return undefined
      },
    })
    expect(report.passed).toBe(false)
    expect(report.cases[0]!.checks).toMatchObject([
      { passed: true, actual: [4], evidence: [4] },
      { passed: false, actual: [4, 4], evidence: [4, 4] },
    ])
  })

  it('validates every serialized operation before starting a case', () => {
    let started = false
    const runtime = {
      ...simulate,
      createState: () => {
        started = true
        return []
      },
    }
    for (const change of [{ op: ' ' }, { vocabulary: undefined }, { args: [] }, { args: { n: NaN } }]) {
      const restored = JSON.parse(JSON.stringify(plan))
      Object.assign(restored.cases[0].steps.at(-1), change)
      expect(() => runBehavior(restored, runtime)).toThrow(/support.mdx:6/)
    }
    expect(started).toBe(false)
  })

  it('never treats missing observations, altered empty plans or invalid JSON as success', () => {
    expect(() => runBehavior(plan, { ...simulate, execute: () => {} })).toThrow(/expected and actual/)
    expect(() => runBehavior({ ...plan, cases: [] }, simulate)).toThrow(/at least one case/)
    expect(() => runBehavior(plan, { ...simulate, execute: () => ({ expected: 1, actual: 1 }) })).toThrow(/only Then/)
    const cyclic: BehaviorValue[] = []
    cyclic.push(cyclic)
    for (const value of [undefined, NaN, Infinity, cyclic, { bad: undefined }, new Date(), () => 1]) {
      expect(() => runBehavior(plan, {
        ...simulate,
        execute(_, step) {
          if (step.phase === 'then') return { expected: null, actual: value as BehaviorValue }
          return undefined
        },
      })).toThrow(/JSON/)
    }
  })
})
