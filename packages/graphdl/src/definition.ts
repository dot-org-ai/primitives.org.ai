/**
 * Checks for definitions written as data: a block of types, operation signatures, and the plain
 * values around them. Loads no Node module, so it runs in any JavaScript runtime.
 *
 * @packageDocumentation
 */

import { PRIMITIVE_TYPES } from './dependency-graph.js'
import { Graph } from './graph.js'
import type { ParsedField, ParsedGraph } from './types.js'
import { validateGraph } from './validate.js'

export { canonicalize } from './ids/canonical-json.js'

// =============================================================================
// Problems
// =============================================================================

/** One thing that is wrong, where it is, and what to write instead. */
export interface Problem {
  readonly code: string
  /** Such as `product.operations["Post.get(id)"].access`. Empty for the whole value. */
  readonly path: string
  readonly message: string
}

/** The path of a field or list item. */
export function at(path: string, key: string | number): string {
  if (typeof key === 'number') return `${path}[${key}]`
  if (!/^[$A-Za-z][$\w]*$/.test(key)) return `${path}[${JSON.stringify(key)}]`
  return path ? `${path}.${key}` : key
}

/** A rejected value as it may appear in a message. */
function show(value: unknown): string {
  if (value !== null && typeof value === 'object') return Array.isArray(value) ? 'a list' : 'fields'
  const text = JSON.stringify(value)
  return text.length > 80 ? text.slice(0, 80) + '…' : text
}

const TYPE_NAME = /^[A-Z][A-Za-z0-9]*$/
const FIELD_NAME = /^[a-z][A-Za-z0-9]*$/
/** Control characters, and the marks that change the direction of text. */
const HIDDEN = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u
const DURATION = /^(?:1 (?:minute|hour|day)|(?:[2-9]|[1-9]\d{1,4}) (?:minutes|hours|days))$/

/** The length of a valid duration, so that `7 days` equals `168 hours`. */
export function minutesOf(duration: string): number {
  const [count, unit = ''] = duration.split(' ')
  return Number(count) * (unit.startsWith('day') ? 1440 : unit.startsWith('hour') ? 60 : 1)
}

/** A name such as `thingLabel`. Names that every object has, such as `constructor`, are refused. */
export const isFieldName = (name: string): boolean =>
  FIELD_NAME.test(name) && !(name in Object.prototype)

/**
 * Collects problems. Each check passes over `undefined`, because `fields` has reported what is
 * missing by then.
 */
export class Checker {
  readonly problems: Problem[] = []

  add(code: string, path: string, message: string): void {
    this.problems.push({ code, path, message })
  }

  /** A mapping with only these fields. */
  fields<R extends string, O extends string = never>(
    value: unknown,
    path: string,
    required: readonly R[],
    optional: readonly O[] = []
  ): { readonly [key in R | O]?: unknown } | undefined {
    const rows = this.entries(value, path)
    if (!isMapping(value)) return undefined
    const known: readonly string[] = [...required, ...optional]
    for (const [key, , where] of rows) {
      if (!known.includes(key)) {
        this.add('unknown-field', where, `Remove this field. Known here: ${known.join(', ')}.`)
      }
    }
    for (const key of required) {
      if (!Object.hasOwn(value, key)) this.add('missing-field', at(path, key), `Add \`${key}\`.`)
    }
    return value as { readonly [key in R | O]?: unknown }
  }

  /** Each key, value and path of a mapping with names of the author's choice. */
  entries(value: unknown, path: string, least = 0): [key: string, value: unknown, path: string][] {
    if (value === undefined) return []
    if (isMapping(value)) {
      const rows = Object.entries(value)
      if (rows.length < least) this.add('empty', path, 'Write at least one field.')
      return rows.map(([key, row]) => [key, row, at(path, key)])
    }
    this.add('wrong-type', path, `Write a mapping of fields, not ${show(value)}.`)
    return []
  }

  /** One line of text of at least this many characters. */
  text(value: unknown, path: string, least = 1): void {
    if (value === undefined) return
    if (typeof value !== 'string' || !value.trim()) {
      this.add('wrong-type', path, `Write some text, not ${show(value)}.`)
    } else if (HIDDEN.test(value)) {
      const message = 'Write one line, without control characters or marks that turn its direction.'
      this.add('hidden-character', path, message)
    } else if (value.trim().length < least) {
      this.add('too-short', path, `Write at least ${least} characters.`)
    }
  }

  /** A whole number that JavaScript holds exactly. Says whether it is one. */
  whole(value: unknown, path: string, least = 1, most = Number.MAX_SAFE_INTEGER): value is number {
    const whole = Number.isSafeInteger(value)
    if (whole && (value as number) >= least && (value as number) <= most) return true
    if (value !== undefined) {
      const range = most === Number.MAX_SAFE_INTEGER ? `at least ${least}` : `${least} to ${most}`
      this.add('wrong-type', path, `Write a whole number of ${range}, not ${show(value)}.`)
    }
    return false
  }

  oneOf(value: unknown, path: string, allowed: readonly unknown[]): void {
    if (value === undefined || allowed.includes(value)) return
    const list = allowed.map(show).join(' or ')
    this.add('wrong-value', path, `Write ${list}, not ${show(value)}.`)
  }

  duration(value: unknown, path: string): void {
    if (value === undefined || (typeof value === 'string' && DURATION.test(value))) return
    this.add(
      'wrong-value',
      path,
      `Write a number of minutes, hours or days, such as "24 hours", not ${show(value)}.`
    )
  }

  /** An https address in the one spelling that the URL standard gives it. */
  address(value: unknown, path: string): void {
    if (value === undefined) return
    let url: URL | undefined
    try {
      url = new URL(value as string)
    } catch {
      // Reported below
    }
    const plain = url?.protocol === 'https:' && !url.username && !url.password
    if (plain && typeof value === 'string' && url!.href === value) return
    const example = plain ? url!.href : 'https://example.com/name'
    this.add('wrong-value', path, `Write an address such as ${show(example)}, not ${show(value)}.`)
  }

  /** A list of different texts. Returns those that are texts. */
  names(value: unknown, path: string, least = 1): string[] {
    if (value === undefined) return []
    if (!Array.isArray(value)) {
      this.add('wrong-type', path, `Write a list, not ${show(value)}.`)
      return []
    }
    if (value.length < least) this.add('empty', path, 'Name at least one.')
    const seen = new Set<string>()
    value.forEach((name: unknown, index) => {
      if (typeof name !== 'string') {
        this.add('wrong-type', at(path, index), `Write a name, not ${show(name)}.`)
      } else if (seen.has(name)) {
        this.add('repeated', at(path, index), `Remove the second ${show(name)}.`)
      } else seen.add(name)
    })
    return [...seen]
  }
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// =============================================================================
// Plain data
// =============================================================================

const MAX_DEPTH = 32
/** Values and characters together. */
const MAX_SIZE = 64_000
/** Paths repeat the names of fields, so long ones would make many problems very large. */
const MAX_KEY = 500

class Unreadable extends Error {
  constructor(readonly path: string, message: string) {
    super(message)
  }
}

/**
 * Copies plain JSON data, and reports every value in it that is none. Such a value is `null` in the
 * copy. There is no copy if the value has a cycle, is too large or cannot be read.
 */
export function readData(value: unknown, path = ''): { data?: unknown; problems: Problem[] } {
  const checker = new Checker()
  let size = 0
  const spend = (amount: number, where: string) => {
    size += amount
    if (size > MAX_SIZE) throw new Unreadable(where, 'Make the definition smaller.')
  }
  const refuse = (where: string, message: string) => {
    checker.add('not-data', where, message)
    return null
  }
  const copy = (item: unknown, where: string, inside: readonly object[]): unknown => {
    spend(typeof item === 'string' ? item.length + 1 : 1, where)
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return item
    if (typeof item === 'number') {
      if (Number.isInteger(item) ? Number.isSafeInteger(item) : Number.isFinite(item)) return item
      return refuse(where, 'Write a finite number that is exact, or quote it as text.')
    }
    if (item === undefined) return refuse(where, 'Leave the field out instead of undefined.')
    if (typeof item !== 'object') return refuse(where, `Write plain data, not a ${typeof item}.`)
    if (inside.includes(item)) throw new Unreadable(where, 'Remove the reference to itself.')
    if (inside.length === MAX_DEPTH) {
      throw new Unreadable(where, `Nest at most ${MAX_DEPTH} levels.`)
    }
    const parents = [...inside, item]
    const child = (key: string, name: string | number) => {
      const property = Object.getOwnPropertyDescriptor(item, key)
      if (property?.enumerable && 'value' in property) {
        return copy(property.value, at(where, name), parents)
      }
      return refuse(at(where, name), 'Write a plain value here.')
    }
    if (Array.isArray(item)) {
      spend(item.length, where)
      return Array.from({ length: item.length }, (_, index) => child(String(index), index))
    }
    const prototype: unknown = Object.getPrototypeOf(item)
    if (prototype !== null && prototype !== Object.prototype) {
      return refuse(where, 'Write plain fields, not an instance of a class.')
    }
    const fields: Record<string, unknown> = Object.create(null)
    for (const key of Reflect.ownKeys(item)) {
      if (typeof key === 'symbol') refuse(where, 'Remove the field named by a symbol.')
      else {
        if (key.length > MAX_KEY) {
          throw new Unreadable(where, `Use names of at most ${MAX_KEY} characters.`)
        }
        spend(key.length, where)
        if (key === '__proto__') refuse(at(where, key), 'Use another name for this field.')
        else fields[key] = child(key, key)
      }
    }
    return fields
  }
  try {
    return { data: copy(value, path, []), problems: checker.problems }
  } catch (error) {
    const known = error instanceof Unreadable
    checker.add(
      'not-data',
      known ? error.path : path,
      known ? error.message : 'Write plain data. This value cannot be read.'
    )
    return { problems: checker.problems }
  }
}

/** Runs a check on a copy of the value, and returns what is wrong with the data and the content. */
export function checkData(
  value: unknown,
  path: string,
  check: (checker: Checker, data: unknown) => void
): Problem[] {
  const { data, problems } = readData(value, path)
  if (data === undefined) return problems
  const checker = new Checker()
  check(checker, data)
  const reported = new Set(problems.map((problem) => problem.path))
  return [...problems, ...checker.problems.filter((problem) => !reported.has(problem.path))]
}

// =============================================================================
// Operation signatures
// =============================================================================

export interface OperationInput {
  readonly name: string
  readonly optional: boolean
}

/** What `Post.find(author, tag?)` says. */
export interface OperationSignature {
  /** `Post.find` */
  readonly id: string
  readonly type: string
  readonly verb: string
  readonly inputs: readonly OperationInput[]
}

/** What `Post` or `Post[]` says. */
export interface OperationResult {
  readonly type: string
  readonly list: boolean
}

const SIGNATURE = /^([A-Z][A-Za-z0-9]*)\.([a-z][A-Za-z0-9]*)\(([^()]*)\)$/

/** Reads `Type.verb(a, b?)`. Returns undefined for anything else, such as a repeated input. */
export function parseOperation(signature: string): OperationSignature | undefined {
  const [, type, verb, list] = SIGNATURE.exec(signature) ?? []
  if (!type || !verb || list === undefined || !isFieldName(verb)) return undefined
  const inputs = (list.trim() ? list.split(',') : []).map((item) => {
    const text = item.trim()
    const optional = text.endsWith('?')
    return { name: optional ? text.slice(0, -1) : text, optional }
  })
  const names = new Set(inputs.map(({ name }) => name))
  if (names.size !== inputs.length || ![...names].every(isFieldName)) return undefined
  return { id: `${type}.${verb}`, type, verb, inputs }
}

/** Reads `Type` or `Type[]`. Returns undefined for anything else. */
export function parseResult(result: string): OperationResult | undefined {
  const list = result.endsWith('[]')
  const type = list ? result.slice(0, -2) : result
  return TYPE_NAME.test(type) ? { type, list } : undefined
}

// =============================================================================
// Types
// =============================================================================

/** Long enough for any field, and short enough to parse quickly whatever it says. */
const MAX_FIELD = 500
/** Stands for a field that is reported already, so that its uses are not reported as well. */
const ANY = 'json'

/** Parses one field on its own and returns the message of an error. */
function fieldError(name: string, definition: unknown): string | undefined {
  const text = Array.isArray(definition) && definition.length === 1 ? definition[0] : definition
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_FIELD) {
    return 'Write a field type such as `string` or `string?`.'
  }
  try {
    Graph({ Type: { [name]: definition as string | [string] } })
    return undefined
  } catch (error) {
    return (error as Error).message
  }
}

/**
 * Parses a block of types whose fields are written as in `Graph`, and reports every problem. The
 * graph has each type with a valid name, so that more checks can use it.
 */
export function parseTypes(
  types: unknown,
  path = 'types'
): { graph: ParsedGraph; problems: Problem[] } {
  let graph = Graph({})
  const problems = checkData(types, path, (checker, data) => {
    const input: Record<string, Record<string, string | [string]>> = {}
    for (const [type, value, where] of checker.entries(data, path, 1)) {
      if (!TYPE_NAME.test(type)) {
        checker.add('wrong-name', where, 'Start the name of a type with a capital: OtherThing.')
        continue
      }
      const fields: Record<string, string | [string]> = {}
      for (const [name, definition, field] of checker.entries(value, where, 1)) {
        if (!isFieldName(name)) {
          checker.add('wrong-name', field, 'Use letters and digits for a field: thingLabel.')
          continue
        }
        const message = fieldError(name, definition)
        if (message) checker.add('wrong-field-type', field, message)
        fields[name] = message ? ANY : (definition as string | [string])
      }
      input[type] = fields
    }
    graph = Graph(input)
    const { errors, warnings } = validateGraph(graph)
    for (const { entity = '', field = '', message } of [...errors, ...warnings]) {
      checker.add('wrong-field-type', at(at(path, entity), field), `${message}.`)
    }
    const reported = new Set(checker.problems.map((problem) => problem.path))
    for (const [type, { fields }] of graph.entities) {
      for (const [name, field] of fields) {
        const where = at(at(path, type), name)
        const unknown = undeclared(field, graph)
        if (unknown === undefined || reported.has(where)) continue
        checker.add(
          'wrong-field-type',
          where,
          `Declare ${show(unknown)} in the types, or use a type such as \`string\`.`
        )
      }
    }
  })
  return { graph, problems }
}

/** The name in a field that is neither a primitive nor declared. */
function undeclared(field: ParsedField, graph: ParsedGraph): string | undefined {
  if (!field.isRelation && !PRIMITIVE_TYPES.has(field.type)) return field.type
  const { keyType, valueType, elementType, refTarget, structName, enumName } = field
  return [keyType, valueType, elementType, refTarget, structName, enumName].find(
    (name) => name !== undefined && !PRIMITIVE_TYPES.has(name) && !graph.entities.has(name)
  )
}

/** Whether a text is a day that exists, such as `2026-01-31`. */
function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const day = new Date(`${text}T00:00:00Z`)
  // Some days that do not exist, such as February 30, are read as a later one
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text)
}

const TIME = /^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?Z$/

/**
 * Whether a JSON value can stand in this field. A `date` is a day such as `2026-01-31`, and a
 * `datetime` is in UTC, such as `2026-01-31T09:30:00Z`. Other texts, such as `url`, are not read.
 */
export function fitsField(field: ParsedField, value: unknown): boolean {
  if (!field.isArray) return fitsType(field, value)
  return Array.isArray(value) && value.every((item) => fitsType(field, item))
}

function fitsType({ type, isRelation }: ParsedField, value: unknown): boolean {
  if (isRelation) return typeof value === 'string' || isMapping(value)
  switch (type) {
    case 'json':
      return true
    case 'boolean':
      return typeof value === 'boolean'
    case 'date':
      return typeof value === 'string' && isDay(value)
    case 'datetime':
      return typeof value === 'string' && isDay(value.slice(0, 10)) && TIME.test(value.slice(10))
    case 'int':
    case 'long':
    case 'bigint':
      return Number.isSafeInteger(value)
    case 'number':
    case 'float':
    case 'double':
    case 'decimal':
      return Number.isFinite(value)
    case 'map':
    case 'struct':
    case 'object':
      return isMapping(value)
    case 'list':
    case 'array':
      return Array.isArray(value)
    default:
      return typeof value === 'string'
  }
}
