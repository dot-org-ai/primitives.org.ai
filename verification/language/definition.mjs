import { parseDocument, visit } from 'yaml'
import { Graph, validateGraph } from '../../packages/graphdl/dist/index.js'
import { canonical } from '../../packages/digital-specs/src/verify.mjs'

const noun = /^[A-Z][a-zA-Z0-9]*$/
const field = /^[a-z][a-zA-Z0-9]*$/
const reference = /^[A-Z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*$/
const returnType = /^(?:[A-Z][a-zA-Z0-9]*|string|number|boolean)(?:\[\])?$/
const signature = /^([A-Z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*)\(([^()]*)\)$/

function expect(ok, message) {
  if (!ok) throw Error(message)
}

function identifier(key, pattern, at) {
  expect(
    typeof key === 'string' && key !== 'constructor' && pattern.test(key),
    'Invalid ' + at + ' ' + JSON.stringify(key)
  )
}

function record(value, at, fields) {
  expect(value && typeof value === 'object' && !Array.isArray(value), 'Expected a mapping at ' + at)
  const rows = Object.entries(value)
  if (fields)
    for (const [key] of rows) expect(fields.includes(key), 'Unknown field ' + at + '.' + key)
  return rows
}

function words(list, at, pattern = reference) {
  expect(Array.isArray(list), 'Expected a list at ' + at)
  for (const key of list) identifier(key, pattern, at)
  expect(new Set(list).size === list.length, 'Duplicate entry at ' + at)
  return list
}

function message(value, at) {
  expect(typeof value === 'string' && value.trim(), 'Expected text at ' + at)
}

function guarantees(items, at) {
  for (const [key, expected] of record(items, at)) {
    identifier(key, field, at)
    expect(!['returned', 'steps'].includes(key), 'Reserved observation at ' + at)
    if (typeof expected !== 'boolean' && !Number.isSafeInteger(expected))
      message(expected, at + '.' + key)
  }
}

function money(value, at, price = false) {
  record(value, at, price ? ['amount', 'currency', 'per'] : ['amount', 'currency'])
  identifier(value.currency, /^[A-Z]{3}$/, 'currency at ' + at)
  expect(
    Number.isSafeInteger(value.amount) && value.amount >= 0,
    'Expected nonnegative minor units at ' + at
  )
  if (price) message(value.per, at + '.per')
}

function checkTypes(types) {
  for (const [name, fields] of record(types, 'types')) {
    identifier(name, noun, 'type')
    const entries = record(fields, name)
    expect(entries.length, 'Empty type ' + name)
    for (const [key, value] of entries) {
      identifier(key, field, name + ' field')
      message(value, name + '.' + key)
    }
  }
  const result = validateGraph(Graph(types))
  for (const issue of [...result.errors, ...result.warnings]) throw Error(issue.message)
}

// Read only the YAML header. Keep prose in the revision without executing it.
export function read(source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const end = lines.indexOf('---', 1)
  expect(lines[0] === '---' && end > 1, 'Expected MDXLD frontmatter between --- lines')
  const doc = parseDocument(lines.slice(1, end).join('\n') + '\n', {
    uniqueKeys: true,
    stringKeys: true,
    strict: true,
  })
  const issue = doc.errors[0] ?? doc.warnings[0]
  if (issue) throw issue
  visit(doc, (_, node) => {
    expect(!node?.tag && !node?.anchor, 'Explicit tags and anchors are unsupported')
    if (typeof node?.value === 'number') {
      expect(/^-?(?:0|[1-9][0-9]*)$/.test(node.source), 'Use decimal integers or quoted strings')
    }
  })
  return define(doc.toJS({ maxAliasCount: 0 }), lines.slice(end + 1).join('\n'))
}

// Both authoring paths use the same validator. Only JSON data enters the graph.
export function define(header, body = '') {
  const data = canonical(header)
  record(data, 'module', [
    '$id',
    '$context',
    '$type',
    'description',
    'types',
    'requires',
    'ensures',
    'provides',
    'roles',
    'offers',
  ])
  expect(typeof body === 'string', 'Expected a Markdown body')
  const {
    $id,
    $type,
    $context,
    description,
    types = {},
    provides,
    requires = [],
    ensures = {},
    roles = {},
    offers = {},
  } = data
  expect($context === 'https://schema.org.ai', 'Expected $context https://schema.org.ai')
  const url = typeof $id === 'string' && URL.parse($id)
  expect(
    url && url.protocol === 'https:' && !url.username && !url.password && url.href === $id,
    'Expected a canonical HTTPS $id'
  )
  identifier($type, noun, '$type')
  if (description !== undefined) message(description, 'description')
  if (data.types !== undefined) checkTypes(types)
  words(requires, 'requires')
  guarantees(ensures, 'ensures')
  for (const [role, policy] of record(roles, 'roles')) {
    identifier(role, noun, 'role')
    record(policy, role, ['may', 'budget', 'escalate'])
    words(policy.may, role + '.may')
    money(policy.budget, role + '.budget')
    identifier(policy.escalate, noun, 'escalation destination')
    expect(policy.escalate !== role, role + ' cannot escalate to itself')
  }

  const operations = {}
  for (const [label, value] of record(provides, 'provides')) {
    const match = signature.exec(label)
    expect(match, 'Expected Noun.verb(parameters) at ' + label)
    const [, id, args] = match
    expect(!Object.hasOwn(operations, id), 'Duplicate capability ' + id)
    const params = words(args ? args.split(',').map((p) => p.trim()) : [], label, field)
    const op = typeof value === 'string' ? { returns: value } : value
    record(op, label, ['returns', 'description', 'requires', 'ensures', 'steps', 'on', 'by'])
    identifier(op.returns, returnType, label + ' result')
    if (op.description !== undefined) message(op.description, label)
    const { requires: local = [], ensures: extra = {}, steps = [] } = op
    words(local, label + '.requires')
    words(steps, label + '.steps')
    if (op.steps !== undefined) expect(steps.length, 'Empty steps at ' + label)
    const needs = [...new Set([...requires, ...local, ...steps])].sort()
    guarantees(extra, label + '.ensures')
    for (const [key, expected] of Object.entries(extra)) {
      expect(
        !Object.hasOwn(ensures, key) || ensures[key] === expected,
        'Conflicting inherited guarantee ' + id + '.' + key
      )
    }
    if (op.on !== undefined) {
      identifier(op.on, reference, label + ' event')
      expect(op.by !== undefined, 'An event needs a role at ' + label)
    }
    if (op.by !== undefined) {
      identifier(op.by, noun, label + ' role')
      expect(Object.hasOwn(roles, op.by), 'Unknown role ' + op.by)
      for (const ref of needs)
        expect(roles[op.by].may.includes(ref), op.by + ' cannot invoke ' + ref)
    }
    operations[id] = {
      ...op,
      params,
      provider: $id,
      requires: needs,
      ensures: { ...ensures, ...extra },
      inherited: { requires: [...requires], ensures: Object.keys(ensures) },
    }
  }
  expect(Object.keys(operations).length, 'Expected at least one capability')
  for (const [name, offer] of record(offers, 'offers')) {
    identifier(name, noun, 'offer')
    record(offer, name, ['includes', 'price'])
    expect(words(offer.includes, name + '.includes').length, 'Empty offer ' + name)
    for (const id of offer.includes)
      expect(Object.hasOwn(operations, id), name + ' cannot sell an undeclared operation ' + id)
    money(offer.price, name + '.price', true)
  }
  return { header: data, body, operations }
}
