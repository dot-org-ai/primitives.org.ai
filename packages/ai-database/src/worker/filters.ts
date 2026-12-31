/**
 * Filters, sorting and paging of DatabaseDO.
 *
 * Each reader refuses what it does not understand. Skipping it would return, or delete, more than
 * the caller asked for.
 *
 * @packageDocumentation
 */

import { compareKeys, sortKey } from '../sort-order.js'
import { ValidationError } from '../validation.js'

/** Fields of a record that are columns, not part of its data */
const COLUMNS: Readonly<Record<string, string>> = {
  $id: 'id',
  $type: 'type',
  $createdAt: 'created_at',
  $updatedAt: 'updated_at',
}

const COMPARISONS = { $gt: '>', $gte: '>=', $lt: '<', $lte: '<=' } as const

type Comparison = keyof typeof COMPARISONS
type Scalar = string | number | boolean | null

/** One condition of a `where` */
type Condition = { field: string } & (
  | { op: '$eq'; value: Scalar }
  | { op: '$ne'; value: Scalar }
  | { op: '$in'; value: Scalar[] }
  | { op: '$nin'; value: Scalar[] }
  | { op: Comparison; value: string | number }
)

interface SqlPart {
  sql: string
  params: unknown[]
}

function invalid(name: string, reason: string): ValidationError {
  return new ValidationError(`Invalid ${name}: ${reason}`, 'Input', name)
}

function refuseUnknown(given: Iterable<string>, names: readonly string[]): void {
  const seen = new Set<string>()
  for (const name of given) {
    if (!names.includes(name)) {
      const known = names.length > 0 ? `. Use ${names.join(', ')}` : ''
      throw invalid(name, `this request does not take it${known}`)
    }
    if (seen.has(name)) throw invalid(name, 'must be given once')
    seen.add(name)
  }
}

/** Read the parameters of a URL that may have only these */
export function readParams(url: URL, names: readonly string[]): URLSearchParams {
  refuseUnknown(url.searchParams.keys(), names)
  return url.searchParams
}

/** Read a JSON object that may have only these keys, sent to a URL without parameters */
export async function readBody<T extends object>(
  request: Request,
  names: ReadonlyArray<keyof T & string>
): Promise<T> {
  readParams(new URL(request.url), [])
  const body: unknown = await request.json().catch(() => undefined)
  if (!isObject(body)) throw invalid('JSON body', 'must be an object')
  refuseUnknown(Object.keys(body), names)
  return body as T
}

/**
 * Split a field name into the names that lead to it: `profile.city` is `city` of `profile`.
 *
 * A quote, a backslash and control characters cannot be part of a JSON path of SQLite.
 */
function fieldPath(field: unknown, name: string): string[] {
  const path = typeof field === 'string' ? field.split('.') : []
  // eslint-disable-next-line no-control-regex -- refuses control characters
  const readable = (part: string) => part !== '' && !/["\\\x00-\x1f]/.test(part)
  if (path.length === 0 || path[0]!.startsWith('$') || !path.every(readable)) {
    throw invalid(name, `${JSON.stringify(field)} is not a field that can be queried`)
  }
  return path
}

/** Adds a parameter to a query and returns its placeholder, which the query can repeat */
export type Bind = (value: unknown) => string

/** What a query of a Durable Object can have */
const MAX_PARAMETERS = 100

/** @throws ValidationError if a query has more parameters than it can */
export function checkParameters(params: readonly unknown[]): void {
  if (params.length <= MAX_PARAMETERS) return
  throw invalid(
    'where',
    `too many conditions. Most take two parameters, and one query can have ${MAX_PARAMETERS}, ` +
      'with those of its type, sort and page. For several values of one field, use $in'
  )
}

/** A field of `_data`, and whether it holds a boolean. SQLite reads JSON booleans as 1 and 0. */
interface FieldSql {
  value: string
  isBoolean: string
}

function fieldSql(field: unknown, name: string, bind: Bind): FieldSql {
  if (typeof field === 'string' && Object.hasOwn(COLUMNS, field)) {
    return { value: COLUMNS[field]!, isBoolean: '0' }
  }
  const labels = fieldPath(field, name).map((part) => `."${part}"`)
  const path = bind(`$${labels.join('')}`)
  return {
    value: `json_extract(data, ${path})`,
    isBoolean: `(json_type(data, ${path}) IN ('true', 'false'))`,
  }
}

function isScalar(value: unknown): value is Scalar {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    Number.isFinite(value)
  )
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A date as JSON has it. An adapter reads a `where` before it becomes JSON. */
function dateAsText(value: unknown): unknown {
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : value
}

function readOperator(name: string, field: string, op: string, operand: unknown): Condition {
  if (op === '$in' || op === '$nin') {
    const value = Array.isArray(operand) ? operand.map(dateAsText) : undefined
    if (value?.every(isScalar)) return { field, op, value }
    throw invalid(name, `${op} of ${field} must be an array of text, numbers, booleans or null`)
  }
  const value = dateAsText(operand)
  if (op === '$eq' || op === '$ne') {
    if (isScalar(value)) return { field, op, value }
    throw invalid(name, `${op} of ${field} must be text, a finite number, a boolean or null`)
  }
  if (Object.hasOwn(COMPARISONS, op)) {
    if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) {
      return { field, op: op as Comparison, value }
    }
    throw invalid(name, `${op} of ${field} must be text or a finite number`)
  }
  throw invalid(
    name,
    `${op} of ${field} is not an operator. Use $eq, $ne, $gt, $gte, $lt, $lte, $in or $nin`
  )
}

/**
 * Read a `where`: fields with the value they must have, or with an object of operators.
 *
 * @throws ValidationError if any part of it cannot be applied
 */
export function readWhere(where: unknown, name = 'where'): Condition[] {
  if (where === undefined || where === null) return []
  if (!isObject(where)) throw invalid(name, 'must be an object')

  return Object.entries(where).flatMap(([field, value]): Condition[] => {
    const wanted = dateAsText(value)
    if (isScalar(wanted)) return [{ field, op: '$eq', value: wanted }]
    if (!isObject(wanted) || Object.keys(wanted).length === 0) {
      throw invalid(
        name,
        `${field} must be text, a finite number, a boolean, null or an object of operators`
      )
    }
    return Object.entries(wanted).map(([op, value]) => readOperator(name, field, op, value))
  })
}

/** One parameter for a whole list, because a query of a Durable Object can have only 100 */
export function amongSql(expression: string, list: readonly string[]): SqlPart {
  return {
    sql: `${expression} IN (SELECT value FROM json_each(?))`,
    params: [JSON.stringify(list)],
  }
}

/** Whether a field equals one of the values. A field that is missing or null equals only null. */
function equalsSql({ value, isBoolean }: FieldSql, wanted: readonly Scalar[], bind: Bind): string {
  const present = wanted.filter((one) => one !== null)
  const isNull = `${value} IS NULL`
  if (wanted.length > 0 && present.length === 0) return isNull
  const list = `SELECT value, type IN ('true', 'false') FROM json_each(${bind(
    JSON.stringify(present)
  )})`
  const among = `(${value}, ${isBoolean}) IN (${list})`
  return wanted.includes(null) ? `(${isNull} OR ${among})` : among
}

/** Whether a field has a value that is none of these. A field that is missing or null has none. */
function differsSql(field: FieldSql, unwanted: readonly Scalar[], bind: Bind): string {
  const present = unwanted.filter((one) => one !== null)
  const hasValue = `${field.value} IS NOT NULL`
  return present.length > 0 ? `(${hasValue} AND NOT ${equalsSql(field, present, bind)})` : hasValue
}

/** The conditions of a `where`, for a query on `_data` */
export function whereSql(where: unknown, bind: Bind): string[] {
  return readWhere(where).map((condition) => {
    const field = fieldSql(condition.field, 'where', bind)
    if (condition.op === '$eq') return equalsSql(field, [condition.value], bind)
    if (condition.op === '$in') return equalsSql(field, condition.value, bind)
    if (condition.op === '$ne') return differsSql(field, [condition.value], bind)
    if (condition.op === '$nin') return differsSql(field, condition.value, bind)
    const compared = `${field.value} ${COMPARISONS[condition.op]} ${bind(condition.value)}`
    return `(${compared} AND NOT ${field.isBoolean})`
  })
}

/** A row of `_data`, with its data read */
interface ReadRow {
  id: string
  type: string
  data: Record<string, unknown>
  created_at: string
  updated_at: string
}

/**
 * Whether a query failed because SQLite cannot read the JSON of a record. It reads up to 1,000
 * levels, and one deeper record fails every query that looks into the data of its type.
 */
export function isTooDeep(error: unknown): boolean {
  return String(error).includes('malformed JSON')
}

/** Reads a field of a row, as fieldSql() does */
export function fieldReader(field: unknown, name: string): (row: ReadRow) => unknown {
  if (typeof field === 'string' && Object.hasOwn(COLUMNS, field)) {
    return (row) => row[COLUMNS[field] as keyof ReadRow]
  }
  const path = fieldPath(field, name)
  return ({ data }) => {
    let value: unknown = data
    for (const part of path) {
      value = isObject(value) && Object.hasOwn(value, part) ? value[part] : undefined
    }
    return value
  }
}

/** The conditions of a `where` as a test for a row. It gives what whereSql() gives. */
export function whereTest(where: unknown): (row: ReadRow) => boolean {
  const tests = readWhere(where).map((condition): ((row: ReadRow) => boolean) => {
    const read = fieldReader(condition.field, 'where')
    // SQLite reads true as 1, so equal values are also both booleans or both not
    const isEqual = (actual: unknown, wanted: Scalar) =>
      sortKey(actual) === sortKey(wanted) &&
      (typeof actual === 'boolean') === (typeof wanted === 'boolean')
    if (condition.op === '$eq') return (row) => isEqual(read(row) ?? null, condition.value)
    if (condition.op === '$in') {
      return (row) => condition.value.some((one) => isEqual(read(row) ?? null, one))
    }
    if (condition.op === '$ne' || condition.op === '$nin') {
      const unwanted = condition.op === '$ne' ? [condition.value] : condition.value
      return (row) => {
        const actual = read(row) ?? null
        return actual !== null && !unwanted.some((one) => isEqual(actual, one))
      }
    }
    const { op } = condition
    const { value: given } = condition
    // The columns hold text. For `<` and `>`, SQLite reads a number as text too, and 5 as '5.0'
    const value =
      typeof given === 'number' && Object.hasOwn(COLUMNS, condition.field)
        ? `${given}${Number.isInteger(given) ? '.0' : ''}`
        : given
    return (row) => {
      const actual = read(row) ?? null
      if (actual === null || typeof actual === 'boolean') return false
      const order = compareKeys(sortKey(actual), value)
      if (op === '$gt') return order > 0
      if (op === '$gte') return order >= 0
      return op === '$lt' ? order < 0 : order <= 0
    }
  })
  return (row) => tests.every((test) => test(row))
}

/** Read a direction to sort in */
export function readOrder(order: unknown): 'asc' | 'desc' | undefined {
  if (order === undefined || order === null) return undefined
  const direction = typeof order === 'string' ? order.toLowerCase() : order
  if (direction === 'asc' || direction === 'desc') return direction
  throw invalid('order', 'must be asc or desc')
}

/** Read which way to follow relationships. Absent, it depends on the id that the caller gave. */
export function readDirection(direction: string | null): 'in' | 'out' | 'both' | null {
  if (direction === null || direction === 'in' || direction === 'out' || direction === 'both') {
    return direction
  }
  throw invalid('direction', 'must be in, out or both')
}

/**
 * Sorts by `orderBy`, and records that are equal in it by age. As in the memory provider, records
 * without the field come last, or first when descending.
 */
export function orderSql(
  orderBy: unknown,
  order: unknown,
  bind: Bind,
  tieBreaker = 'rowid'
): string {
  const direction = readOrder(order) ?? 'asc'
  if (orderBy === undefined || orderBy === null) return `ORDER BY ${tieBreaker}`
  const { value } = fieldSql(orderBy, 'orderBy', bind)
  return `ORDER BY ${value} IS NULL ${direction}, ${value} ${direction}, ${tieBreaker}`
}

/** Read a count from a JSON body or the text of a URL. An absent one is undefined, a blank one not. */
export function readCount(value: unknown, name: string): number | undefined {
  if (value === undefined || value === null) return undefined
  const count = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  if (!Number.isSafeInteger(count) || (count as number) < 0) {
    throw invalid(name, 'must be a whole number, zero or more')
  }
  return count as number
}

export function pageSql(limit: unknown, offset: unknown): SqlPart {
  // SQLite has no OFFSET without LIMIT, and reads -1 as no limit
  return {
    sql: 'LIMIT ? OFFSET ?',
    params: [readCount(limit, 'limit') ?? -1, readCount(offset, 'offset') ?? 0],
  }
}

/** Read a point in time, as the object stores it */
export function readTime(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null) return undefined
  const time = typeof value === 'string' ? new Date(value) : undefined
  if (!time || Number.isNaN(time.getTime())) throw invalid(name, 'must be an ISO 8601 date')
  return time.toISOString()
}

/** Read a score that results must reach */
export function readMinScore(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalid('minScore', 'must be a finite number')
  }
  return value
}

/** Read a weight, or another number that scores are computed with */
export function readWeight(value: unknown, name: string): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw invalid(name, 'must be a number, zero or more')
  }
  return value
}

/** Read the names of the fields to search in */
export function readFields(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || !value.every((field) => typeof field === 'string')) {
    throw invalid('fields', 'must be an array of field names')
  }
  return value
}

/** A condition on the name of an event: `Post.*`, `*.created` or an exact name */
export function eventSql(pattern: string): SqlPart {
  // LIKE would give _ and % a meaning, and ignore case
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(1)
    return { sql: 'substr(event, -length(?)) = ?', params: [suffix, suffix] }
  }
  if (pattern.endsWith('.*')) {
    const prefix = pattern.slice(0, -1)
    return { sql: 'substr(event, 1, length(?)) = ?', params: [prefix, prefix] }
  }
  return { sql: 'event = ?', params: [pattern] }
}

/** A test for the metadata of a relationship. A field that is missing passes `$ne` and `$nin`. */
export function metadataFilter(filter: unknown): (metadata: Record<string, unknown>) => boolean {
  const conditions = readWhere(filter, 'filter').map((condition) => ({
    ...condition,
    path: fieldPath(condition.field, 'filter'),
  }))
  return (metadata) =>
    conditions.every(({ path, op, value }) => {
      let actual: unknown = metadata
      for (const part of path) {
        actual = isObject(actual) && Object.hasOwn(actual, part) ? actual[part] : undefined
      }
      if (op === '$eq') return actual === value
      if (op === '$ne') return actual !== value
      if (op === '$in') return value.includes(actual as Scalar)
      if (op === '$nin') return !value.includes(actual as Scalar)
      if (typeof actual !== typeof value) return false
      const [left, right] = [actual as number, value as number]
      if (op === '$gt') return left > right
      if (op === '$gte') return left >= right
      return op === '$lt' ? left < right : left <= right
    })
}
