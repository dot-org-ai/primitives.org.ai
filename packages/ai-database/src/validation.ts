/**
 * Input Validation Module
 *
 * Security-focused validation for all provider inputs to prevent:
 * - SQL injection attacks
 * - NoSQL injection attacks
 * - Path traversal attacks
 * - Prototype pollution
 * - Resource exhaustion (excessive length/depth)
 *
 * @packageDocumentation
 */

import { ValidationError } from './errors.js'

// =============================================================================
// Validation Constants
// =============================================================================

/** Maximum allowed length for type names */
export const MAX_TYPE_LENGTH = 256

/** Maximum allowed length for entity IDs */
export const MAX_ID_LENGTH = 512

/** Maximum allowed length for search queries */
export const MAX_QUERY_LENGTH = 10000

/** Maximum allowed nesting depth for objects */
export const MAX_OBJECT_DEPTH = 100

/** Maximum allowed length for relation names */
export const MAX_RELATION_LENGTH = 256

/** Maximum allowed length for field names */
export const MAX_FIELD_LENGTH = 256

// =============================================================================
// Allowlist-Based Validation (Security Hardened)
// =============================================================================

/**
 * Allowed characters for identifiers using allowlist approach.
 * This is more secure than regex which can have bypass vulnerabilities.
 */

/** Allowed uppercase letters (A-Z) */
const ALLOWED_UPPERCASE = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZ')

/** Allowed lowercase letters (a-z) */
const ALLOWED_LOWERCASE = new Set('abcdefghijklmnopqrstuvwxyz')

/** Allowed digits (0-9) */
const ALLOWED_DIGITS = new Set('0123456789')

/** Allowed letters (a-z, A-Z) */
const ALLOWED_LETTERS = new Set([...ALLOWED_UPPERCASE, ...ALLOWED_LOWERCASE])

/** Allowed identifier characters (letters, digits, underscore) */
const ALLOWED_IDENTIFIER_CHARS = new Set([...ALLOWED_LETTERS, ...ALLOWED_DIGITS, '_'])

/** Allowed ID characters (letters, digits, underscore, hyphen, dot, forward slash for path-like IDs) */
const ALLOWED_ID_CHARS = new Set([...ALLOWED_LETTERS, ...ALLOWED_DIGITS, '_', '-', '.', '/'])

/** Allowed action type characters (letters, digits, underscore, hyphen) */
const ALLOWED_ACTION_CHARS = new Set([...ALLOWED_LETTERS, ...ALLOWED_DIGITS, '_', '-'])

/**
 * Check if a character is in the allowlist
 * Uses code point to ensure we only accept ASCII characters
 */
function isAllowedChar(char: string, allowedSet: Set<string>): boolean {
  // Must be exactly one character
  if (char.length !== 1) return false
  // Must be ASCII (code point < 128)
  const codePoint = char.charCodeAt(0)
  if (codePoint >= 128) return false
  // Must be in the allowed set
  return allowedSet.has(char)
}

/**
 * Check if a string contains only allowed characters
 * This is the core allowlist validation function
 */
function containsOnlyAllowedChars(str: string, allowedSet: Set<string>): boolean {
  for (const char of str) {
    if (!isAllowedChar(char, allowedSet)) {
      return false
    }
  }
  return true
}

/**
 * Check if a character is a letter (ASCII only)
 */
function isLetter(char: string): boolean {
  return isAllowedChar(char, ALLOWED_LETTERS)
}

/**
 * Validate type name format using allowlist approach
 */
function isValidTypeNameFormat(name: string): boolean {
  if (name.length === 0) return false
  // First character must be a letter
  if (!isLetter(name[0]!)) return false
  // All characters must be in the allowed set
  return containsOnlyAllowedChars(name, ALLOWED_IDENTIFIER_CHARS)
}

/**
 * Validate entity ID format using allowlist approach
 * IDs can contain letters, digits, underscores, and hyphens (for UUIDs and slugs)
 */
function isValidEntityIdFormat(id: string): boolean {
  if (id.length === 0) return false
  // All characters must be in the allowed set
  return containsOnlyAllowedChars(id, ALLOWED_ID_CHARS)
}

/**
 * Validate relation name format using allowlist approach
 */
function isValidRelationNameFormat(name: string): boolean {
  if (name.length === 0) return false
  // First character must be a letter
  if (!isLetter(name[0]!)) return false
  // All characters must be in the allowed set
  return containsOnlyAllowedChars(name, ALLOWED_IDENTIFIER_CHARS)
}

/**
 * Validate field name format using allowlist approach
 * Field names can optionally start with $
 */
function isValidFieldNameFormat(name: string): boolean {
  if (name.length === 0) return false
  let startIndex = 0
  // Handle optional $ prefix
  if (name[0] === '$') {
    if (name.length === 1) return false
    startIndex = 1
  }
  // Character after $ (or first char) must be a letter
  if (!isLetter(name[startIndex]!)) return false
  // All remaining characters must be in the allowed set
  for (let i = startIndex; i < name.length; i++) {
    if (!isAllowedChar(name[i]!, ALLOWED_IDENTIFIER_CHARS)) {
      return false
    }
  }
  return true
}

/**
 * Validate action type format using allowlist approach
 * Action types can contain letters, digits, underscores, and hyphens
 */
function isValidActionTypeFormat(name: string): boolean {
  if (name.length === 0) return false
  // First character must be a letter
  if (!isLetter(name[0]!)) return false
  // All characters must be in the allowed set (including hyphens)
  return containsOnlyAllowedChars(name, ALLOWED_ACTION_CHARS)
}

// =============================================================================
// Validation Patterns (kept for event pattern validation only)
// =============================================================================

/**
 * Pattern for valid event patterns: Type.action, type:action, or wildcards
 * Supports both dot notation (Post.created) and colon notation (entity:created)
 * This is kept as regex because it needs to validate pattern syntax,
 * but the underlying type names are validated with allowlist
 */
const EVENT_PATTERN_REGEX =
  /^(\*|\*\.[A-Za-z_]\w*|[A-Za-z_]\w*\.\*|[A-Za-z_]\w*\.[A-Za-z_:][\w:]*|[A-Za-z_]\w*:[A-Za-z_]\w*)$/

// =============================================================================
// SQL Injection Patterns
// =============================================================================

/**
 * Common SQL injection patterns to detect
 */
const SQL_INJECTION_PATTERNS = [
  /;\s*(DROP|DELETE|UPDATE|INSERT|ALTER|CREATE|TRUNCATE)/i,
  /'\s*OR\s*(?:(?:'\d*'?|\d+'?)\s*)?=/i,
  /"\s*OR\s*(?:(?:"\d*"?|\d+"?)\s*)?=/i,
  /UNION\s+(ALL\s+)?SELECT/i,
  /--/,
  /EXEC\s+/i,
  /EXECUTE\s+/i,
  /xp_cmdshell/i,
  /WAITFOR\s+DELAY/i,
  /SLEEP\s*\(/i,
  /%27/i, // URL-encoded single quote
  /%22/i, // URL-encoded double quote
]

/**
 * Path traversal patterns to detect
 */
const PATH_TRAVERSAL_PATTERNS = [
  /\.\.\//,
  /\.\.\\/,
  /%2e%2e%2f/i,
  /%2e%2e\//i,
  /\.\.%2f/i,
  /%2e%2e%5c/i,
]

/**
 * Protocol injection patterns to detect in URLs
 */
const PROTOCOL_INJECTION_PATTERNS = [
  /^file:/i,
  /^javascript:/i,
  /^data:/i,
  /^ftp:/i,
  /^gopher:/i,
  /^ldap:/i,
]

/**
 * Dangerous control characters that should be rejected
 */
// eslint-disable-next-line no-control-regex -- matching control characters is this pattern's purpose
const CONTROL_CHARACTERS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/

/**
 * Prototype pollution property names to reject
 */
const DANGEROUS_PROPERTIES = new Set(['__proto__', 'constructor', 'prototype'])

// =============================================================================
// Re-export ValidationError from errors.ts for backwards compatibility
// =============================================================================

export { ValidationError }

// =============================================================================
// Validation Functions
// =============================================================================

/** Whether a line has a comment between a slash with a star and a star with a slash */
function hasComment(value: string): boolean {
  return value.split(/[\n\r\u2028\u2029]/).some((line) => {
    const start = line.indexOf('/*')
    return start >= 0 && line.includes('*/', start + 2)
  })
}

/**
 * Check if a string contains SQL injection patterns
 */
function containsSqlInjection(value: string): boolean {
  return hasComment(value) || SQL_INJECTION_PATTERNS.some((pattern) => pattern.test(value))
}

/**
 * Check if a string contains path traversal patterns
 */
function containsPathTraversal(value: string): boolean {
  return PATH_TRAVERSAL_PATTERNS.some((pattern) => pattern.test(value))
}

/**
 * Check if a string contains protocol injection patterns
 */
function containsProtocolInjection(value: string): boolean {
  return PROTOCOL_INJECTION_PATTERNS.some((pattern) => pattern.test(value))
}

/**
 * Check if a string contains dangerous control characters
 */
function containsControlCharacters(value: string): boolean {
  return CONTROL_CHARACTERS.test(value)
}

/**
 * Validate a type name
 *
 * Requirements:
 * - Must be a string
 * - Must not be empty
 * - Must match alphanumeric pattern (with underscores)
 * - Must not exceed max length
 * - Must not contain SQL injection patterns
 * - Must not contain control characters
 *
 * @throws ValidationError if validation fails
 */
export function validateTypeName(type: unknown): asserts type is string {
  // Check string type
  if (typeof type !== 'string') {
    throw new ValidationError(
      `Invalid type: must be a string, got ${type === null ? 'null' : typeof type}`,
      'Input',
      'type',
      type
    )
  }

  // Check empty
  if (type.length === 0) {
    throw new ValidationError('Invalid type: must not be empty', 'Input', 'type', type)
  }

  // Check length
  if (type.length > MAX_TYPE_LENGTH) {
    throw new ValidationError(
      `Invalid type: exceeds maximum length of ${MAX_TYPE_LENGTH}`,
      'Input',
      'type',
      type
    )
  }

  // Check control characters
  if (containsControlCharacters(type)) {
    throw new ValidationError(
      'Invalid type: contains special characters that are not allowed',
      'Input',
      'type',
      type
    )
  }

  // Check SQL injection
  if (containsSqlInjection(type)) {
    throw new ValidationError(
      'Invalid type: contains injection patterns that are not allowed',
      'Input',
      'type',
      type
    )
  }

  // Check pattern (alphanumeric + underscore) using allowlist
  if (!isValidTypeNameFormat(type)) {
    throw new ValidationError(
      'Invalid type: must be alphanumeric with underscores, starting with a letter',
      'Input',
      'type',
      type
    )
  }
}

/**
 * Validate an entity ID
 *
 * Requirements:
 * - Must be a string
 * - Must not be empty
 * - Must match safe ID pattern
 * - Must not exceed max length
 * - Must not contain SQL injection patterns
 * - Must not contain path traversal patterns
 * - Must not contain control characters
 *
 * @throws ValidationError if validation fails
 */
export function validateEntityId(id: unknown): asserts id is string {
  // Check string type
  if (typeof id !== 'string') {
    throw new ValidationError(
      `Invalid id: must be a string, got ${id === null ? 'null' : typeof id}`,
      'Input',
      'id',
      id
    )
  }

  // Check empty
  if (id.length === 0) {
    throw new ValidationError('Invalid id: must not be empty', 'Input', 'id', id)
  }

  // Check length
  if (id.length > MAX_ID_LENGTH) {
    throw new ValidationError(
      `Invalid id: exceeds maximum length of ${MAX_ID_LENGTH}`,
      'Input',
      'id',
      id
    )
  }

  // Check control characters
  if (containsControlCharacters(id)) {
    throw new ValidationError(
      'Invalid id: contains special characters that are not allowed',
      'Input',
      'id',
      id
    )
  }

  // Check SQL injection
  if (containsSqlInjection(id)) {
    throw new ValidationError(
      'Invalid id: contains injection patterns that are not allowed',
      'Input',
      'id',
      id
    )
  }

  // Check path traversal
  if (containsPathTraversal(id)) {
    throw new ValidationError(
      'Invalid id: contains path traversal patterns that are not allowed',
      'Input',
      'id',
      id
    )
  }

  // Check pattern (alphanumeric + underscore + hyphen) using allowlist
  if (!isValidEntityIdFormat(id)) {
    throw new ValidationError(
      'Invalid id: must contain only alphanumeric characters, underscores, and hyphens',
      'Input',
      'id',
      id
    )
  }
}

/**
 * Validate a search query
 *
 * Requirements:
 * - Must be a string
 * - Must not exceed max length
 *
 * Note: Search queries are more permissive since they're typically used
 * for full-text search and the provider should handle them safely.
 *
 * @throws ValidationError if validation fails
 */
export function validateSearchQuery(query: unknown): asserts query is string {
  if (typeof query !== 'string') {
    throw new ValidationError(
      `Invalid query: must be a string, got ${query === null ? 'null' : typeof query}`,
      'Input',
      'query',
      query
    )
  }

  if (query.length > MAX_QUERY_LENGTH) {
    throw new ValidationError(
      `Invalid query: exceeds maximum length of ${MAX_QUERY_LENGTH}`,
      'Input',
      'query',
      query
    )
  }
}

/** The values that an object, array, Map or Set holds. Binary data and functions hold none. */
function nestedValues(value: object): Iterable<unknown> {
  if (ArrayBuffer.isView(value)) return []
  if (Array.isArray(value) || value instanceof Set) return value
  if (value instanceof Map) return [...value.keys(), ...value.values()]
  return Object.values(value)
}

/**
 * Whether objects nest more than MAX_OBJECT_DEPTH levels deep, as cyclic ones do.
 *
 * It stops at the first path that is too long and measures each object once, so neither a cycle nor
 * an object that is referred to many times makes it slow.
 */
function isTooDeep(data: object): boolean {
  const heights = new Map<object, number>()
  const heightOf = (value: unknown, depth: number): number => {
    if (value === null || typeof value !== 'object') return 0
    const known = heights.get(value)
    if (known !== undefined) return depth + known > MAX_OBJECT_DEPTH ? Infinity : known
    if (depth > MAX_OBJECT_DEPTH) return Infinity
    let height = 0
    for (const nested of nestedValues(value)) {
      height = Math.max(height, 1 + heightOf(nested, depth + 1))
      if (height === Infinity) return Infinity
    }
    heights.set(value, height)
    return height
  }
  return heightOf(data, 0) === Infinity
}

/** Objects that hold values read from the store */
const stored = new WeakSet<object>()

/**
 * Let `data`, which must be a new object of values read from the store, be written back whatever it
 * holds. Undoing a write, or reporting one, must not fail because of a value stored before
 * rejectPrototypeKeys() existed.
 */
export function acceptStored<T extends object>(data: T): T {
  stored.add(data)
  return data
}

/**
 * Reject the key `__proto__`, and `constructor` or `prototype` when it holds an object, at any level
 * of a value to be stored.
 *
 * Code that later copies or merges the stored value could change the prototype of its objects. A
 * field such as `constructor: 'Ferrari'` cannot do that. The same words are fine as values, and so
 * are members that an object inherits. A key set to `undefined` stores nothing, so update() can use
 * it to remove one that was stored earlier.
 *
 * An object with a toJSON() method must pass as it is and as that method returns it, because the
 * databases store the second.
 *
 * Every method that stores data from a caller must call this, or validateEntityData(). It accepts
 * cyclic values and any depth.
 *
 * @throws ValidationError if validation fails
 */
export function rejectPrototypeKeys(value: unknown, name = 'data'): void {
  const seen = new Set<object>()
  const pending: unknown[] = [value]
  // JSON.stringify() does not call toJSON() on what toJSON() returned
  const converted = new Set<unknown>()
  while (pending.length > 0) {
    const next = pending.pop()
    if (next === null || typeof next !== 'object' || seen.has(next) || stored.has(next)) continue
    seen.add(next)
    for (const key of DANGEROUS_PROPERTIES) {
      const property = Object.getOwnPropertyDescriptor(next, key)
      if (!property?.enumerable || (!property.get && property.value === undefined)) continue
      const isProto = key === '__proto__'
      // Object() returns the same value only for objects and functions
      if (!isProto && !property.get && Object(property.value) !== property.value) continue
      const reason = isProto ? 'is not allowed' : 'cannot hold an object'
      throw new ValidationError(
        `Invalid ${name}: the key "${key}" ${reason} at any level. Rename it`,
        'Input',
        name
      )
    }
    for (const nested of nestedValues(next)) pending.push(nested)
    if (!converted.has(next) && 'toJSON' in next && typeof next.toJSON === 'function') {
      const json: unknown = next.toJSON('')
      converted.add(json)
      pending.push(json)
    }
  }
}

/**
 * Validate entity data
 *
 * Requirements:
 * - Must be an object
 * - Must not exceed max nesting depth
 * - Must pass {@link rejectPrototypeKeys}
 *
 * @throws ValidationError if validation fails
 */
export function validateEntityData(data: unknown): asserts data is Record<string, unknown> {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new ValidationError('Invalid data: must be an object', 'Input', 'data', data)
  }
  if (isTooDeep(data)) {
    throw new ValidationError(
      `Invalid data: nested too deep, maximum depth is ${MAX_OBJECT_DEPTH}`,
      'Input',
      'data'
    )
  }
  rejectPrototypeKeys(data)
}

/** Validate all entities and actions of a batch, before any is written */
export function validateBatch(batch: {
  things?: ReadonlyArray<{ data: unknown }> | undefined
  actions?: ReadonlyArray<{ roles?: unknown; data?: unknown }> | undefined
}): void {
  for (const { data } of batch.things ?? []) validateEntityData(data)
  for (const { roles, data } of batch.actions ?? []) rejectPrototypeKeys([roles, data], 'action')
}

/**
 * Validate a relation name
 *
 * Requirements:
 * - Must be a string
 * - Must not be empty
 * - Must match alphanumeric pattern
 * - Must not exceed max length
 * - Must not contain SQL injection patterns
 *
 * @throws ValidationError if validation fails
 */
export function validateRelationName(relation: unknown): asserts relation is string {
  if (typeof relation !== 'string') {
    throw new ValidationError(
      `Invalid relation: must be a string, got ${relation === null ? 'null' : typeof relation}`,
      'Input',
      'relation',
      relation
    )
  }

  if (relation.length === 0) {
    throw new ValidationError('Invalid relation: must not be empty', 'Input', 'relation', relation)
  }

  if (relation.length > MAX_RELATION_LENGTH) {
    throw new ValidationError(
      `Invalid relation: exceeds maximum length of ${MAX_RELATION_LENGTH}`,
      'Input',
      'relation',
      relation
    )
  }

  if (containsSqlInjection(relation)) {
    throw new ValidationError(
      'Invalid relation: contains injection patterns that are not allowed',
      'Input',
      'relation',
      relation
    )
  }

  // Check pattern using allowlist
  if (!isValidRelationNameFormat(relation)) {
    throw new ValidationError(
      'Invalid relation: must be alphanumeric with underscores, starting with a letter',
      'Input',
      'relation',
      relation
    )
  }
}

/**
 * Validate an event pattern
 *
 * Requirements:
 * - Must be a string
 * - Must match valid event pattern format
 * - Must not contain SQL injection patterns
 *
 * @throws ValidationError if validation fails
 */
export function validateEventPattern(pattern: unknown): asserts pattern is string {
  if (typeof pattern !== 'string') {
    throw new ValidationError(
      `Invalid pattern: must be a string, got ${pattern === null ? 'null' : typeof pattern}`,
      'Input',
      'pattern',
      pattern
    )
  }

  if (containsSqlInjection(pattern)) {
    throw new ValidationError(
      'Invalid pattern: contains injection patterns that are not allowed',
      'Input',
      'pattern',
      pattern
    )
  }

  if (!EVENT_PATTERN_REGEX.test(pattern)) {
    throw new ValidationError(
      'Invalid pattern: must be a valid event pattern (Type.action, *.action, Type.*, or *)',
      'Input',
      'pattern',
      pattern
    )
  }
}

/**
 * Validate an action type
 *
 * Requirements:
 * - Must be a string
 * - Must match alphanumeric pattern
 * - Must not contain SQL injection patterns
 *
 * @throws ValidationError if validation fails
 */
export function validateActionType(actionType: unknown): asserts actionType is string {
  if (typeof actionType !== 'string') {
    throw new ValidationError(
      `Invalid type: must be a string, got ${actionType === null ? 'null' : typeof actionType}`,
      'Input',
      'type',
      actionType
    )
  }

  if (containsSqlInjection(actionType)) {
    throw new ValidationError(
      'Invalid type: contains injection patterns that are not allowed',
      'Input',
      'type',
      actionType
    )
  }

  // Check pattern using allowlist
  if (!isValidActionTypeFormat(actionType)) {
    throw new ValidationError(
      'Invalid type: must be alphanumeric with underscores, starting with a letter',
      'Input',
      'type',
      actionType
    )
  }
}

/**
 * Validate an artifact URL
 *
 * Requirements:
 * - Must be a string
 * - Must not contain path traversal patterns
 * - Must not contain protocol injection
 *
 * @throws ValidationError if validation fails
 */
export function validateArtifactUrl(url: unknown): asserts url is string {
  if (typeof url !== 'string') {
    throw new ValidationError(
      `Invalid url: must be a string, got ${url === null ? 'null' : typeof url}`,
      'Input',
      'url',
      url
    )
  }

  if (containsPathTraversal(url)) {
    throw new ValidationError('Invalid url: path traversal not allowed', 'Input', 'url', url)
  }

  if (containsProtocolInjection(url)) {
    throw new ValidationError('Invalid url: protocol not allowed', 'Input', 'url', url)
  }
}

/**
 * Validate a field name for search
 *
 * Requirements:
 * - Must be a string
 * - Must match valid field pattern or be $all
 * - Must not contain SQL injection patterns
 * - Must not be a dangerous property name
 *
 * @throws ValidationError if validation fails
 */
export function validateFieldName(field: unknown): asserts field is string {
  if (typeof field !== 'string') {
    throw new ValidationError(
      `Invalid field: must be a string, got ${field === null ? 'null' : typeof field}`,
      'Input',
      'field',
      field
    )
  }

  // $all is a special valid field name
  if (field === '$all') {
    return
  }

  if (containsSqlInjection(field)) {
    throw new ValidationError(
      'Invalid field: contains injection patterns that are not allowed',
      'Input',
      'field',
      field
    )
  }

  if (field.length > MAX_FIELD_LENGTH) {
    throw new ValidationError(
      `Invalid field: exceeds maximum length of ${MAX_FIELD_LENGTH}`,
      'Input',
      'field',
      field
    )
  }

  // Check pattern using allowlist
  if (!isValidFieldNameFormat(field)) {
    throw new ValidationError(
      'Invalid field: must be alphanumeric with underscores',
      'Input',
      'field',
      field
    )
  }
}

/**
 * Check if a field name is a dangerous property
 */
export function isDangerousField(field: string): boolean {
  return DANGEROUS_PROPERTIES.has(field)
}

/**
 * Validate `limit` and `offset`. A `limit` of 0 asks for nothing, and Infinity for everything.
 *
 * @throws ValidationError if one is not a whole number, zero or more
 */
export function validatePaging({ limit, offset }: { limit?: unknown; offset?: unknown }): void {
  for (const [name, value] of Object.entries({ limit, offset })) {
    if (value === undefined || (name === 'limit' && value === Infinity)) continue
    if (typeof value !== 'number') {
      throw new ValidationError(
        `Invalid ${name}: must be a number, got ${typeof value}`,
        'Input',
        name,
        value
      )
    }
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new ValidationError(
        `Invalid ${name}: must be positive or zero, and a whole number`,
        'Input',
        name,
        value
      )
    }
  }
}

/** Validate a direction to sort in. Any other word would sort ascending without saying so. */
export function validateOrder(order: unknown): void {
  if (order === undefined || order === 'asc' || order === 'desc') return
  throw new ValidationError('Invalid order: must be asc or desc', 'Input', 'order', order)
}

/** Validate the `limit` of a vector search, which always has one */
export function vectorSearchLimit(limit: unknown = 10): number {
  validatePaging({ limit })
  if (limit !== Infinity) return limit as number
  throw new ValidationError('Invalid limit: must be finite', 'Input', 'limit', limit)
}

/**
 * Validate list options
 *
 * Requirements:
 * - limit must be a whole number, zero or more, if provided
 * - offset must be a whole number, zero or more, if provided
 * - orderBy must be a valid field name if provided
 * - order must be `asc` or `desc` if provided
 *
 * @throws ValidationError if validation fails
 */
export function validateListOptions(options: unknown): void {
  if (options === null || options === undefined) {
    return
  }

  if (typeof options !== 'object') {
    throw new ValidationError('Invalid options: must be an object', 'Input', 'options', options)
  }

  const opts = options as Record<string, unknown>

  validatePaging(opts)
  validateOrder(opts['order'])

  // Validate orderBy
  if (opts['orderBy'] !== undefined) {
    if (typeof opts['orderBy'] !== 'string') {
      throw new ValidationError(
        `Invalid orderBy: must be a string, got ${typeof opts['orderBy']}`,
        'Input',
        'orderBy',
        opts['orderBy']
      )
    }

    if (containsSqlInjection(opts['orderBy'])) {
      throw new ValidationError(
        'Invalid orderBy: contains injection patterns that are not allowed',
        'Input',
        'orderBy',
        opts['orderBy']
      )
    }

    // Check pattern using allowlist
    if (!isValidFieldNameFormat(opts['orderBy'])) {
      throw new ValidationError(
        'Invalid orderBy field: must be alphanumeric with underscores',
        'Input',
        'orderBy',
        opts['orderBy']
      )
    }
  }
}

/**
 * Validate search options including fields array
 *
 * @throws ValidationError if validation fails
 */
export function validateSearchOptions(options: unknown): void {
  if (options === null || options === undefined) {
    return
  }

  // First validate the base list options
  validateListOptions(options)

  const opts = options as Record<string, unknown>

  // Validate fields array
  if (opts['fields'] !== undefined) {
    if (!Array.isArray(opts['fields'])) {
      throw new ValidationError(
        'Invalid fields: must be an array',
        'Input',
        'fields',
        opts['fields']
      )
    }

    for (const field of opts['fields']) {
      // Skip dangerous field names silently - they will be filtered out by the search method
      // This allows the search to return empty results rather than throwing
      if (typeof field === 'string' && DANGEROUS_PROPERTIES.has(field)) {
        continue
      }
      validateFieldName(field)
    }
  }
}

/** One plain identifier, or one in double quotes. Postgres and ClickHouse read both alike. */
const SQL_IDENTIFIER = /^(?:[\p{L}_][\p{L}\p{N}_$]*|"[^"\\\0]+")$/u

/** ClickHouse also quotes with backticks */
const BACKTICK_IDENTIFIER = /^`[^`\\\0]+`$/

/**
 * Validate the name of a schema or database that becomes part of the SQL, because no parameter can
 * stand for it.
 *
 * @throws ValidationError if it is not exactly one identifier
 */
export function validateSqlIdentifier(
  name: unknown,
  label: string,
  { backticks = false }: { backticks?: boolean } = {}
): asserts name is string {
  const valid =
    typeof name === 'string' &&
    (SQL_IDENTIFIER.test(name) || (backticks && BACKTICK_IDENTIFIER.test(name)))
  if (!valid) {
    throw new ValidationError(
      `Invalid ${label}: must be one SQL identifier. Put it in double quotes if it has characters other than letters, digits, _ and $`,
      'Input',
      label,
      name
    )
  }
}

/** Validate a name that the caller of this function puts in double quotes */
export function validateQuotableIdentifier(name: unknown, label: string): asserts name is string {
  if (typeof name !== 'string' || !/^[^"\0]+$/.test(name)) {
    throw new ValidationError(
      `Invalid ${label}: must be text without double quotes`,
      'Input',
      label,
      name
    )
  }
}

/** Validate the size of a vector column, which is part of its type in SQL */
export function validateVectorDimensions(size: unknown): asserts size is number {
  if (!Number.isSafeInteger(size) || (size as number) < 1) {
    throw new ValidationError(
      'Invalid vector dimensions: must be a positive whole number',
      'Input',
      'dimensions',
      size
    )
  }
}

/**
 * Sanitize a search query by escaping special regex characters
 *
 * This prevents regex injection in search operations.
 */
export function sanitizeSearchQuery(query: string): string {
  // Escape regex special characters for safe string matching
  return query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
