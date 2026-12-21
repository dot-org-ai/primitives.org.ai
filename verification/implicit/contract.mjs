import { createHash } from 'node:crypto'
import { Graph, bindScalarTypes } from '../../packages/graphdl/dist/index.js'
import { canonical } from '../../packages/digital-specs/src/verify.mjs'
import catalog from './catalog.json' with { type: 'json' }

export { catalog }
const hash = (data) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(data)))
    .digest('hex')

function resolveField(parents, type, registry, path = []) {
  if (type === 'string') return { ensures: {}, defaults: {}, origins: {} }
  const entry = registry.types[type]
  if (!Object.hasOwn(registry.types, type) || path.includes(type) || path.length >= 32)
    throw Error('Missing or cyclic type ' + type)
  const use = resolveField(parents, entry.base, registry, [...path, type])
  parents.set(type, entry)
  Object.assign(use.ensures, entry.ensures)
  Object.assign(use.defaults, entry.defaults)
  for (const key of Object.keys({ ...entry.ensures, ...entry.defaults })) use.origins[key] = type
  return use
}

export function days(value) {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,5}d$/.test(value))
    throw Error('Expected a positive whole number of days')
  return Number(value.slice(0, -1))
}

function compare(id, use, parents) {
  const conflicts = []
  for (const [parent, entry] of parents) {
    // Adding a caller obligation breaks substitutability even when the result improves.
    for (const [rule, required] of Object.entries(entry.requires ?? {})) {
      const actual = use.requires[rule]
      if (!required && actual) conflicts.push({ use: id, parent, rule, required, actual })
    }
    // Guards are obligations on the provider, including the refusal path.
    const promises = { ...entry.ensures, ...entry.guards, ...entry.otherwise }
    const effective = { ...use.ensures, ...use.guards, ...use.otherwise }
    for (const [rule, required] of Object.entries(promises)) {
      const actual = effective[rule]
      const satisfies = rule === 'maxAge' ? days(actual) <= days(required) : actual === required
      if (!satisfies) conflicts.push({ use: id, parent, rule, required, actual })
    }
  }
  return conflicts
}

function resolveOperation(id, argument, type, registry, parents) {
  const operation = registry.operations[id]
  if (!operation || operation.output !== type || !Object.hasOwn(operation.input, argument))
    throw Error('Unknown operation or signature ' + id)
  parents.set(registry.id + '/' + id, operation)
  const { output: _output, ...use } = structuredClone(operation)
  const rules = {
    ...use.requires,
    ...use.guards,
    ...use.ensures,
    ...use.otherwise,
    ...use.defaults,
  }
  use.origins = Object.fromEntries(Object.keys(rules).map((name) => [name, registry.id + '/' + id]))
  return use
}

function compose(uses) {
  const obligations = {}
  for (const [id, use] of Object.entries(uses)) {
    use.includes = use.input
      ? Object.keys(uses).filter((other) => other.startsWith(use.type + '.') && !uses[other].input)
      : []
    if (use.otherwise)
      obligations[id + '.denied'] = Object.fromEntries(
        Object.entries(use.otherwise).map(([key, value]) => [id + '.' + key, value])
      )
    obligations[id] = Object.fromEntries(
      [id, ...use.includes].flatMap((target) =>
        Object.entries({ type: uses[target].type, ...uses[target].ensures }).map(([key, value]) => [
          target + '.' + key,
          value,
        ])
      )
    )
  }
  return obligations
}

function mapping(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length)
    throw Error('Expected a non-empty mapping')
  return value
}

function parseDefinition(document, registry) {
  const source = mapping(canonical(document))
  const declarations = new Map()
  const nouns = {}
  for (const [noun, fields] of Object.entries(source)) {
    if (!/^[A-Z]\w*$/.test(noun)) throw Error('Invalid Noun ' + noun)
    nouns[noun] = {}
    for (const [key, raw] of Object.entries(mapping(fields))) {
      const signature = /^([a-z]\w*)\(([a-z]\w*)\)$/.exec(key)
      const id = noun + '.' + (signature?.[1] ?? key)
      if ((!signature && !/^[a-z]\w*$/.test(key)) || declarations.has(id))
        throw Error('Invalid or duplicate use ' + id)
      if (
        typeof raw !== 'string' &&
        Object.keys(mapping(raw)).some((k) => !['type', 'with'].includes(k))
      )
        throw Error('Use { type, with } to override ' + id)
      const { type, with: local = {} } = typeof raw === 'string' ? { type: raw } : raw
      if (typeof type !== 'string' || !/^(string|[A-Z]\w*)$/.test(type))
        throw Error('Expected one named type for ' + id)
      if (typeof raw !== 'string' && Object.hasOwn(raw, 'with')) mapping(local)
      declarations.set(id, { noun, key, type, local, argument: signature?.[2] })
      if (!signature) nouns[noun][key] = type
    }
  }
  const graph = bindScalarTypes(Graph(nouns), registry.types)
  return { source, declarations, graph }
}

// Operation signatures are behavior, so they cannot introduce data dependencies.
export function dataGraph(document, registry = catalog) {
  return parseDefinition(document, registry).graph
}

export function expand(document, registry = catalog) {
  const { source, declarations, graph } = parseDefinition(document, registry)
  const uses = {}
  const conflicts = []
  for (const [id, { noun, key, type, local, argument }] of declarations) {
    const parents = new Map()
    let use
    if (argument) use = resolveOperation(id, argument, type, registry, parents)
    else {
      const field = graph.entities.get(noun).fields.get(key)
      if (field.isRelation) {
        if (!graph.entities.has(field.relatedType))
          throw Error('Missing Noun or scalar type ' + type)
        use = { relation: field.relatedType, ensures: {}, defaults: {}, origins: {} }
      } else use = resolveField(parents, field.scalarType ?? field.type, registry)
    }
    const groups = [use.defaults, use.requires, use.guards, use.ensures, use.otherwise].filter(
      Boolean
    )
    const keys = groups.flatMap((group) => Object.keys(group))
    if (new Set(['type', 'guardFailed', ...keys]).size !== keys.length + 2)
      throw Error('Ambiguous contract rule for ' + id)
    for (const [name, value] of Object.entries(local)) {
      const group = groups.find((g) => Object.hasOwn(g, name))
      if (!group || typeof group[name] !== typeof value) throw Error('Invalid edit ' + name)
      group[name] = value
      use.origins[name] = id
    }
    conflicts.push(...compare(id, use, parents))
    uses[id] = { key, type, ...use }
  }
  const obligations = compose(uses)
  const contract = { source, registry: hash(registry), uses, conflicts, obligations }
  return { ...contract, revision: hash(contract) }
}

// Only write the explicit edit back to source. Expanded values never become overrides.
export function collapse(view) {
  return structuredClone(view.source)
}

export function edit(view, id, name, value) {
  const source = collapse(view)
  if (!Object.hasOwn(view.uses, id) || !Object.hasOwn(view.uses[id].origins, name))
    throw Error('Invalid edit ' + id + '.' + name)
  const { key, type } = view.uses[id]
  const fields = source[id.split('.')[0]]
  const local = { ...fields[key].with }
  if (value === undefined) delete local[name]
  else local[name] = value
  fields[key] = Object.keys(local).length ? { type, with: local } : type
  return source
}
