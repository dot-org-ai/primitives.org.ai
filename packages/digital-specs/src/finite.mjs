// Exhaustive equivalence on an explicit finite domain. Only the trusted host
// loads code. Feature documents and replay files are always data.
import { createHash } from 'node:crypto'
import { compileFeature } from './index.mjs'
import { canonical, summarize, verify } from './verify.mjs'

const vocabulary = {
  id: 'finite@1',
  steps: [
    { phase: 'given', pattern: '{domain}', op: 'Domain.enumerate' },
    { phase: 'when', pattern: '{action}', op: 'Implementation.observe' },
    { phase: 'then', pattern: '{law}', op: 'Model.compare' },
  ],
}

export const MISSING = Symbol('missing observation')

export function assignments(domains) {
  const axes = Object.entries(canonical(domains))
  if (typeof domains !== 'object' || !axes.length || Array.isArray(domains))
    throw Error('Expected named domains')
  let inputs = [{}]
  for (const [key, values] of axes) {
    if (!/^[a-z][a-z0-9_]*$/i.test(key) || !Array.isArray(values) || !values.length)
      throw Error('Empty or invalid domain ' + key)
    if (new Set(values.map((v) => JSON.stringify(v))).size !== values.length)
      throw Error('Duplicate domain value for ' + key)
    if (inputs.length * values.length > 100000)
      throw Error('Finite domain exceeds 100000 assignments')
    inputs = inputs.flatMap((input) => values.map((value) => ({ ...input, [key]: value })))
  }
  return inputs
}

function modelTag(rows) {
  const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  return '@model(' + digest + ')'
}

// Pin both the domain and the independent result for every input. A
// candidate cannot silently shrink the search or update an expected value.
export async function prepareProperties(packages) {
  const properties = new Map()
  for (const { name, contracts } of packages) {
    if (!Array.isArray(contracts) || !contracts.length) throw Error('No contracts for ' + name)
    for (const { id, domains, given, when, then, model, observe } of contracts) {
      const key = name + '/' + id
      if (
        typeof id !== 'string' ||
        !/^[a-z0-9][a-z0-9._-]*$/i.test(id) ||
        properties.has(key) ||
        typeof observe !== 'function' ||
        typeof model !== 'function' ||
        model === observe ||
        ![name, given, when, then].every(
          (s) => typeof s === 'string' && s.trim() && s.trim() === s && !/[\r\n]/.test(s)
        )
      )
        throw Error('Invalid or duplicate contract ' + key)
      const inputs = assignments(domains)
      const rows = []
      for (const input of inputs) {
        const expected = canonical(await model(structuredClone(input)))
        rows.push({ input, expected })
      }
      properties.set(key, { given, when, then, rows, observe })
    }
  }
  if (!properties.size) throw Error('No properties')
  return properties
}

export function proposeFeature(properties) {
  const lines = ['@vocabulary(finite:1)', 'Feature: Primitive contracts']
  for (const [key, p] of properties) {
    lines.push(
      '',
      '  ' + modelTag(p.rows),
      '  Scenario: ' + key,
      '    Given ' + p.given,
      '    When ' + p.when,
      '    Then ' + p.then
    )
  }
  return lines.join('\n') + '\n'
}

function requiredPlan(source, uri) {
  const plan = compileFeature(source, { uri, vocabulary })
  const names = new Set()
  for (const c of plan.cases) {
    if (
      names.has(c.name) ||
      c.proposedPolicy !== 'required' ||
      c.tags.length !== 2 ||
      !c.tags.some((tag) => /^@model\([a-f0-9]{64}\)$/.test(tag)) ||
      c.steps.length !== 3 ||
      c.steps[0].op !== 'Domain.enumerate' ||
      c.steps[1].op !== 'Implementation.observe' ||
      c.steps[2].op !== 'Model.compare'
    )
      throw Error(uri + ':' + c.line + ': unapproved or duplicate contract ' + c.name)
    names.add(c.name)
  }
  return plan
}

/** Reconstruct the model tables from data only, without loading any candidate code. */
export function replayFeature(source, replay, uri = 'primitives.feature') {
  const plan = requiredPlan(source, uri)
  const data = canonical(replay)
  const tables = new Map(plan.cases.map((c) => [c.name, []]))
  for (const { id, input, expected } of data.claims) {
    const name = id.slice(0, id.lastIndexOf('/'))
    const rows = tables.get(name)
    if (!rows || id !== name + '/' + rows.length || rows.length >= 100000)
      throw Error('Unknown or out-of-order claim ' + id)
    rows.push({ input, expected })
  }
  for (const c of plan.cases) {
    const rows = tables.get(c.name)
    if (!rows.length || !c.tags.includes(modelTag(rows)))
      throw Error(uri + ':' + c.line + ': unapproved model table ' + c.name)
  }
  return verify(data)
}

export async function checkFeature(source, properties, uri = 'primitives.feature') {
  const plan = requiredPlan(source, uri)
  const unseen = new Set(properties.keys())
  // Pin a private copy of every table before invoking even one implementation.
  // Observers can retain references to the caller's properties.
  const runs = []
  for (const c of plan.cases) {
    const p = properties.get(c.name)
    const [domain, action, law] = c.steps
    // Reject non-JSON values before hashing. Keep the input-first field order
    // used in the approved model and reconstructed by replayFeature.
    const rows = p && canonical(p.rows).map(({ input, expected }) => ({ input, expected }))
    if (
      !rows?.length ||
      !c.tags.includes(modelTag(rows)) ||
      domain.args.domain !== p.given ||
      action.args.action !== p.when ||
      law.args.law !== p.then
    )
      throw Error(uri + ':' + c.line + ': unapproved or duplicate contract ' + c.name)
    unseen.delete(c.name)
    runs.push({ name: c.name, line: c.line, rows, observe: p.observe })
  }
  if (unseen.size) throw Error('Missing contracts: ' + [...unseen].join(', '))

  const replay = { claims: [], observations: [] }
  const coverage = []
  const counterexamples = []
  for (const { name, line, rows, observe } of runs) {
    const claims = []
    const observations = []
    for (const [i, { input, expected }] of rows.entries()) {
      const id = name + '/' + i
      claims.push({ id, input, expected })
      try {
        const value = await observe(structuredClone(input))
        if (value !== MISSING) observations.push({ id, actual: canonical(value) })
      } catch (cause) {
        throw Error(
          id +
            ' on ' +
            JSON.stringify(input) +
            ': ' +
            (cause instanceof Error ? cause.message : String(cause)),
          { cause }
        )
      }
    }
    const result = verify({ claims, observations })
    if (!result.passed) {
      const i = result.checks.findIndex((check) => check.status === result.status)
      counterexamples.push({ line, input: rows[i].input, ...result.checks[i] })
    }
    coverage.push({ id: name, assignments: rows.length, status: result.status })
    for (const claim of claims) replay.claims.push(claim)
    for (const observation of observations) replay.observations.push(observation)
  }
  return { ...summarize(coverage), coverage, counterexamples, replay }
}

/**
 * Visit every reachable state/event pair of a deterministic finite model.
 * Breadth-first search retains a shortest input trace to each state. The
 * host must observe the same state projection after executing the trace.
 */
export function transitions({ initial, events, next, maxStates = 1000 }) {
  if (!Number.isSafeInteger(maxStates) || maxStates < 1) throw Error('Invalid state limit')
  const alphabet = assignments({ event: events })
  const start = canonical(initial)
  const states = [{ state: start, trace: [] }]
  const visited = new Set([JSON.stringify(start)])
  const edges = []
  for (const { state, trace } of states) {
    for (const { event } of alphabet) {
      if (edges.length >= 100000) throw Error('Transition limit exceeded')
      const target = canonical(next(structuredClone(state), structuredClone(event)))
      const key = JSON.stringify(target)
      edges.push({ state, trace, event })
      if (visited.has(key)) continue
      if (visited.size >= maxStates) throw Error('State limit exceeded')
      states.push({ state: target, trace: [...trace, event] })
      visited.add(key)
    }
  }
  return edges
}
