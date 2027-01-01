/**
 * The product in a startup definition: its sources, operations and cases. Loads nothing but the
 * checks of `@graphdl/core/definition`.
 *
 * @packageDocumentation
 */

import {
  at,
  checkData,
  fitsField,
  isFieldName,
  parseOperation,
  parseResult,
  parseTypes,
  type Checker,
  type OperationInput,
  type OperationResult,
  type OperationSignature,
  type Problem,
} from '@graphdl/core/definition'

/** `key` needs a key, and `account` a key whose identity a person has claimed. */
export type Access = 'anyone' | 'key' | 'account'

/** From the widest access to the tightest. */
export const ACCESS: readonly Access[] = ['anyone', 'key', 'account']

/** Where the records of one type come from. */
export interface ProductSource {
  readonly dataset: string
  /** The fields that name one record. `get` takes all of them. */
  readonly key: readonly string[]
  /** The fields that `find` can take. */
  readonly indexes: readonly string[]
  /** Such as `7 days`. */
  readonly refresh: string
  readonly credit: string
  readonly limits: string
}

export interface ProductStep {
  readonly id: string
  /** Another operation of the product, such as `Post.get`. */
  readonly use: string
  /** Each input of that operation, from `input.<name>` or `<earlier step>.<field>`. */
  readonly with: Readonly<Record<string, string>>
}

export interface ProductOperation {
  /** `Type` or `Type[]` */
  readonly returns: string
  readonly description: string
  readonly access: Access
  /** The most rows on a page. Only for `find`, and required there. */
  readonly limit?: number
  /** Required for every verb except `get` and `find`, which read a source. */
  readonly steps?: readonly ProductStep[]
}

type Fields = Readonly<Record<string, unknown>>

export interface ProductCases {
  readonly hit: { readonly with: Fields; readonly expect: Fields | readonly Fields[] }
  readonly miss: { readonly with: Fields }
}

export interface Product {
  readonly name: string
  /** Rises when a change can break a caller. */
  readonly version: number
  /** Rises with every published change. */
  readonly release: number
  /** By type. */
  readonly sources: Readonly<Record<string, ProductSource>>
  /** By signature, such as `Post.find(author, tag?)`. */
  readonly operations: Readonly<Record<string, ProductOperation>>
  /** By operation, such as `Post.find`. */
  readonly cases: Readonly<Record<string, ProductCases>>
}

type Graph = ReturnType<typeof parseTypes>['graph']

/** An operation while it is checked. Parts that are wrong are missing. */
interface Known {
  readonly path: string
  readonly signature: OperationSignature
  readonly result: OperationResult | undefined
  readonly steps: unknown
}

const fieldsOf = (graph: Graph, type: string | undefined) =>
  type === undefined ? undefined : graph.entities.get(type)?.fields

/** The first ten names, for a message. */
const list = (names: Iterable<string>) => [...names].slice(0, 10).join(', ').slice(0, 300)

/**
 * Returns everything that is wrong with a product. Any value is safe to pass. `types` is the block
 * of types that the product uses. Check that one with `parseTypes`.
 */
export function checkProduct(product: unknown, types: unknown, path = 'product'): Problem[] {
  const { graph } = parseTypes(types)
  return checkData(product, path, (checker, data) => {
    const row = checker.fields(data, path, [
      'name',
      'version',
      'release',
      'sources',
      'operations',
      'cases',
    ])
    if (!row) return
    checker.text(row.name, `${path}.name`)
    checker.whole(row.version, `${path}.version`)
    checker.whole(row.release, `${path}.release`)
    const sources = checkSources(checker, row.sources, `${path}.sources`, graph)
    const operations = checkOperations(
      checker,
      row.operations,
      `${path}.operations`,
      graph,
      sources
    )
    for (const operation of operations.values()) checkSteps(checker, operation, operations, graph)
    checkRecursion(checker, operations)
    checkCases(checker, row.cases, `${path}.cases`, graph, operations)
  })
}

interface KnownSource {
  readonly key: readonly string[]
  readonly indexes: readonly string[]
}

function checkSources(checker: Checker, value: unknown, path: string, graph: Graph) {
  const sources = new Map<string, KnownSource>()
  for (const [type, source, where] of checker.entries(value, path)) {
    const row = checker.fields(source, where, [
      'dataset',
      'key',
      'indexes',
      'refresh',
      'credit',
      'limits',
    ])
    if (!row) continue
    checker.address(row.dataset, `${where}.dataset`)
    checker.duration(row.refresh, `${where}.refresh`)
    checker.text(row.credit, `${where}.credit`)
    checker.text(row.limits, `${where}.limits`)
    const fields = fieldsOf(graph, type)
    if (!fields) checker.add('undeclared-type', where, `Declare the type ${type}.`)
    const names = (value: unknown, where: string, least: number) => {
      const found = checker.names(value, where, least)
      for (const name of fields ? found : []) {
        if (fields?.has(name)) continue
        checker.add('undeclared-field', where, `${type} has no field "${name}". Use one it has.`)
      }
      return found
    }
    sources.set(type, {
      key: names(row.key, `${where}.key`, 1),
      indexes: names(row.indexes, `${where}.indexes`, 0),
    })
  }
  return sources
}

function checkOperations(
  checker: Checker,
  value: unknown,
  path: string,
  graph: Graph,
  sources: ReadonlyMap<string, KnownSource>
) {
  const operations = new Map<string, Known>()
  for (const [label, operation, where] of checker.entries(value, path, 1)) {
    const signature = parseOperation(label)
    if (!signature) {
      const message = 'Write it as Type.verb(input, optional?), each input once.'
      checker.add('wrong-signature', where, message)
    }
    const verb = signature?.verb
    const reads = verb === 'get' || verb === 'find'
    const required = ['returns', 'description', 'access'] as const
    const row = checker.fields(
      operation,
      where,
      verb === 'find'
        ? [...required, 'limit']
        : signature && !reads
        ? [...required, 'steps']
        : required,
      signature ? [] : ['limit', 'steps']
    )
    checker.text(row?.description, `${where}.description`)
    checker.oneOf(row?.access, `${where}.access`, ACCESS)
    checker.whole(row?.limit, `${where}.limit`)
    const returns = checkResult(checker, row?.returns, `${where}.returns`, graph)
    if (!signature) continue

    const { id, type, inputs } = signature
    if (operations.has(id)) {
      checker.add('repeated', where, `Declare ${id} once.`)
      continue
    }
    const result = reads ? { type, list: verb === 'find' } : returns
    operations.set(id, { path: where, signature, result, steps: reads ? undefined : row?.steps })
    const fields = fieldsOf(graph, type)
    if (!fields) checker.add('undeclared-type', where, `Declare the type ${type}.`)
    for (const { name } of fields ? inputs : []) {
      if (fields?.has(name)) continue
      const message = `${type} has no field "${name}". An input is a field of the type it is on.`
      checker.add('undeclared-field', where, message)
    }
    if (!reads) continue

    const source = sources.get(type)
    if (!source) {
      checker.add('no-source', where, `Add a source for ${type}. \`${verb}\` reads from it.`)
    } else if (verb === 'get') checkGet(checker, where, inputs, source)
    else checkFind(checker, where, inputs, source)
    const expected = verb === 'get' ? type : `${type}[]`
    if (returns && row?.returns !== expected) {
      checker.add(
        'wrong-result',
        `${where}.returns`,
        `Write ${expected}. \`${verb}\` returns that.`
      )
    }
  }
  return operations
}

function checkResult(checker: Checker, value: unknown, path: string, graph: Graph) {
  if (value === undefined) return undefined
  const result = typeof value === 'string' ? parseResult(value) : undefined
  if (!result) checker.add('wrong-result', path, 'Write a declared type, as Type or Type[].')
  else if (!fieldsOf(graph, result.type)) {
    checker.add('undeclared-type', path, `Declare the type ${result.type}, or return another one.`)
    return undefined
  }
  return result
}

type Inputs = readonly OperationInput[]

function checkGet(checker: Checker, path: string, inputs: Inputs, { key }: KnownSource): void {
  const names = new Set(inputs.map(({ name }) => name))
  const whole = names.size === key.length && key.every((name) => names.has(name))
  if (whole && inputs.every(({ optional }) => !optional)) return
  const message = `Take exactly the key of the source: get(${list(key)}).`
  checker.add('wrong-key', path, message)
}

function checkFind(checker: Checker, path: string, inputs: Inputs, { indexes }: KnownSource): void {
  if (!inputs.length) checker.add('empty', path, 'Take at least one indexed field.')
  for (const { name } of inputs) {
    if (name === 'cursor') {
      checker.add('reserved-input', path, 'Use another name than "cursor". Paging adds that one.')
    } else if (!indexes.includes(name)) {
      const message = `Add "${name}" to the indexes of the source, or leave this input out.`
      checker.add('unindexed-field', path, message)
    }
  }
}

function checkSteps(
  checker: Checker,
  { path, signature, result, steps }: Known,
  operations: ReadonlyMap<string, Known>,
  graph: Graph
): void {
  if (steps === undefined) return
  const where = `${path}.steps`
  if (!Array.isArray(steps) || !steps.length) {
    checker.add('empty', where, 'Write a list of one step or more.')
    return
  }
  const ids: unknown[] = steps.map((step: unknown) => (step as { id?: unknown } | null)?.id)
  const earlier = new Map<string, OperationResult | undefined>()
  const inputs = new Map(signature.inputs.map((input) => [input.name, input]))

  /** The field that `input.a` or `step.a` names, or undefined after it was reported or unknown. */
  const origin = (text: unknown, path: string) => {
    const parts = typeof text === 'string' && text.length < 1000 ? text.split('.') : []
    const [from = '', name = ''] = parts
    if (parts.length !== 2 || !isFieldName(from) || !isFieldName(name)) {
      const message = 'Write input.<name> or <earlier step id>.<field>.'
      checker.add('wrong-reference', path, message)
      return undefined
    }
    if (from === 'input') {
      const input = inputs.get(name)
      const field = fieldsOf(graph, signature.type)?.get(name)
      if (input) return field && { field, optional: input.optional }
      checker.add(
        'undeclared-input',
        path,
        `Add the input "${name}" to ${signature.id}, or use another.`
      )
      return undefined
    }
    if (!earlier.has(from)) {
      const later = ids.includes(from)
      checker.add(
        later ? 'step-order' : 'unknown-step',
        path,
        later ? `Move the step "${from}" before this one.` : `Add an earlier step "${from}".`
      )
      return undefined
    }
    const result = earlier.get(from)
    if (result?.list) {
      const message = `Use a step that returns one record. "${from}" returns a list, without fields.`
      checker.add('wrong-reference', path, message)
      return undefined
    }
    const field = fieldsOf(graph, result?.type)?.get(name)
    if (result && !field) {
      checker.add(
        'undeclared-field',
        path,
        `${result.type} has no field "${name}". Use one it has.`
      )
    }
    return field && { field, optional: false }
  }

  steps.forEach((step: unknown, index) => {
    const place = at(where, index)
    const row = checker.fields(step, place, ['id', 'use', 'with'])
    if (!row) return
    const { id } = row
    const named = typeof id === 'string' && isFieldName(id) && id !== 'input'
    if (id !== undefined && !named) {
      checker.add('wrong-name', `${place}.id`, 'Use letters and digits, and not "input": company.')
    }
    if (named && earlier.has(id)) checker.add('repeated', `${place}.id`, `Name one step "${id}".`)

    const used = typeof row.use === 'string' ? operations.get(row.use) : undefined
    if (row.use !== undefined && !used) {
      const message = `Use one of these operations: ${list(operations.keys())}.`
      checker.add('unknown-operation', `${place}.use`, message)
    }
    const given = checker.entries(row.with, `${place}.with`)
    for (const [name, text, path] of given) {
      const from = origin(text, path)
      if (!used) continue
      const input = used.signature.inputs.find((input) => input.name === name)
      const field = fieldsOf(graph, used.signature.type)?.get(name)
      if (!input) {
        checker.add('undeclared-input', path, `${used.signature.id} takes no "${name}". Remove it.`)
      } else if (from && field && !sameType(from.field, field)) {
        const message = `Use a value of type ${field.type}${field.isArray ? '[]' : ''}.`
        checker.add('wrong-type', path, message)
      } else if (from?.optional && !input.optional) {
        const message = `${used.signature.id} always needs "${name}". Take it from a required input.`
        checker.add('optional-input', path, message)
      }
    }
    if (row.with !== undefined && used) {
      const names = new Set(given.map(([name]) => name))
      checkRequired(checker, used.signature, names, `${place}.with`)
    }
    if (named) earlier.set(id, used?.result)
    const last = index === steps.length - 1
    if (!last || !result || !used?.result) return
    if (result.type !== used.result.type || result.list !== used.result.list) {
      const type = `${used.result.type}${used.result.list ? '[]' : ''}`
      const message = `Write ${type}, the result of the last step, or add a step.`
      checker.add('wrong-result', `${path}.returns`, message)
    }
  })
}

type Field = Parameters<typeof fitsField>[0]
const sameType = (a: Field, b: Field) => a.type === b.type && a.isArray === b.isArray

function checkRequired(
  checker: Checker,
  { id, inputs }: OperationSignature,
  given: ReadonlySet<string>,
  path: string
): void {
  for (const { name, optional } of inputs) {
    if (!optional && !given.has(name)) {
      checker.add('missing-input', at(path, name), `Add "${name}". ${id} needs it.`)
    }
  }
}

/** The operations that the steps of each operation use. */
function usesOf(steps: unknown): string[] {
  if (!Array.isArray(steps)) return []
  const uses = steps.map((step: unknown) => (step as { use?: unknown } | null)?.use)
  return [...new Set(uses)].filter((use) => typeof use === 'string')
}

function checkRecursion(checker: Checker, operations: ReadonlyMap<string, Known>): void {
  // Takes away operations that use none of the rest, until only those that never end are left
  const waits = new Map<string, number>()
  const usedBy = new Map<string, string[]>()
  for (const [id, { steps }] of operations) {
    const uses = usesOf(steps).filter((use) => operations.has(use))
    waits.set(id, uses.length)
    for (const use of uses) {
      const users = usedBy.get(use)
      if (users) users.push(id)
      else usedBy.set(use, [id])
    }
  }
  const ready = [...waits].filter(([, count]) => count === 0).map(([id]) => id)
  for (const id of ready) {
    waits.delete(id)
    for (const user of usedBy.get(id) ?? []) {
      const count = waits.get(user)! - 1
      waits.set(user, count)
      if (count === 0) ready.push(user)
    }
  }
  for (const id of waits.keys()) {
    const message = `Remove a step. ${id} uses operations that lead back to one of themselves.`
    checker.add('recursion', `${operations.get(id)!.path}.steps`, message)
  }
}

function checkCases(
  checker: Checker,
  value: unknown,
  path: string,
  graph: Graph,
  operations: ReadonlyMap<string, Known>
): void {
  const rows = checker.entries(value, path)
  const given = new Set(rows.map(([id]) => id))
  for (const id of value === undefined ? [] : operations.keys()) {
    if (!given.has(id)) checker.add('missing-case', at(path, id), `Add a hit and a miss for ${id}.`)
  }
  for (const [id, cases, where] of rows) {
    const operation = operations.get(id)
    if (!operation) {
      const message = `Remove it, or name one of these: ${list(operations.keys())}.`
      checker.add('unknown-operation', where, message)
    }
    const row = checker.fields(cases, where, ['hit', 'miss'])
    for (const name of ['hit', 'miss'] as const) {
      if (row?.[name] === undefined) continue
      const here = `${where}.${name}`
      const fields = name === 'hit' ? (['with', 'expect'] as const) : (['with'] as const)
      const example: { readonly with?: unknown; readonly expect?: unknown } | undefined =
        checker.fields(row[name], here, fields)
      if (!operation || !example) continue
      checkInput(checker, example.with, `${here}.with`, graph, operation.signature)
      checkExpected(checker, example.expect, `${here}.expect`, graph, operation.result)
    }
  }
}

function checkInput(
  checker: Checker,
  value: unknown,
  path: string,
  graph: Graph,
  signature: OperationSignature
): void {
  const given = checker.entries(value, path)
  const fields = fieldsOf(graph, signature.type)
  for (const [name, item, where] of given) {
    if (signature.inputs.some((input) => input.name === name)) {
      checkValue(checker, fields?.get(name), item, where)
    } else {
      checker.add('undeclared-input', where, `${signature.id} takes no "${name}". Remove it.`)
    }
  }
  if (value === undefined) return
  checkRequired(checker, signature, new Set(given.map(([name]) => name)), path)
}

function checkExpected(
  checker: Checker,
  value: unknown,
  path: string,
  graph: Graph,
  result: OperationResult | undefined
): void {
  if (value === undefined || !result) return
  const fields = fieldsOf(graph, result.type)
  if (!fields) return
  const record = (value: unknown, path: string) => {
    for (const [name, item, where] of checker.entries(value, path, 1)) {
      if (fields.has(name)) checkValue(checker, fields.get(name), item, where)
      else
        checker.add('undeclared-field', where, `${result.type} has no field "${name}". Remove it.`)
    }
  }
  if (!result.list) record(value, path)
  else if (!Array.isArray(value)) checker.add('wrong-type', path, 'Write a list of rows.')
  else {
    if (!value.length) checker.add('empty', path, 'Expect at least one row.')
    value.forEach((row: unknown, index) => record(row, at(path, index)))
  }
}

function checkValue(checker: Checker, field: Field | undefined, value: unknown, path: string) {
  if (!field || fitsField(field, value)) return
  const type = `${field.type}${field.isArray ? '[]' : ''}`
  checker.add('wrong-type', path, `Write a value of type ${type}.`)
}
