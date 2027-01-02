import { createHash } from 'node:crypto'
import { canonical } from '../../packages/digital-specs/src/verify.mjs'
import { define } from './definition.mjs'

const digest = (value) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex')
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const names = (modules) => modules.map((m) => m.header.$id)
const unique = (items) => [...new Set(items)].sort()

// The host supplies one approved vocabulary and visibility scope. No network
// discovery, package lookup, catalog mutation or execution inside the resolver.
export function catalog(declarations) {
  const modules = declarations
    .map(({ header, body }) => define(header, body))
    .sort((a, b) => compare(a.header.$id, b.header.$id))
  if (new Set(names(modules)).size !== modules.length) throw Error('Duplicate module identity')
  const providers = new Map()
  const consumers = new Map()
  function add(index, key, value) {
    if (!index.has(key)) index.set(key, [])
    index.get(key).push(value)
  }
  for (const module of modules) {
    for (const [id, op] of Object.entries(module.operations)) {
      add(providers, id, module)
      for (const ref of op.requires) add(consumers, ref, id)
    }
  }

  function overview() {
    return modules.map(({ header, operations }) => ({
      id: header.$id,
      kind: header.$type,
      description: header.description ?? '',
      provides: Object.keys(operations),
      requires: unique(Object.values(operations).flatMap((op) => op.requires)),
      offers: Object.keys(header.offers ?? {}),
    }))
  }

  // An impact list is deliberately conservative. Even a method that is
  // currently missing or unselected can change how a future plan resolves.
  function affected(id) {
    const seen = new Set([id])
    for (const key of seen) for (const parent of consumers.get(key) ?? []) seen.add(parent)
    seen.delete(id)
    return [...seen].sort()
  }

  function resolve(root, bindings = {}) {
    const pending = []
    const selected = new Set()
    const done = new Set()
    const stack = []
    const steps = new Map()
    const choices = new Map(Object.entries(bindings))

    function visit(id) {
      if (stack.includes(id)) {
        pending.push({ reason: 'cycle', path: [...stack, id] })
        return
      }
      if (done.has(id)) return
      done.add(id)
      const matches = providers.get(id) ?? []
      const provider = choices.has(id)
        ? matches.find((m) => m.header.$id === choices.get(id))
        : matches.length === 1
        ? matches[0]
        : undefined
      if (!provider) {
        const reason = choices.has(id)
          ? 'unavailable binding'
          : matches.length
          ? 'ambiguous'
          : 'missing'
        pending.push({ reason, path: [...stack, id], candidates: names(matches) })
        return
      }
      const op = provider.operations[id]
      selected.add(provider)
      stack.push(id)
      for (const ref of op.requires) visit(ref)
      stack.pop()
      steps.set(id, op)
    }

    visit(root)
    for (const key of choices.keys()) if (!done.has(key)) throw Error('Unused binding ' + key)
    const operations = Object.fromEntries(steps)
    if (pending.length) return structuredClone({ root, pending, operations })
    const sources = modules
      .filter((m) => selected.has(m))
      .map(({ header, body }) => ({
        id: header.$id,
        revision: digest({ header, body }),
        roles: header.roles ?? {},
        offers: header.offers ?? {},
        types: header.types ?? {},
      }))
    const plan = { language: 'capabilities@0.1', root, operations, sources }
    return structuredClone({ ...plan, revision: digest(plan), pending })
  }

  return { overview, affected, resolve }
}

// A proposal cannot choose its own checks. The caller must supply the revision
// from separate review, even if the evidence itself names a matching proposal.
export function approveSelection(selection, approvedRevision) {
  if (selection.pending.length) throw Error('Unresolved requirements for ' + selection.root)
  const snapshot = structuredClone(selection)
  const { revision, pending, ...plan } = snapshot
  if (!revision || revision !== approvedRevision || digest(plan) !== approvedRevision)
    throw Error('Selected plan does not match the approved revision')
  return snapshot
}
