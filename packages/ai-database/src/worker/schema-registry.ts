/**
 * Stored schemas and migrations for DatabaseDO.
 *
 * A Durable Object without a schema accepts any record. Once a schema is set, records of the types
 * that it defines are validated on insert and update. Every schema change and explicit migration
 * takes the next version, and applies completely or not at all.
 *
 * @packageDocumentation
 */

import { rejectPrototypeKeys } from '../validation.js'
import type { MockDurableObjectStorage, SqlStorage } from '../worker.js'
import { isTooDeep } from './filters.js'

/** Type name to field name to definition, such as `'number? @min(0)'` or `'string = "new"'` */
export type StoredSchema = Record<string, Record<string, string>>

/** One difference between the stored schema and another */
export interface StoredSchemaChange {
  type: 'type_added' | 'type_removed' | 'field_added' | 'field_removed' | 'field_changed'
  entity: string
  field?: string
}

/** An explicit SQL migration */
export interface SqlMigration {
  version: number
  up: string
  /** Kept with the migration for operators. The object never runs it. */
  down?: string
}

/** A request that the registry refuses, with the HTTP status to answer */
export class SchemaRegistryError extends Error {
  constructor(message: string, readonly status: 400 | 409) {
    super(message)
    this.name = 'SchemaRegistryError'
  }
}

interface FieldRule {
  /** Expected JavaScript type. Undefined when the definition names no scalar type. */
  scalar?: 'string' | 'number' | 'boolean'
  isArray: boolean
  isRequired: boolean
  defaultValue?: unknown
  isUnique: boolean
  min?: number
  max?: number
  pattern?: RegExp
}

const SCALARS: Record<string, 'string' | 'number' | 'boolean'> = {
  string: 'string',
  markdown: 'string',
  url: 'string',
  date: 'string',
  datetime: 'string',
  number: 'number',
  boolean: 'boolean',
}

const RELATION = /->|~>|<-|<~/
const SCALAR_FIELD = /^(\w+)(\[\])?(\?)?(?:\s*=\s*("(?:[^"\\]|\\.)*"|[^\s@]+))?((?:\s*@.*)?)$/
const CONSTRAINT = /\s*@(\w+)(?:\(("(?:[^"\\]|\\.)*"|[^)"]*)\))?/y

function parseField(name: string, definition: string): FieldRule {
  const rule: FieldRule = { isArray: false, isRequired: false, isUnique: false }
  if (RELATION.test(definition)) return rule

  const match = SCALAR_FIELD.exec(definition.trim())
  const scalar = match && SCALARS[match[1]!]
  // Any other definition is a prompt or a type this layer does not check
  if (!match || !scalar) return rule

  const invalid = (reason: string) =>
    new SchemaRegistryError(`Invalid definition of ${name}: ${reason}`, 400)

  rule.scalar = scalar
  rule.isArray = match[2] !== undefined
  rule.isRequired = match[3] === undefined
  if (match[4] !== undefined) {
    try {
      rule.defaultValue = JSON.parse(match[4])
    } catch {
      throw invalid(`default ${match[4]} is not JSON`)
    }
    rejectPrototypeKeys(rule.defaultValue, `default of ${name}`)
  }

  const constraints = match[5]!
  CONSTRAINT.lastIndex = 0
  while (CONSTRAINT.lastIndex < constraints.trimEnd().length) {
    const constraint = CONSTRAINT.exec(constraints)
    if (!constraint) throw invalid(`cannot read ${constraints.trim()}`)
    const [, kind, argument = ''] = constraint
    if (kind === 'unique') {
      rule.isUnique = true
    } else if (kind === 'min' || kind === 'max') {
      const limit = Number(argument)
      if (argument.trim() === '' || Number.isNaN(limit)) throw invalid(`@${kind} needs a number`)
      rule[kind] = limit
    } else if (kind === 'pattern') {
      try {
        rule.pattern = new RegExp(argument.replace(/^"(.*)"$/s, '$1').replaceAll('\\"', '"'))
      } catch {
        throw invalid('@pattern needs a regular expression')
      }
    } else {
      throw invalid(`unknown constraint @${kind}`)
    }
  }

  if (rule.defaultValue !== undefined) {
    const errors = checkValue(name, rule, rule.defaultValue)
    if (errors.length > 0) throw invalid(`the default breaks its own rule, ${errors[0]}`)
  }
  return rule
}

function checkValue(name: string, rule: FieldRule, value: unknown): string[] {
  if (value === undefined || value === null) return rule.isRequired ? [`${name} is required`] : []
  if (!rule.scalar) return []

  if (rule.isArray && !Array.isArray(value)) return [`${name} must be an array`]
  const errors: string[] = []
  for (const item of rule.isArray ? (value as unknown[]) : [value]) {
    if (typeof item !== rule.scalar) {
      errors.push(`${name} must be ${rule.isArray ? 'an array of ' : 'a '}${rule.scalar}`)
    } else if (rule.min !== undefined && (item as number) < rule.min) {
      errors.push(`${name} must be at least ${rule.min}`)
    } else if (rule.max !== undefined && (item as number) > rule.max) {
      errors.push(`${name} must be at most ${rule.max}`)
    } else if (rule.pattern && !rule.pattern.test(String(item))) {
      errors.push(`${name} must match ${rule.pattern.source}`)
    }
  }
  return errors
}

function assertSchema(value: unknown): asserts value is StoredSchema {
  const isRecord = (item: unknown): item is Record<string, unknown> =>
    typeof item === 'object' && item !== null && !Array.isArray(item)
  if (!isRecord(value)) throw new SchemaRegistryError('Schema must be an object of types', 400)
  rejectPrototypeKeys(value, 'schema')
  for (const [entity, fields] of Object.entries(value)) {
    if (!isRecord(fields)) throw new SchemaRegistryError(`${entity} must be an object`, 400)
    for (const [field, definition] of Object.entries(fields)) {
      if (typeof definition !== 'string' || field.includes('"')) {
        throw new SchemaRegistryError(`Invalid definition of ${entity}.${field}`, 400)
      }
    }
  }
}

export class SchemaRegistry {
  private readonly sql: SqlStorage

  constructor(
    private readonly storage: MockDurableObjectStorage,
    /** Called in the transaction for each record that a default has changed */
    private readonly onFilled: (
      type: string,
      id: string,
      before: Record<string, unknown>,
      after: Record<string, unknown>
    ) => void = () => {},
    /** Called in the transaction before a migration. What it returns is called after it. */
    private readonly onMigrate: () => () => void = () => () => {}
  ) {
    this.sql = storage.sql
  }

  createTables(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _schema (
        version INTEGER PRIMARY KEY,
        definition TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `)
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _migrations (
        version INTEGER PRIMARY KEY,
        up TEXT NOT NULL,
        down TEXT,
        applied_at TEXT NOT NULL
      )
    `)
  }

  /** The version of the last schema change or migration, or 0 */
  version(): number {
    const [row] = this.sql
      .exec(
        `SELECT MAX(version) AS version FROM
          (SELECT version FROM _schema UNION ALL SELECT version FROM _migrations)`
      )
      .toArray() as [{ version: number | null }]
    return row.version ?? 0
  }

  /** The schema in force at a version, by default the current one */
  get(version = Number.MAX_SAFE_INTEGER): StoredSchema {
    const [row] = this.sql
      .exec(
        'SELECT definition FROM _schema WHERE version <= ? ORDER BY version DESC LIMIT 1',
        version
      )
      .toArray() as Array<{ definition: string }>
    return row ? (JSON.parse(row.definition) as StoredSchema) : {}
  }

  history(): Array<{ version: number; schema: StoredSchema; created_at: string }> {
    const rows = this.sql
      .exec('SELECT version, definition, created_at FROM _schema ORDER BY version')
      .toArray() as Array<{ version: number; definition: string; created_at: string }>
    return rows.map(({ version, definition, created_at }) => ({
      version,
      schema: JSON.parse(definition) as StoredSchema,
      created_at,
    }))
  }

  migrations(): unknown[] {
    return this.sql
      .exec('SELECT version, up, down, applied_at FROM _migrations ORDER BY version')
      .toArray()
  }

  /** Replace the schema. An identical schema keeps its version. */
  set(schema: unknown): number {
    assertSchema(schema)
    if (this.history().length > 0 && this.diff(schema).length === 0) return this.version()

    return this.transaction(() => {
      const version = this.version() + 1
      const now = new Date().toISOString()
      this.sql.exec(
        'INSERT INTO _schema (version, definition, created_at) VALUES (?, ?, ?)',
        version,
        JSON.stringify(schema),
        now
      )
      for (const type of Object.keys(schema)) this.applyToExistingRecords(type, now)
      return version
    })
  }

  diff(schema: unknown): StoredSchemaChange[] {
    assertSchema(schema)
    const current = this.get()
    const changes: StoredSchemaChange[] = []
    for (const entity of new Set([...Object.keys(current), ...Object.keys(schema)])) {
      const before = current[entity]
      const after = schema[entity]
      if (!before || !after) {
        changes.push({ type: before ? 'type_removed' : 'type_added', entity })
        continue
      }
      for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (before[field] === after[field]) continue
        const type =
          before[field] === undefined
            ? 'field_added'
            : after[field] === undefined
            ? 'field_removed'
            : 'field_changed'
        changes.push({ type, entity, field })
      }
    }
    return changes
  }

  /**
   * Run a SQL migration.
   *
   * The SQL has full access to this object's database. DatabaseService does not forward requests
   * here, so only code that holds the Durable Object binding can send one. Keep it that way.
   */
  migrate(migration: unknown): number {
    const { version, up, down } = (migration ?? {}) as Partial<SqlMigration>
    if (!Number.isSafeInteger(version) || typeof up !== 'string') {
      throw new SchemaRegistryError('A migration needs an integer version and SQL in up', 400)
    }
    const current = this.version()
    if (version! <= current) {
      throw new SchemaRegistryError(`Migration ${version} is not after version ${current}`, 409)
    }
    try {
      this.transaction(() => {
        const onMigrated = this.onMigrate()
        this.sql.exec(up).toArray()
        onMigrated()
        this.sql.exec(
          'INSERT INTO _migrations (version, up, down, applied_at) VALUES (?, ?, ?, ?)',
          version,
          up,
          down ?? null,
          new Date().toISOString()
        )
      })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new SchemaRegistryError(`Migration ${version} failed: ${reason}`, 400)
    }
    return version!
  }

  /** Problems with a record, or with only some of its fields */
  validate(type: string, data: Record<string, unknown>, only?: string[]): string[] {
    return this.rules(type)
      .filter(([field]) => !only || only.includes(field))
      .flatMap(([field, rule]) => checkValue(field, rule, data[field]))
  }

  /** Fill in defaults and refuse a record that breaks the schema */
  prepareInsert(type: string, data: Record<string, unknown>): Record<string, unknown> {
    const record = this.withDefaults(type, data)
    this.assertValid(type, record)
    return record
  }

  /** Refuse an update that breaks the schema. Fields it does not change are left alone. */
  checkUpdate(type: string, id: string, data: Record<string, unknown>, changed: string[]): void {
    this.assertValid(type, data, changed, id)
  }

  private assertValid(
    type: string,
    data: Record<string, unknown>,
    only?: string[],
    id: string | null = null
  ): void {
    const errors = this.validate(type, data, only)
    if (errors.length > 0) {
      throw new SchemaRegistryError(`Schema validation failed: ${errors.join(', ')}`, 400)
    }
    for (const [field, rule] of this.rules(type)) {
      const value = data[field]
      if (!rule.isUnique || value === undefined || value === null) continue
      if (only && !only.includes(field)) continue
      if (this.isTaken(type, field, JSON.stringify(value), id)) {
        throw new SchemaRegistryError(`${type}.${field} must be unique`, 409)
      }
    }
  }

  /** Whether another record than `id` has the value, given as its JSON text */
  private isTaken(type: string, field: string, value: string, id: string | null): boolean {
    try {
      // -> compares the JSON text, so true and 1 stay different
      const taken = this.sql.exec(
        'SELECT id FROM _data WHERE type = ? AND data -> ? = ? AND id IS NOT ? LIMIT 1',
        type,
        `$."${field}"`,
        value,
        id
      )
      return taken.toArray().length > 0
    } catch (error) {
      if (!isTooDeep(error)) throw error
      return this.valuesOf(type, field).some((one) => one.value === value && one.id !== id)
    }
  }

  private hasDuplicates(type: string, field: string): boolean {
    const path = `$."${field}"`
    try {
      const duplicates = this.sql.exec(
        `SELECT 1 FROM _data WHERE type = ? AND data ->> ? IS NOT NULL
          GROUP BY data -> ? HAVING COUNT(*) > 1 LIMIT 1`,
        type,
        path,
        path
      )
      return duplicates.toArray().length > 0
    } catch (error) {
      if (!isTooDeep(error)) throw error
      const values = this.valuesOf(type, field).map(({ value }) => value)
      return new Set(values).size < values.length
    }
  }

  /**
   * The JSON text of a field in every record that has it. For a type with a record that SQLite
   * cannot look into. Reads one record at a time.
   */
  private valuesOf(type: string, field: string): Array<{ id: string; value: string }> {
    const ids = this.sql.exec('SELECT id FROM _data WHERE type = ?', type).toArray()
    return (ids as Array<{ id: string }>).flatMap(({ id }) => {
      const [row] = this.sql.exec('SELECT data FROM _data WHERE id = ?', id).toArray()
      const data = JSON.parse((row as { data: string }).data) as Record<string, unknown>
      const value = Object.hasOwn(data, field) ? data[field] : null
      return value === null ? [] : [{ id, value: JSON.stringify(value) }]
    })
  }

  private rules(type: string): Array<[string, FieldRule]> {
    const fields = this.get()[type] ?? {}
    return Object.entries(fields).map(([name, text]) => [name, parseField(name, text)])
  }

  private withDefaults(type: string, data: Record<string, unknown>): Record<string, unknown> {
    const record = { ...data }
    for (const [field, rule] of this.rules(type)) {
      if (rule.defaultValue !== undefined) record[field] ??= rule.defaultValue
    }
    return record
  }

  private applyToExistingRecords(type: string, now: string): void {
    const rules = this.rules(type) // Also rejects a definition that cannot be read
    if (rules.some(([, rule]) => rule.defaultValue !== undefined)) {
      const rows = this.sql.exec('SELECT id, data FROM _data WHERE type = ?', type).toArray()
      for (const { id, data } of rows as Array<{ id: string; data: string }>) {
        const before = JSON.parse(data) as Record<string, unknown>
        const after = this.withDefaults(type, before)
        const filled = JSON.stringify(after)
        if (filled === data) continue
        this.sql.exec('UPDATE _data SET data = ?, updated_at = ? WHERE id = ?', filled, now, id)
        this.onFilled(type, id, before, after)
      }
    }
    for (const [field] of rules.filter(([, rule]) => rule.isUnique)) {
      if (this.hasDuplicates(type, field)) {
        throw new SchemaRegistryError(`Existing ${type} records repeat ${field}`, 409)
      }
    }
  }

  private transaction<T>(run: () => T): T {
    if (!this.storage.transactionSync) throw new Error('Schema changes need transactionSync')
    return this.storage.transactionSync(run)
  }
}
