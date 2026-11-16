/**
 * TsvProvider: a DBProvider whose store is a directory of TSV files.
 *
 * The design's opinion is that rows stay readable in a grid: the owner reviews
 * by filtering a spreadsheet, and people and other tools edit these files by
 * hand. So each type is one tab-separated file a person can open and diff.
 *
 * Layout, in `dir`:
 *
 * | File | Holds |
 * |---|---|
 * | `<Type>.tsv` | one row per record: header, then rows sorted by id |
 * | `<Type>.prov.tsv` | per-field provenance: `id, field, sourceUrl, quote, date, step, version` |
 * | `<Type>.vectors.jsonl` | embeddings for similarity search, one JSON line per record (never in the TSV) |
 * | `_edges.tsv` | relationship edges: `fromType, fromId, relation, toType, toId, matchMode, similarity, matchedType` |
 *
 * Columns: `id` first (the record id), then the type's declared fields in
 * schema order, then any other fields sorted by name. Columns found in a file
 * that the schema does not declare are kept and written back, so a hand-added
 * column survives. Cells are never quoted; a backslash, tab, newline or
 * carriage return in a value is written `\\`, `\t`, `\n`, `\r`. A declared
 * array is one cell, items joined by `, ` (an item's own comma is written
 * `\,`), the convention of the prototype's files.
 *
 * Relationships, as in the memory provider, live in two places: the field's
 * value (a single reference is a column holding the target id; an array of
 * references is a column of ids joined by `, `), and the edge set that
 * `relate()` writes and `related()` reads, which also carries the target's
 * type (needed for unions) and the match evidence. The edges go in their own
 * file because a column of ids cannot hold either.
 *
 * Writes are atomic (a temp file, then rename), so a crash mid-run leaves each
 * file either before or after one operation. Operations on one provider are
 * serialised. A file is rewritten only when its rendered text changes, so a
 * rerun that changes nothing writes nothing, and loading then saving an
 * untouched file leaves it byte-identical.
 *
 * Known limits: an empty cell reads as an absent field (an empty string is
 * not kept); values in undeclared columns load as strings; there is no
 * cross-file transaction.
 *
 * Node only (uses `node:fs`).
 *
 * @packageDocumentation
 */

import type { DBProvider } from './schema/provider.js'
import type { ListOptions, SearchOptions, SemanticSearchOptions } from './schema/types.js'
import type { DatabaseSchema, ParsedSchema, ParsedField } from './types.js'
import { parseSchema } from './schema/parse.js'
import {
  validateTypeName,
  validateEntityId,
  validateEntityData,
  validateRelationName,
} from './validation.js'
import { EntityAlreadyExistsError, EntityNotFoundError } from './errors.js'
import { cosine, embeddingCacheKey, warnNoEmbedderOnce } from './embedding.js'
import type { EmbeddingProvider, EmbeddingStatus } from './embedding.js'
import type { Provenance, ProvenanceStore } from './provenance.js'
import { PROVENANCE_FIELDS } from './provenance.js'
import { normalizeKey } from './find-or-create.js'

// =============================================================================
// Errors
// =============================================================================

/** A TSV file that cannot be read as records, with the file and line. */
export class TsvFormatError extends Error {
  constructor(readonly file: string, readonly line: number, detail: string) {
    super(`${file} line ${line}: ${detail}`)
    this.name = 'TsvFormatError'
  }
}

// =============================================================================
// Cell codec
// =============================================================================

/** Escape one scalar cell: backslash, tab, newline, carriage return. */
export function escapeCell(value: string): string {
  return value.replace(/[\\\t\n\r]/g, (c) =>
    c === '\\' ? '\\\\' : c === '\t' ? '\\t' : c === '\n' ? '\\n' : '\\r'
  )
}

/**
 * Unescape one cell. An unknown escape (`\d`) is kept as written, so a
 * hand-typed backslash is not lost.
 */
export function unescapeCell(cell: string): string {
  return cell.replace(/\\([\\tnr])/g, (_, c: string) =>
    c === '\\' ? '\\' : c === 't' ? '\t' : c === 'n' ? '\n' : '\r'
  )
}

/** Join list items into one cell: `, ` between items, an item's comma as `\,`. */
export function encodeList(items: readonly string[]): string {
  return items.map((item) => escapeCell(item).replace(/,/g, '\\,')).join(', ')
}

/** Split a list cell on unescaped commas (one following space dropped). */
export function decodeList(cell: string): string[] {
  if (cell === '') return []
  const items: string[] = []
  let current = ''
  for (let i = 0; i < cell.length; i++) {
    const c = cell[i]!
    if (c === '\\' && i + 1 < cell.length) {
      const next = cell[i + 1]!
      current += next === ',' ? ',' : `\\${next}`
      i++
    } else if (c === ',') {
      items.push(current)
      current = ''
      if (cell[i + 1] === ' ') i++
    } else {
      current += c
    }
  }
  items.push(current)
  return items.map(unescapeCell)
}

/** How a column's cells map to values. */
type ColumnKind = 'string' | 'number' | 'boolean' | 'list' | 'number-list' | 'json'

interface ColumnSpec {
  name: string
  kind: ColumnKind
}

function kindOf(field: ParsedField): ColumnKind {
  if (field.isArray) return field.type === 'number' && !field.isRelation ? 'number-list' : 'list'
  if (field.isRelation) return 'string'
  if (field.type === 'number') return 'number'
  if (field.type === 'boolean') return 'boolean'
  if (field.type === 'json' || field.type === 'object') return 'json'
  return 'string'
}

function encodeValue(value: unknown, kind: ColumnKind): string {
  if (value === undefined || value === null) return ''
  switch (kind) {
    case 'list':
    case 'number-list':
      return Array.isArray(value)
        ? encodeList(value.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))))
        : escapeCell(String(value))
    case 'json':
      return escapeCell(JSON.stringify(value))
    default:
      if (typeof value === 'string') return escapeCell(value)
      if (typeof value === 'number' || typeof value === 'boolean') return String(value)
      if (value instanceof Date) return value.toISOString()
      return escapeCell(JSON.stringify(value))
  }
}

function decodeValue(cell: string, kind: ColumnKind): unknown {
  if (cell === '') return undefined
  switch (kind) {
    case 'number': {
      const n = Number(cell)
      return Number.isNaN(n) ? unescapeCell(cell) : n
    }
    case 'boolean':
      return cell === 'true' ? true : cell === 'false' ? false : unescapeCell(cell)
    case 'list':
      return decodeList(cell)
    case 'number-list':
      return decodeList(cell).map((s) => (Number.isNaN(Number(s)) ? s : Number(s)))
    case 'json': {
      const text = unescapeCell(cell)
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    }
    default:
      return unescapeCell(cell)
  }
}

// =============================================================================
// Files
// =============================================================================

type FsPromises = typeof import('node:fs/promises')
type PathModule = typeof import('node:path')

let nodeModules: Promise<{ fs: FsPromises; path: PathModule }> | null = null
function node(): Promise<{ fs: FsPromises; path: PathModule }> {
  nodeModules ??= Promise.all([import('node:fs/promises'), import('node:path')]).then(
    ([fs, path]) => ({ fs, path })
  )
  return nodeModules
}

let tmpSeq = 0

/** Write a file atomically: a temp file in the same directory, then rename. */
async function writeAtomic(file: string, text: string): Promise<void> {
  const { fs, path } = await node()
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${++tmpSeq}`
  await fs.writeFile(tmp, text, 'utf8')
  await fs.rename(tmp, file)
}

async function readOptional(file: string): Promise<string | null> {
  const { fs } = await node()
  try {
    return await fs.readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

/** Parse TSV text into a header and rows of raw cells, with line numbers. */
function parseTsv(
  text: string,
  file: string
): { header: string[]; rows: Array<{ line: number; cells: string[] }> } {
  const lines = text.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  if (lines.length === 0) return { header: [], rows: [] }
  const header = lines[0]!.replace(/\r$/, '').split('\t')
  if (header[0] !== 'id') {
    throw new TsvFormatError(file, 1, `the first column must be "id", found "${header[0]}"`)
  }
  const seen = new Set<string>()
  for (const name of header) {
    if (!name) throw new TsvFormatError(file, 1, 'a column has no name')
    if (seen.has(name)) throw new TsvFormatError(file, 1, `column "${name}" appears twice`)
    seen.add(name)
  }
  const rows: Array<{ line: number; cells: string[] }> = []
  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i]!.replace(/\r$/, '')
    if (raw === '') continue
    const cells = raw.split('\t')
    if (cells.length > header.length) {
      throw new TsvFormatError(
        file,
        i + 1,
        `${cells.length} cells but the header has ${header.length} columns (an unescaped tab?)`
      )
    }
    rows.push({ line: i + 1, cells })
  }
  return { header, rows }
}

function renderTsv(header: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  return [header.join('\t'), ...rows.map((r) => r.join('\t'))].join('\n') + '\n'
}

// =============================================================================
// Tables
// =============================================================================

interface Table {
  type: string
  file: string
  records: Map<string, Record<string, unknown>>
  /** Columns seen in the file that the schema does not declare. */
  fileColumns: string[]
  /** The text last read or written, so an unchanged table is never rewritten. */
  text: string | null
}

interface VectorRow {
  id: string
  key: string
  vector: number[]
}

/** Columns of the built-in Escalation type (the queue), in order. */
const ESCALATION_COLUMNS: ColumnSpec[] = [
  { name: 'status', kind: 'string' },
  { name: 'noun', kind: 'string' },
  { name: 'text', kind: 'string' },
  { name: 'operator', kind: 'string' },
  { name: 'fromType', kind: 'string' },
  { name: 'fromId', kind: 'string' },
  { name: 'field', kind: 'string' },
  { name: 'mechanism', kind: 'string' },
  { name: 'reason', kind: 'string' },
  { name: 'confidence', kind: 'number' },
  { name: 'candidates', kind: 'json' },
  { name: 'proposal', kind: 'json' },
]

/**
 * Columns of the built-in Decision type (adjudicate.ts: one audit row per
 * find-or-create decision), in order, so a person reads the outcome first
 * and numbers load as numbers.
 */
const DECISION_COLUMNS: ColumnSpec[] = [
  { name: 'status', kind: 'string' },
  { name: 'noun', kind: 'string' },
  { name: 'name', kind: 'string' },
  { name: 'outcome', kind: 'string' },
  { name: 'targetId', kind: 'string' },
  { name: 'mechanism', kind: 'string' },
  { name: 'tier', kind: 'string' },
  { name: 'confidence', kind: 'number' },
  { name: 'judgeVerdict', kind: 'string' },
  { name: 'judgeCandidate', kind: 'string' },
  { name: 'judgeProbability', kind: 'number' },
  { name: 'judgeReason', kind: 'string' },
  { name: 'judgeFields', kind: 'string' },
  { name: 'runnerUp', kind: 'string' },
  { name: 'runnerUpProbability', kind: 'number' },
  { name: 'probabilities', kind: 'string' },
  { name: 'decidedBy', kind: 'string' },
  { name: 'overriddenOutcome', kind: 'string' },
  { name: 'overriddenTarget', kind: 'string' },
  { name: 'overriddenProbability', kind: 'number' },
  { name: 'reviewOutcome', kind: 'string' },
  { name: 'reviewTarget', kind: 'string' },
  { name: 'reviewedBy', kind: 'string' },
  { name: 'reviewedAt', kind: 'string' },
  { name: 'staleBecause', kind: 'string' },
  { name: 'targetRank', kind: 'number' },
  { name: 'targetScore', kind: 'number' },
  { name: 'candidates', kind: 'string' },
  { name: 'nameHit', kind: 'string' },
  { name: 'source', kind: 'string' },
  { name: 'reason', kind: 'string' },
  { name: 'judgeModel', kind: 'string' },
  { name: 'judgeVersion', kind: 'string' },
  { name: 'judgeProbabilitySource', kind: 'string' },
  { name: 'judgeCostUsd', kind: 'number' },
  { name: 'judgeLatencyMs', kind: 'number' },
  { name: 'candidateSet', kind: 'string' },
  { name: 'retrievedBy', kind: 'string' },
  { name: 'mode', kind: 'string' },
  { name: 'proposalKey', kind: 'string' },
  { name: 'inputsHash', kind: 'string' },
  { name: 'stepVersion', kind: 'string' },
  { name: 'decidedAt', kind: 'string' },
]

const EDGE_COLUMNS = [
  'fromType',
  'fromId',
  'relation',
  'toType',
  'toId',
  'matchMode',
  'similarity',
  'matchedType',
] as const

interface Edge {
  fromType: string
  fromId: string
  relation: string
  toType: string
  toId: string
  matchMode?: string
  similarity?: number
  matchedType?: string
}

/** Options for {@link createTsvProvider}. */
export interface TsvProviderOptions {
  /** The directory holding the files (created on first write). */
  dir: string
  /**
   * The schema (as passed to `DB()`, or parsed). Gives each type its column
   * order and how to read each column (number, boolean, list). Without it,
   * every column is a string, in name order after `id`.
   */
  schema?: DatabaseSchema | ParsedSchema
  /** File name per type (default `<Type>.tsv`), e.g. `{ Vendor: 'vendors.tsv' }`. */
  files?: Record<string, string>
  /**
   * Embeds records for similarity search; vectors go in `<type>.vectors.jsonl`.
   * Without one, similarity search returns nothing and find-or-create matches
   * by exact key and normalised name only.
   */
  embeddingProvider?: EmbeddingProvider
  /** Fields embedded per type (default: declared plain string fields, as "first: rest"). */
  embedFields?: Record<string, string[]>
  /** Add `createdAt` / `updatedAt` on create and changing update (default true). */
  timestamps?: boolean
}

/**
 * A DBProvider over a directory of TSV files (see the module comment).
 * Also reports its embedding status and stores per-field provenance.
 */
export class TsvProvider implements DBProvider, ProvenanceStore {
  readonly dir: string
  private readonly parsed: ParsedSchema | null
  private readonly files: Record<string, string>
  private embedder: EmbeddingProvider | undefined
  private readonly embedFields: Record<string, string[]>
  private readonly timestamps: boolean
  private readonly tables = new Map<string, Promise<Table>>()
  private edges: Promise<{ list: Edge[]; text: string | null }> | null = null
  private readonly provenance = new Map<
    string,
    Promise<{ rows: Map<string, Provenance>; text: string | null }>
  >()
  private readonly vectors = new Map<
    string,
    Promise<{ rows: Map<string, VectorRow>; text: string | null }>
  >()
  private queue: Promise<unknown> = Promise.resolve()

  constructor(options: TsvProviderOptions) {
    this.dir = options.dir
    const schema = options.schema
    this.parsed = !schema
      ? null
      : 'entities' in schema && schema.entities instanceof Map
      ? (schema as ParsedSchema)
      : parseSchema(schema as DatabaseSchema)
    this.files = options.files ?? {}
    this.embedder = options.embeddingProvider
    this.embedFields = options.embedFields ?? {}
    this.timestamps = options.timestamps ?? true
  }

  // ---------------------------------------------------------------------------
  // Serialisation
  // ---------------------------------------------------------------------------

  /** Run one operation after every earlier one on this provider has finished. */
  private serial<T>(op: () => Promise<T>): Promise<T> {
    const next = this.queue.then(op, op)
    this.queue = next.catch(() => undefined)
    return next
  }

  // ---------------------------------------------------------------------------
  // Paths and columns
  // ---------------------------------------------------------------------------

  private async pathFor(name: string): Promise<string> {
    const { path } = await node()
    return path.join(this.dir, name)
  }

  private fileName(type: string): string {
    return this.files[type] ?? `${type}.tsv`
  }

  private sidecar(type: string, suffix: string): string {
    return this.fileName(type).replace(/\.tsv$/, '') + suffix
  }

  /** Declared columns for a type, in schema order (without `id`). */
  private declared(type: string): ColumnSpec[] {
    if (type === 'Escalation' && !this.parsed?.entities.has(type)) return ESCALATION_COLUMNS
    if (type === 'Decision' && !this.parsed?.entities.has(type)) return DECISION_COLUMNS
    const entity = this.parsed?.entities.get(type)
    if (!entity) return []
    const cols: ColumnSpec[] = []
    for (const [name, field] of entity.fields) {
      if (name === 'id' || name.startsWith('$')) continue
      cols.push({ name, kind: kindOf(field) })
    }
    return cols
  }

  /** Every column for a table: id, declared, then the rest sorted. */
  private columns(table: Table): ColumnSpec[] {
    const declared = this.declared(table.type)
    const names = new Set(declared.map((c) => c.name))
    const extra = new Set<string>(table.fileColumns.filter((c) => !names.has(c)))
    for (const record of table.records.values()) {
      for (const key of Object.keys(record)) {
        if (!names.has(key) && key !== 'id' && !key.startsWith('$')) extra.add(key)
      }
    }
    return [...declared, ...[...extra].sort().map((name): ColumnSpec => ({ name, kind: 'string' }))]
  }

  // ---------------------------------------------------------------------------
  // Loading and saving
  // ---------------------------------------------------------------------------

  private table(type: string): Promise<Table> {
    let pending = this.tables.get(type)
    if (!pending) {
      pending = this.loadTable(type)
      this.tables.set(type, pending)
      pending.catch(() => this.tables.delete(type))
    }
    return pending
  }

  private async loadTable(type: string): Promise<Table> {
    const name = this.fileName(type)
    const file = await this.pathFor(name)
    const text = await readOptional(file)
    const table: Table = { type, file, records: new Map(), fileColumns: [], text }
    if (text === null) return table
    const { header, rows } = parseTsv(text, name)
    table.fileColumns = header.slice(1)
    const kinds = new Map(this.declared(type).map((c) => [c.name, c.kind]))
    const declaresId = this.parsed?.entities.get(type)?.fields.has('id') ?? false
    const lines = new Map<string, number>()
    for (const { line, cells } of rows) {
      const id = unescapeCell(cells[0] ?? '')
      if (!id) throw new TsvFormatError(name, line, 'the id cell is empty')
      try {
        validateEntityId(id)
      } catch (err) {
        throw new TsvFormatError(name, line, `invalid id "${id}": ${(err as Error).message}`)
      }
      const first = lines.get(id)
      if (first !== undefined) {
        throw new TsvFormatError(name, line, `id "${id}" already appears on line ${first}`)
      }
      lines.set(id, line)
      const record: Record<string, unknown> = {}
      for (let i = 1; i < header.length; i++) {
        const column = header[i]!
        const value = decodeValue(cells[i] ?? '', kinds.get(column) ?? 'string')
        if (value !== undefined) record[column] = value
      }
      if (declaresId) record['id'] = id
      table.records.set(id, record)
    }
    return table
  }

  private render(table: Table): string {
    const columns = this.columns(table)
    const ids = [...table.records.keys()].sort()
    const rows = ids.map((id) => {
      const record = table.records.get(id)!
      return [escapeCell(id), ...columns.map((c) => encodeValue(record[c.name], c.kind))]
    })
    return renderTsv(['id', ...columns.map((c) => c.name)], rows)
  }

  /** Write a table if its rendered text changed. Returns whether it wrote. */
  private async save(table: Table): Promise<boolean> {
    const text = this.render(table)
    if (text === table.text) return false
    await writeAtomic(table.file, text)
    table.text = text
    return true
  }

  // ---------------------------------------------------------------------------
  // DBProvider: records
  // ---------------------------------------------------------------------------

  async get(type: string, id: string): Promise<Record<string, unknown> | null> {
    validateTypeName(type)
    validateEntityId(id)
    const record = (await this.table(type)).records.get(id)
    return record ? { ...record, $id: id, $type: type } : null
  }

  async list(type: string, options?: ListOptions): Promise<Record<string, unknown>[]> {
    validateTypeName(type)
    const table = await this.table(type)
    let results = [...table.records.keys()]
      .sort()
      .map((id) => ({ ...table.records.get(id)!, $id: id, $type: type }))
    if (options?.where) {
      const where = options.where
      results = results.filter((r) =>
        Object.entries(where).every(([k, v]) => (r as Record<string, unknown>)[k] === v)
      )
    }
    if (options?.orderBy) {
      const field = options.orderBy
      const dir = options.order === 'desc' ? -1 : 1
      results.sort((a, b) => {
        const x = (a as Record<string, unknown>)[field] as string | number | undefined
        const y = (b as Record<string, unknown>)[field] as string | number | undefined
        if (x === y) return 0
        if (x === undefined) return dir
        if (y === undefined) return -dir
        return x < y ? -dir : dir
      })
    }
    if (options?.offset) results = results.slice(options.offset)
    if (options?.limit) results = results.slice(0, options.limit)
    return results
  }

  /**
   * Text search by normalised text (lowercase, whitespace collapsed): a record
   * matches when the query occurs in one of its string fields. An exact
   * name / title match ranks first.
   */
  async search(
    type: string,
    query: string,
    options?: SearchOptions
  ): Promise<Record<string, unknown>[]> {
    const q = normalizeKey(query)
    if (!q) return []
    const all = await this.list(type, options?.where ? { where: options.where } : undefined)
    const fields = options?.fields
    const scored: Array<{ record: Record<string, unknown>; score: number }> = []
    for (const record of all) {
      let score = 0
      for (const [key, value] of Object.entries(record)) {
        if (key.startsWith('$') || (fields && !fields.includes(key))) continue
        const texts = Array.isArray(value) ? value : [value]
        for (const t of texts) {
          if (typeof t !== 'string') continue
          const n = normalizeKey(t)
          if (n === q && (key === 'name' || key === 'title')) score = Math.max(score, 3)
          else if (n === q) score = Math.max(score, 2)
          else if (n.includes(q)) score = Math.max(score, 1)
        }
      }
      if (score > 0) scored.push({ record, score })
    }
    scored.sort((a, b) =>
      b.score !== a.score
        ? b.score - a.score
        : String(a.record['$id']) < String(b.record['$id'])
        ? -1
        : 1
    )
    const limited = options?.limit ? scored.slice(0, options.limit) : scored
    return limited.map((s) => s.record)
  }

  async create(
    type: string,
    id: string | undefined,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    validateTypeName(type)
    if (id !== undefined) validateEntityId(id)
    validateEntityData(data)
    return this.serial(async () => {
      const table = await this.table(type)
      const entityId = id ?? crypto.randomUUID()
      if (table.records.has(entityId)) throw new EntityAlreadyExistsError(type, entityId, 'create')
      const record = this.clean(type, entityId, data)
      if (this.timestamps) {
        const now = new Date().toISOString()
        record['createdAt'] = now
        record['updatedAt'] = now
      }
      table.records.set(entityId, record)
      await this.save(table)
      await this.embed(type, entityId, record)
      return { ...record, $id: entityId, $type: type }
    })
  }

  /**
   * Merge `data` into a record. When every given field already has that
   * value, nothing changes: `updatedAt` stays and no file is written.
   */
  async update(
    type: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    validateTypeName(type)
    validateEntityId(id)
    validateEntityData(data)
    return this.serial(async () => {
      const table = await this.table(type)
      const existing = table.records.get(id)
      if (!existing) throw new EntityNotFoundError(type, id, 'update')
      const incoming = this.clean(type, id, data)
      const kinds = new Map(this.columns(table).map((c) => [c.name, c.kind]))
      const changed = Object.entries(incoming).some(([k, v]) => {
        const kind = kinds.get(k) ?? 'string'
        return encodeValue(v, kind) !== encodeValue(existing[k], kind)
      })
      if (!changed) return { ...existing, $id: id, $type: type }
      const updated: Record<string, unknown> = { ...existing, ...incoming }
      if (this.timestamps) updated['updatedAt'] = new Date().toISOString()
      table.records.set(id, updated)
      await this.save(table)
      await this.embed(type, id, updated)
      return { ...updated, $id: id, $type: type }
    })
  }

  async delete(type: string, id: string): Promise<boolean> {
    validateTypeName(type)
    validateEntityId(id)
    return this.serial(async () => {
      const table = await this.table(type)
      if (!table.records.delete(id)) return false
      await this.save(table)
      const edges = await this.loadEdges()
      const kept = edges.list.filter(
        (e) => !(e.fromType === type && e.fromId === id) && !(e.toType === type && e.toId === id)
      )
      if (kept.length !== edges.list.length) {
        edges.list = kept
        await this.saveEdges(edges)
      }
      return true
    })
  }

  /** Drop `$`-prefixed keys; a declared `id` field must equal the record id. */
  private clean(type: string, id: string, data: Record<string, unknown>): Record<string, unknown> {
    const record: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(data)) {
      if (key.startsWith('$')) continue
      if (key === 'id') {
        if (value !== undefined && value !== id) {
          throw new Error(
            `${this.fileName(type)}: field "id" (${String(value)}) must equal the record id (${id})`
          )
        }
        continue
      }
      if (value !== undefined) record[key] = value
    }
    if (this.parsed?.entities.get(type)?.fields.has('id')) record['id'] = id
    return record
  }

  // ---------------------------------------------------------------------------
  // DBProvider: relationships (edge file)
  // ---------------------------------------------------------------------------

  private loadEdges(): Promise<{ list: Edge[]; text: string | null }> {
    this.edges ??= (async () => {
      const file = await this.pathFor('_edges.tsv')
      const text = await readOptional(file)
      const list: Edge[] = []
      if (text !== null) {
        const lines = text.split('\n').filter((l, i) => i > 0 && l !== '')
        lines.forEach((line, i) => {
          const cells = line.split('\t').map(unescapeCell)
          if (cells.length < 5) {
            throw new TsvFormatError('_edges.tsv', i + 2, `${cells.length} cells, need at least 5`)
          }
          const edge: Edge = {
            fromType: cells[0]!,
            fromId: cells[1]!,
            relation: cells[2]!,
            toType: cells[3]!,
            toId: cells[4]!,
          }
          if (cells[5]) edge.matchMode = cells[5]
          if (cells[6]) edge.similarity = Number(cells[6])
          if (cells[7]) edge.matchedType = cells[7]
          list.push(edge)
        })
      }
      return { list, text }
    })()
    return this.edges
  }

  private async saveEdges(edges: { list: Edge[]; text: string | null }): Promise<void> {
    const rows = edges.list
      .map((e) => EDGE_COLUMNS.map((c) => (e[c] === undefined ? '' : escapeCell(String(e[c])))))
      .sort((a, b) => (a.join('\t') < b.join('\t') ? -1 : 1))
    const text = renderTsv(EDGE_COLUMNS, rows)
    if (text === edges.text) return
    await writeAtomic(await this.pathFor('_edges.tsv'), text)
    edges.text = text
  }

  async related(type: string, id: string, relation: string): Promise<Record<string, unknown>[]> {
    const edges = await this.loadEdges()
    const out: Record<string, unknown>[] = []
    for (const e of edges.list) {
      if (e.fromType !== type || e.fromId !== id || e.relation !== relation) continue
      const target = await this.get(e.toType, e.toId)
      if (target) out.push(target)
    }
    return out
  }

  async relate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string,
    metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
  ): Promise<void> {
    validateTypeName(fromType)
    validateEntityId(fromId)
    validateRelationName(relation)
    validateTypeName(toType)
    validateEntityId(toId)
    return this.serial(async () => {
      const edges = await this.loadEdges()
      const existing = edges.list.find(
        (e) =>
          e.fromType === fromType &&
          e.fromId === fromId &&
          e.relation === relation &&
          e.toType === toType &&
          e.toId === toId
      )
      const edge: Edge = existing ?? { fromType, fromId, relation, toType, toId }
      if (metadata?.matchMode) edge.matchMode = metadata.matchMode
      if (metadata?.similarity !== undefined) edge.similarity = metadata.similarity
      if (metadata?.matchedType) edge.matchedType = metadata.matchedType
      if (!existing) edges.list.push(edge)
      await this.saveEdges(edges)
    })
  }

  async unrelate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<void> {
    return this.serial(async () => {
      const edges = await this.loadEdges()
      const kept = edges.list.filter(
        (e) =>
          !(
            e.fromType === fromType &&
            e.fromId === fromId &&
            e.relation === relation &&
            e.toType === toType &&
            e.toId === toId
          )
      )
      if (kept.length === edges.list.length) return
      edges.list = kept
      await this.saveEdges(edges)
    })
  }

  // ---------------------------------------------------------------------------
  // Provenance (sidecar <type>.prov.tsv)
  // ---------------------------------------------------------------------------

  private loadProvenance(
    type: string
  ): Promise<{ rows: Map<string, Provenance>; text: string | null }> {
    let pending = this.provenance.get(type)
    if (!pending) {
      pending = (async () => {
        const name = this.sidecar(type, '.prov.tsv')
        const text = await readOptional(await this.pathFor(name))
        const rows = new Map<string, Provenance>()
        if (text !== null) {
          const { header, rows: parsed } = parseTsv(text, name)
          for (const { line, cells } of parsed) {
            const get = (col: string) => {
              const i = header.indexOf(col)
              return i < 0 ? '' : unescapeCell(cells[i] ?? '')
            }
            const field = get('field')
            if (!field) throw new TsvFormatError(name, line, 'the field cell is empty')
            const p: Provenance = {}
            for (const k of PROVENANCE_FIELDS) {
              const v = get(k)
              if (v) p[k] = v
            }
            rows.set(`${get('id')}\t${field}`, p)
          }
        }
        return { rows, text }
      })()
      this.provenance.set(type, pending)
    }
    return pending
  }

  /** Record where a field's value came from (one row per record and field). */
  async setProvenance(
    type: string,
    id: string,
    field: string,
    provenance: Provenance
  ): Promise<void> {
    validateTypeName(type)
    validateEntityId(id)
    return this.serial(async () => {
      const store = await this.loadProvenance(type)
      store.rows.set(`${id}\t${field}`, { ...provenance })
      const rows = [...store.rows.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, p]) => {
          const [rid, f] = key.split('\t') as [string, string]
          return [
            escapeCell(rid),
            escapeCell(f),
            ...PROVENANCE_FIELDS.map((k) => escapeCell(p[k] ?? '')),
          ]
        })
      const text = renderTsv(['id', 'field', ...PROVENANCE_FIELDS], rows)
      if (text === store.text) return
      await writeAtomic(await this.pathFor(this.sidecar(type, '.prov.tsv')), text)
      store.text = text
    })
  }

  /** Provenance for every field of a record that has it. */
  async getProvenance(type: string, id: string): Promise<Record<string, Provenance>> {
    const store = await this.loadProvenance(type)
    const out: Record<string, Provenance> = {}
    for (const [key, p] of store.rows) {
      const [rid, field] = key.split('\t') as [string, string]
      if (rid === id) out[field] = { ...p }
    }
    return out
  }

  // ---------------------------------------------------------------------------
  // Embeddings (sidecar <type>.vectors.jsonl) and similarity search
  // ---------------------------------------------------------------------------

  /** Set the embedding provider (no provider: similarity search is off). */
  setEmbeddingProvider(provider: EmbeddingProvider | undefined): void {
    this.embedder = provider
  }

  embeddingStatus(): EmbeddingStatus {
    if (!this.embedder) return { source: 'none' }
    const status: EmbeddingStatus = { source: 'provider' }
    if (this.embedder.model) status.model = this.embedder.model
    if (this.embedder.thresholds !== undefined) status.thresholds = this.embedder.thresholds
    return status
  }

  /** The text embedded for a record: "first: rest" over its embedded fields. */
  private embedText(type: string, record: Record<string, unknown>): string {
    const fields =
      this.embedFields[type] ??
      this.declared(type)
        .filter((c) => c.kind === 'string')
        .filter((c) => !this.parsed?.entities.get(type)?.fields.get(c.name)?.isRelation)
        .map((c) => c.name)
    const parts = (fields.length ? fields : ['name', 'title', 'description'])
      .map((f) => record[f])
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    if (parts.length === 0) return ''
    return parts.length === 1 ? parts[0]! : `${parts[0]}: ${parts.slice(1).join(' ')}`
  }

  private loadVectors(
    type: string
  ): Promise<{ rows: Map<string, VectorRow>; text: string | null }> {
    let pending = this.vectors.get(type)
    if (!pending) {
      pending = (async () => {
        const text = await readOptional(await this.pathFor(this.sidecar(type, '.vectors.jsonl')))
        const rows = new Map<string, VectorRow>()
        for (const line of (text ?? '').split('\n')) {
          if (!line.trim()) continue
          try {
            const row = JSON.parse(line) as VectorRow
            if (row.id && Array.isArray(row.vector)) rows.set(row.id, row)
          } catch {
            // A torn line is re-embedded on demand.
          }
        }
        return { rows, text }
      })()
      this.vectors.set(type, pending)
    }
    return pending
  }

  private async saveVectors(
    type: string,
    store: { rows: Map<string, VectorRow>; text: string | null }
  ): Promise<void> {
    const text =
      [...store.rows.values()]
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map((r) => JSON.stringify({ id: r.id, key: r.key, vector: r.vector }))
        .join('\n') + (store.rows.size ? '\n' : '')
    if (text === (store.text ?? '')) return
    await writeAtomic(await this.pathFor(this.sidecar(type, '.vectors.jsonl')), text)
    store.text = text
  }

  /** Embed records whose text changed (or has no vector yet); no-op without an embedder. */
  private async embed(type: string, id: string, record: Record<string, unknown>): Promise<void> {
    if (!this.embedder || type === 'Escalation' || type === 'Decision') return
    await this.embedMissing(type, [[id, record]])
  }

  private async embedMissing(
    type: string,
    records: Array<[string, Record<string, unknown>]>
  ): Promise<void> {
    const embedder = this.embedder
    if (!embedder) return
    const model = embedder.model ?? 'unnamed-model'
    const store = await this.loadVectors(type)
    const todo: Array<{ id: string; key: string; text: string }> = []
    for (const [id, record] of records) {
      const text = this.embedText(type, record)
      if (!text) continue
      const key = await embeddingCacheKey(model, text)
      if (store.rows.get(id)?.key !== key) todo.push({ id, key, text })
    }
    if (todo.length === 0) return
    const { embeddings } = await embedder.embedTexts(todo.map((t) => t.text))
    todo.forEach((t, i) => store.rows.set(t.id, { id: t.id, key: t.key, vector: embeddings[i]! }))
    await this.saveVectors(type, store)
  }

  /**
   * Similarity search over the sidecar vectors. Records loaded from a file
   * without vectors are embedded first (once). Without an embedder, returns
   * nothing and warns once.
   */
  async semanticSearch(
    type: string,
    query: string,
    options?: SemanticSearchOptions
  ): Promise<Array<Record<string, unknown> & { $id: string; $type: string; $score: number }>> {
    if (!this.embedder) {
      warnNoEmbedderOnce()
      return []
    }
    const embedder = this.embedder
    const table = await this.table(type)
    await this.serial(() => this.embedMissing(type, [...table.records.entries()]))
    const store = await this.loadVectors(type)
    const [queryVector] = (await embedder.embedTexts([query])).embeddings
    if (!queryVector) return []
    const minScore = options?.minScore ?? 0
    const scored: Array<Record<string, unknown> & { $id: string; $type: string; $score: number }> =
      []
    for (const [id, record] of table.records) {
      const row = store.rows.get(id)
      if (!row) continue
      const score = embedder.cosineSimilarity
        ? embedder.cosineSimilarity(queryVector, row.vector)
        : cosine(queryVector, row.vector)
      if (score >= minScore) scored.push({ ...record, $id: id, $type: type, $score: score })
    }
    scored.sort((a, b) => (b.$score !== a.$score ? b.$score - a.$score : a.$id < b.$id ? -1 : 1))
    return scored.slice(0, options?.limit ?? 10)
  }

  // ---------------------------------------------------------------------------
  // Inspection
  // ---------------------------------------------------------------------------

  /** How a type's file maps to the schema: declared columns, extras, row count. */
  async describe(type: string): Promise<{
    file: string
    rows: number
    declared: string[]
    extra: string[]
    missing: string[]
  }> {
    const table = await this.table(type)
    const declared = this.declared(type).map((c) => c.name)
    const inFile = table.fileColumns
    return {
      file: this.fileName(type),
      rows: table.records.size,
      declared: declared.filter((c) => inFile.includes(c)),
      extra: inFile.filter((c) => !declared.includes(c)),
      missing: declared.filter((c) => !inFile.includes(c)),
    }
  }

  /** Wait for every queued write to finish. */
  async flush(): Promise<void> {
    await this.serial(async () => undefined)
  }
}

/** Create a {@link TsvProvider} over a directory. */
export function createTsvProvider(options: TsvProviderOptions): TsvProvider {
  return new TsvProvider(options)
}
