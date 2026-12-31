/**
 * Configurable Storage Modes for DatabaseDO
 *
 * Cloudflare DO SQLite bills **$1.00 / 1M rows written vs $0.001 / 1M rows read (1,000x ratio)**.
 * Any row from 1 B up to 8 MiB bills 1 row. `TEXT PRIMARY KEY` without `WITHOUT ROWID` bills 2x.
 * Every secondary index adds +1 write. `DELETE` bills 1 + N_idx per row; `DROP TABLE` bills 0 rows.
 *
 * Supported storage modes:
 * - **`'row'`** (default): Lean `WITHOUT ROWID` tables (`_data`, `_rels`, `_events`, `_embeddings`)
 *   with pruned redundant indexes. Drop-in safe for OLTP workloads, zero page-rewrite overhead.
 * - **`'packed'`** (`blobr64x`): Range-split 16-64 KB JSON pages (`_data_pages(type, min_id, payload)
 *   WITHOUT ROWID`) co-locating docs + forward rels, lean `WITHOUT ROWID` reverse rels (`_rels_rev`),
 *   ring-buffer `_events_ring` (or `epoch-drop`), and chunked `Float32Array` BLOB `_embedding_chunks`.
 *   Best for batch/cascade writes and medium-to-high write throughput workloads.
 * - **`'columnar'`**: Column-shredded blocks (`_col_blocks(type, block_id, row_count, zone_map,
 *   columns_blob) WITHOUT ROWID`, default `blockRows=256`) with per-block min/max zone maps for
 *   filtered `where` block skipping and column projection. Best for append-heavy & analytical scans.
 *
 * @packageDocumentation
 */

import { sortKey } from '../sort-order.js'
import { readWhere } from './filters.js'

export type StorageMode = 'row' | 'packed' | 'columnar'
export type EventsGcMode = 'table' | 'ring' | 'epoch-drop'

export const DEFAULT_PAGE_SIZE_BYTES = 32_768
export const MAX_OLTP_PAGE_SIZE_BYTES = 65_536
export const MIN_PAGE_SIZE_BYTES = 256
export const DEFAULT_BLOCK_ROWS = 256
export const MAX_BLOCK_ROWS = 8_192
export const DEFAULT_EVENTS_RING_CAPACITY = 1_000
export const DEFAULT_EVENTS_MAX_EPOCHS = 2
export const DEFAULT_EMBEDDING_CHUNK_SIZE = 16
export const MAX_EMBEDDING_CHUNK_SIZE = 256

export interface StorageModeOptions {
  /** Default storage mode for collections without an explicit `collectionModes` override. */
  storageMode?: StorageMode
  /** Per-collection (entity type) storage mode overrides. */
  collectionModes?: Record<string, StorageMode>
  /** Target page size in bytes for `'packed'` mode (default 32768, capped <= 65536 for OLTP). */
  pageSizeBytes?: number
  /** Target rows per block for `'columnar'` mode (default 256). */
  blockRows?: number
  /** Event log retention / GC strategy (`'table'`, `'ring'`, or `'epoch-drop'`). */
  eventsGcMode?: EventsGcMode
  /** Ring slot capacity (for `'ring'`) or rows per epoch (for `'epoch-drop'`). Default 1000. */
  eventsRingCapacity?: number
  /** Maximum retained epochs before `DROP TABLE` in `'epoch-drop'` mode. Default 2. */
  eventsMaxEpochs?: number
  /** Store embeddings as chunked `Float32Array` BLOB pages per `entity_type`. */
  packEmbeddings?: boolean
  /** Number of embedding vectors packed into each chunk row. Default 16 (~48 KB at 768 dims). */
  embeddingChunkSize?: number
}

export interface ResolvedStorageConfig {
  storageMode: StorageMode
  collectionModes: Record<string, StorageMode>
  pageSizeBytes: number
  blockRows: number
  eventsGcMode: EventsGcMode
  eventsRingCapacity: number
  eventsMaxEpochs: number
  packEmbeddings: boolean
  embeddingChunkSize: number
}

export const STORAGE_HEADERS = {
  mode: 'X-Storage-Mode',
  collectionModes: 'X-Collection-Modes',
  pageSizeBytes: 'X-Page-Size-Bytes',
  blockRows: 'X-Block-Rows',
  eventsGcMode: 'X-Events-Gc-Mode',
  eventsRingCapacity: 'X-Events-Ring-Capacity',
  eventsMaxEpochs: 'X-Events-Max-Epochs',
  packEmbeddings: 'X-Pack-Embeddings',
  embeddingChunkSize: 'X-Embedding-Chunk-Size',
} as const

function isStorageMode(v: unknown): v is StorageMode {
  return v === 'row' || v === 'packed' || v === 'columnar'
}

function isEventsGcMode(v: unknown): v is EventsGcMode {
  return v === 'table' || v === 'ring' || v === 'epoch-drop'
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value)
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function parseBool(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value
  if (value === 'true' || value === '1') return true
  if (value === 'false' || value === '0') return false
  return undefined
}

function parseCollectionModes(value: unknown): Record<string, StorageMode> | undefined {
  if (value === undefined || value === null) return undefined
  let parsed: unknown = value
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value)
    } catch {
      return undefined
    }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  const out: Record<string, StorageMode> = {}
  for (const [k, v] of Object.entries(parsed)) {
    if (isStorageMode(v)) out[k] = v
  }
  return out
}

export function resolveStorageConfig(
  input?: StorageModeOptions,
  base?: Partial<ResolvedStorageConfig>
): ResolvedStorageConfig {
  const storageMode: StorageMode = isStorageMode(input?.storageMode)
    ? input.storageMode
    : isStorageMode(base?.storageMode)
      ? base.storageMode
      : 'row'

  const collectionModes: Record<string, StorageMode> = {
    ...(base?.collectionModes ?? {}),
    ...(input?.collectionModes ?? {}),
  }

  const pageSizeBytes = clampInt(
    input?.pageSizeBytes ?? base?.pageSizeBytes,
    DEFAULT_PAGE_SIZE_BYTES,
    MIN_PAGE_SIZE_BYTES,
    MAX_OLTP_PAGE_SIZE_BYTES
  )

  const blockRows = clampInt(
    input?.blockRows ?? base?.blockRows,
    DEFAULT_BLOCK_ROWS,
    1,
    MAX_BLOCK_ROWS
  )

  const defaultEventsGc: EventsGcMode = storageMode === 'row' ? 'table' : 'ring'
  const eventsGcMode: EventsGcMode = isEventsGcMode(input?.eventsGcMode)
    ? input.eventsGcMode
    : isEventsGcMode(base?.eventsGcMode)
      ? base.eventsGcMode
      : defaultEventsGc

  const eventsRingCapacity = clampInt(
    input?.eventsRingCapacity ?? base?.eventsRingCapacity,
    DEFAULT_EVENTS_RING_CAPACITY,
    1,
    10_000_000
  )

  const eventsMaxEpochs = clampInt(
    input?.eventsMaxEpochs ?? base?.eventsMaxEpochs,
    DEFAULT_EVENTS_MAX_EPOCHS,
    1,
    1_000
  )

  const defaultPackEmbeddings = storageMode !== 'row'
  const packEmbeddings =
    typeof input?.packEmbeddings === 'boolean'
      ? input.packEmbeddings
      : typeof base?.packEmbeddings === 'boolean'
        ? base.packEmbeddings
        : defaultPackEmbeddings

  const embeddingChunkSize = clampInt(
    input?.embeddingChunkSize ?? base?.embeddingChunkSize,
    DEFAULT_EMBEDDING_CHUNK_SIZE,
    1,
    MAX_EMBEDDING_CHUNK_SIZE
  )

  return {
    storageMode,
    collectionModes,
    pageSizeBytes,
    blockRows,
    eventsGcMode,
    eventsRingCapacity,
    eventsMaxEpochs,
    packEmbeddings,
    embeddingChunkSize,
  }
}

export function readStorageConfigFromEnv(env: unknown): StorageModeOptions {
  if (!env || typeof env !== 'object') return {}
  const e = env as Record<string, unknown>
  const out: StorageModeOptions = {}
  if (isStorageMode(e['DATABASE_STORAGE_MODE'])) out.storageMode = e['DATABASE_STORAGE_MODE']
  const cm = parseCollectionModes(e['DATABASE_COLLECTION_MODES'])
  if (cm) out.collectionModes = cm
  if (e['DATABASE_PAGE_SIZE_BYTES'] !== undefined) {
    out.pageSizeBytes = clampInt(
      e['DATABASE_PAGE_SIZE_BYTES'],
      DEFAULT_PAGE_SIZE_BYTES,
      MIN_PAGE_SIZE_BYTES,
      MAX_OLTP_PAGE_SIZE_BYTES
    )
  }
  if (e['DATABASE_BLOCK_ROWS'] !== undefined) {
    out.blockRows = clampInt(e['DATABASE_BLOCK_ROWS'], DEFAULT_BLOCK_ROWS, 1, MAX_BLOCK_ROWS)
  }
  if (isEventsGcMode(e['DATABASE_EVENTS_GC_MODE'])) out.eventsGcMode = e['DATABASE_EVENTS_GC_MODE']
  if (e['DATABASE_EVENTS_RING_CAPACITY'] !== undefined) {
    out.eventsRingCapacity = clampInt(
      e['DATABASE_EVENTS_RING_CAPACITY'],
      DEFAULT_EVENTS_RING_CAPACITY,
      1,
      10_000_000
    )
  }
  if (e['DATABASE_EVENTS_MAX_EPOCHS'] !== undefined) {
    out.eventsMaxEpochs = clampInt(
      e['DATABASE_EVENTS_MAX_EPOCHS'],
      DEFAULT_EVENTS_MAX_EPOCHS,
      1,
      1_000
    )
  }
  const pack = parseBool(e['DATABASE_PACK_EMBEDDINGS'])
  if (pack !== undefined) out.packEmbeddings = pack
  if (e['DATABASE_EMBEDDING_CHUNK_SIZE'] !== undefined) {
    out.embeddingChunkSize = clampInt(
      e['DATABASE_EMBEDDING_CHUNK_SIZE'],
      DEFAULT_EMBEDDING_CHUNK_SIZE,
      1,
      MAX_EMBEDDING_CHUNK_SIZE
    )
  }
  return out
}

export function readStorageConfigFromHeaders(headers: Headers): StorageModeOptions {
  const out: StorageModeOptions = {}
  const mode = headers.get(STORAGE_HEADERS.mode)
  if (isStorageMode(mode)) out.storageMode = mode
  const cm = parseCollectionModes(headers.get(STORAGE_HEADERS.collectionModes))
  if (cm) out.collectionModes = cm
  const ps = headers.get(STORAGE_HEADERS.pageSizeBytes)
  if (ps !== null) {
    out.pageSizeBytes = clampInt(
      ps,
      DEFAULT_PAGE_SIZE_BYTES,
      MIN_PAGE_SIZE_BYTES,
      MAX_OLTP_PAGE_SIZE_BYTES
    )
  }
  const br = headers.get(STORAGE_HEADERS.blockRows)
  if (br !== null) out.blockRows = clampInt(br, DEFAULT_BLOCK_ROWS, 1, MAX_BLOCK_ROWS)
  const gc = headers.get(STORAGE_HEADERS.eventsGcMode)
  if (isEventsGcMode(gc)) out.eventsGcMode = gc
  const cap = headers.get(STORAGE_HEADERS.eventsRingCapacity)
  if (cap !== null) {
    out.eventsRingCapacity = clampInt(cap, DEFAULT_EVENTS_RING_CAPACITY, 1, 10_000_000)
  }
  const epochs = headers.get(STORAGE_HEADERS.eventsMaxEpochs)
  if (epochs !== null) {
    out.eventsMaxEpochs = clampInt(epochs, DEFAULT_EVENTS_MAX_EPOCHS, 1, 1_000)
  }
  const pack = parseBool(headers.get(STORAGE_HEADERS.packEmbeddings))
  if (pack !== undefined) out.packEmbeddings = pack
  const chunk = headers.get(STORAGE_HEADERS.embeddingChunkSize)
  if (chunk !== null) {
    out.embeddingChunkSize = clampInt(chunk, DEFAULT_EMBEDDING_CHUNK_SIZE, 1, MAX_EMBEDDING_CHUNK_SIZE)
  }
  return out
}

export function hasStorageConfigOptions(opts: StorageModeOptions): boolean {
  return Object.keys(opts).length > 0
}

export function storageConfigToHeaders(opts: StorageModeOptions): Record<string, string> {
  const headers: Record<string, string> = {}
  if (opts.storageMode !== undefined) headers[STORAGE_HEADERS.mode] = opts.storageMode
  if (opts.collectionModes !== undefined && Object.keys(opts.collectionModes).length > 0) {
    headers[STORAGE_HEADERS.collectionModes] = JSON.stringify(opts.collectionModes)
  }
  if (opts.pageSizeBytes !== undefined) {
    headers[STORAGE_HEADERS.pageSizeBytes] = String(opts.pageSizeBytes)
  }
  if (opts.blockRows !== undefined) headers[STORAGE_HEADERS.blockRows] = String(opts.blockRows)
  if (opts.eventsGcMode !== undefined) headers[STORAGE_HEADERS.eventsGcMode] = opts.eventsGcMode
  if (opts.eventsRingCapacity !== undefined) {
    headers[STORAGE_HEADERS.eventsRingCapacity] = String(opts.eventsRingCapacity)
  }
  if (opts.eventsMaxEpochs !== undefined) {
    headers[STORAGE_HEADERS.eventsMaxEpochs] = String(opts.eventsMaxEpochs)
  }
  if (opts.packEmbeddings !== undefined) {
    headers[STORAGE_HEADERS.packEmbeddings] = String(opts.packEmbeddings)
  }
  if (opts.embeddingChunkSize !== undefined) {
    headers[STORAGE_HEADERS.embeddingChunkSize] = String(opts.embeddingChunkSize)
  }
  return headers
}

export function modeForType(config: ResolvedStorageConfig, type: string): StorageMode {
  return Object.hasOwn(config.collectionModes, type)
    ? config.collectionModes[type]!
    : config.storageMode
}

export function hasAnyMode(config: ResolvedStorageConfig, mode: StorageMode): boolean {
  if (config.storageMode === mode) return true
  for (const m of Object.values(config.collectionModes)) {
    if (m === mode) return true
  }
  return false
}

// =============================================================================
// Packed Page (`blobr64x`) Helpers
// =============================================================================

export interface PackedRelEntry {
  m: Record<string, unknown> | null
  c: string
}

export interface PackedEntityEntry {
  d: Record<string, unknown>
  c: string
  u: string
  s: number
  /** Forward relationships keyed by relation -> to_id -> metadata/created_at. */
  r?: Record<string, Record<string, PackedRelEntry>>
}

export interface DataPagePayload {
  e: Record<string, PackedEntityEntry>
}

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

export function utf8ByteLength(text: string): number {
  // Fast path: strings shorter than ~half the page limit are usually ASCII; still exact via encoder.
  return textEncoder.encode(text).byteLength
}

export function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
  }
  if (Array.isArray(raw)) return Uint8Array.from(raw as number[])
  return new Uint8Array(0)
}

/**
 * Split a packed page into 1 or more range-split pages whose serialized payload fits within
 * `pageSizeBytes` (unless a single entry alone exceeds the cap).
 *
 * Preserves `existingMinId` on the leftmost page so SQLite does not pay DELETE+INSERT for it.
 */
export function splitPackedPage(
  existingMinId: string,
  entries: Record<string, PackedEntityEntry>,
  pageSizeBytes: number
): Array<{ min_id: string; payload: string; keys: string[] }> {
  const keys = Object.keys(entries).sort()
  if (keys.length === 0) {
    return [{ min_id: existingMinId, payload: '{"e":{}}', keys: [] }]
  }

  const orderedEntries: Record<string, PackedEntityEntry> = {}
  for (const k of keys) orderedEntries[k] = entries[k]!
  const serialized = JSON.stringify({ e: orderedEntries })

  if (keys.length === 1 || utf8ByteLength(serialized) <= pageSizeBytes) {
    return [{ min_id: existingMinId, payload: serialized, keys }]
  }

  // Split near the midpoint by serialized byte length while keeping at least 1 key per side.
  const sizes = keys.map((k) => utf8ByteLength(JSON.stringify(k)) + utf8ByteLength(JSON.stringify(entries[k]!)) + 2)
  const totalSize = sizes.reduce((acc, s) => acc + s, 0)
  const half = totalSize / 2
  let running = 0
  let splitIdx = 1
  for (let i = 0; i < keys.length - 1; i++) {
    running += sizes[i]!
    splitIdx = i + 1
    if (running >= half) break
  }

  const leftEntries: Record<string, PackedEntityEntry> = {}
  for (let i = 0; i < splitIdx; i++) {
    const k = keys[i]!
    leftEntries[k] = entries[k]!
  }
  const rightEntries: Record<string, PackedEntityEntry> = {}
  for (let i = splitIdx; i < keys.length; i++) {
    const k = keys[i]!
    rightEntries[k] = entries[k]!
  }

  const rightMinId = keys[splitIdx]!
  return [
    ...splitPackedPage(existingMinId, leftEntries, pageSizeBytes),
    ...splitPackedPage(rightMinId, rightEntries, pageSizeBytes),
  ]
}

// =============================================================================
// Columnar Block (`_col_blocks`) Helpers
// =============================================================================

export interface ColumnRowInput {
  id: string
  type: string
  data: Record<string, unknown>
  created_at: string
  updated_at: string
  seq: number
  rels?: Record<string, Record<string, PackedRelEntry>> | null
}

export interface ColumnZoneStats {
  minNum?: number
  maxNum?: number
  minStr?: string
  maxStr?: string
  hasNum?: boolean
  hasStr?: boolean
  hasNull?: boolean
  hasTrue?: boolean
  hasFalse?: boolean
  /** Small cardinality exact value set for instant enum skipping (capped at 8). */
  distinct?: Array<string | number | boolean | null>
}

export type BlockZoneMap = Record<string, ColumnZoneStats>

export interface ColumnBlockData {
  ids: string[]
  created_at: string[]
  updated_at: string[]
  seq: number[]
  cols: Record<string, unknown[]>
  /** Per-column sorted row indices where the field was absent (vs explicit null). */
  miss?: Record<string, number[]>
  /** Optional forward relationships aligned by row index. */
  rels?: Array<Record<string, Record<string, PackedRelEntry>> | null>
}

const MAX_DISTINCT_ZONE = 8

function recordZoneValue(stats: ColumnZoneStats, value: unknown, distinctSet: Set<string | number | boolean | null> | null): Set<string | number | boolean | null> | null {
  if (value === undefined || value === null) {
    stats.hasNull = true
    if (distinctSet && distinctSet.size < MAX_DISTINCT_ZONE) distinctSet.add(null)
    else distinctSet = null
    return distinctSet
  }
  if (typeof value === 'boolean') {
    if (value) stats.hasTrue = true
    else stats.hasFalse = true
    if (distinctSet && distinctSet.size < MAX_DISTINCT_ZONE) distinctSet.add(value)
    else distinctSet = null
    return distinctSet
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    stats.hasNum = true
    if (stats.minNum === undefined || value < stats.minNum) stats.minNum = value
    if (stats.maxNum === undefined || value > stats.maxNum) stats.maxNum = value
    if (distinctSet && distinctSet.size < MAX_DISTINCT_ZONE) distinctSet.add(value)
    else distinctSet = null
    return distinctSet
  }
  if (typeof value === 'string') {
    stats.hasStr = true
    if (stats.minStr === undefined || value < stats.minStr) stats.minStr = value
    if (stats.maxStr === undefined || value > stats.maxStr) stats.maxStr = value
    if (distinctSet && distinctSet.size < MAX_DISTINCT_ZONE) distinctSet.add(value)
    else distinctSet = null
    return distinctSet
  }
  // Objects / arrays: disable distinct pruning for this column.
  return null
}

export function buildBlockZoneMap(rows: readonly ColumnRowInput[]): BlockZoneMap {
  const zone: BlockZoneMap = {}
  const distincts = new Map<string, Set<string | number | boolean | null> | null>()

  const push = (field: string, value: unknown) => {
    let stats = zone[field]
    if (!stats) {
      stats = {}
      zone[field] = stats
      distincts.set(field, new Set())
    }
    const prevSet = distincts.get(field) ?? null
    const nextSet = recordZoneValue(stats, value, prevSet)
    distincts.set(field, nextSet)
  }

  // Always track system columns.
  for (const row of rows) {
    push('$id', row.id)
    push('$createdAt', row.created_at)
    push('$updatedAt', row.updated_at)
  }

  // Discover all top-level data fields.
  const allFields = new Set<string>()
  for (const row of rows) {
    if (row.data && typeof row.data === 'object') {
      for (const k of Object.keys(row.data)) {
        if (k !== '$id' && k !== '$createdAt' && k !== '$updatedAt') allFields.add(k)
      }
    }
  }

  for (const field of allFields) {
    for (const row of rows) {
      const val =
        row.data && Object.hasOwn(row.data, field) ? row.data[field] : undefined
      push(field, val)
    }
  }

  for (const [field, set] of distincts.entries()) {
    if (set !== null && set.size <= MAX_DISTINCT_ZONE && zone[field]) {
      zone[field]!.distinct = [...set]
    }
  }

  return zone
}

export function encodeColumnBlock(rows: readonly ColumnRowInput[]): {
  rowCount: number
  zoneMap: string
  columnsBlob: Uint8Array
} {
  const rowCount = rows.length
  const ids: string[] = new Array(rowCount)
  const created_at: string[] = new Array(rowCount)
  const updated_at: string[] = new Array(rowCount)
  const seq: number[] = new Array(rowCount)
  const cols: Record<string, unknown[]> = {}
  const miss: Record<string, number[]> = {}
  let hasAnyRels = false
  const rels: Array<Record<string, Record<string, PackedRelEntry>> | null> = new Array(rowCount)

  const fieldNames = new Set<string>()
  for (let i = 0; i < rowCount; i++) {
    const row = rows[i]!
    ids[i] = row.id
    created_at[i] = row.created_at
    updated_at[i] = row.updated_at
    seq[i] = row.seq
    if (row.rels && Object.keys(row.rels).length > 0) {
      hasAnyRels = true
      rels[i] = row.rels
    } else {
      rels[i] = null
    }
    if (row.data && typeof row.data === 'object') {
      for (const k of Object.keys(row.data)) fieldNames.add(k)
    }
  }

  for (const field of fieldNames) {
    const arr = new Array(rowCount)
    let missingIndices: number[] | undefined
    for (let i = 0; i < rowCount; i++) {
      const data = rows[i]!.data
      if (data && Object.hasOwn(data, field) && data[field] !== undefined) {
        arr[i] = data[field]
      } else {
        arr[i] = null
        if (!missingIndices) missingIndices = []
        missingIndices.push(i)
      }
    }
    cols[field] = arr
    if (missingIndices && missingIndices.length > 0) {
      miss[field] = missingIndices
    }
  }

  const block: ColumnBlockData = { ids, created_at, updated_at, seq, cols }
  if (Object.keys(miss).length > 0) block.miss = miss
  if (hasAnyRels) block.rels = rels

  const zoneMap = JSON.stringify(buildBlockZoneMap(rows))
  const columnsBlob = textEncoder.encode(JSON.stringify(block))
  return { rowCount, zoneMap, columnsBlob }
}

export function decodeColumnBlock(raw: unknown): ColumnBlockData {
  if (typeof raw === 'string') return JSON.parse(raw) as ColumnBlockData
  return JSON.parse(textDecoder.decode(toUint8Array(raw))) as ColumnBlockData
}

export function materializeBlockRows(
  block: ColumnBlockData,
  type: string,
  projection?: readonly string[]
): ColumnRowInput[] {
  const rowCount = block.ids.length
  const selectedCols = projection
    ? projection.filter((f) => Object.hasOwn(block.cols, f))
    : Object.keys(block.cols)

  const missingSets = new Map<string, Set<number>>()
  if (block.miss) {
    for (const f of selectedCols) {
      const arr = block.miss[f]
      if (arr && arr.length > 0) missingSets.set(f, new Set(arr))
    }
  }

  const rows: ColumnRowInput[] = new Array(rowCount)
  for (let i = 0; i < rowCount; i++) {
    const data: Record<string, unknown> = {}
    for (const f of selectedCols) {
      const missSet = missingSets.get(f)
      if (missSet?.has(i)) continue
      data[f] = block.cols[f]![i]
    }
    rows[i] = {
      id: block.ids[i]!,
      type,
      data,
      created_at: block.created_at[i]!,
      updated_at: block.updated_at[i]!,
      seq: block.seq[i]!,
      rels: block.rels ? (block.rels[i] ?? null) : null,
    }
  }
  return rows
}

function statsCanEqualScalar(stats: ColumnZoneStats, wanted: string | number | boolean | null): boolean {
  if (wanted === null) return Boolean(stats.hasNull)
  if (stats.distinct) {
    return stats.distinct.some((d) => d === wanted && typeof d === typeof wanted)
  }
  if (typeof wanted === 'boolean') return wanted ? Boolean(stats.hasTrue) : Boolean(stats.hasFalse)
  if (typeof wanted === 'number') {
    if (!stats.hasNum) return false
    return wanted >= (stats.minNum ?? -Infinity) && wanted <= (stats.maxNum ?? Infinity)
  }
  if (!stats.hasStr) return false
  if (stats.minStr !== undefined && wanted < stats.minStr) return false
  if (stats.maxStr !== undefined && wanted > stats.maxStr) return false
  return true
}

function statsCanCompare(
  stats: ColumnZoneStats,
  op: '$gt' | '$gte' | '$lt' | '$lte',
  value: string | number,
  isSystemCol: boolean
): boolean {
  if (isSystemCol && typeof value === 'number') {
    // System columns are stored as text; SQLite coerces numbers to text for comparisons.
    const text = `${value}${Number.isInteger(value) ? '.0' : ''}`
    if (!stats.hasStr) return false
    if (op === '$gt') return stats.maxStr !== undefined && stats.maxStr > text
    if (op === '$gte') return stats.maxStr !== undefined && stats.maxStr >= text
    if (op === '$lt') return stats.minStr !== undefined && stats.minStr < text
    return stats.minStr !== undefined && stats.minStr <= text
  }

  // Matches sort-order.ts / SQLite type ordering: numbers < strings.
  if (typeof value === 'number') {
    if (stats.hasStr) {
      // Strings are always strictly greater than numbers in SQLite/sortKey ordering.
      if (op === '$gt' || op === '$gte') return true
    }
    if (!stats.hasNum) return false
    if (op === '$gt') return stats.maxNum !== undefined && stats.maxNum > value
    if (op === '$gte') return stats.maxNum !== undefined && stats.maxNum >= value
    if (op === '$lt') return stats.minNum !== undefined && stats.minNum < value
    return stats.minNum !== undefined && stats.minNum <= value
  }

  // String comparison: numbers < strings.
  if (stats.hasNum) {
    if (op === '$lt' || op === '$lte') return true
  }
  if (!stats.hasStr) return false
  if (op === '$gt') return stats.maxStr !== undefined && stats.maxStr > value
  if (op === '$gte') return stats.maxStr !== undefined && stats.maxStr >= value
  if (op === '$lt') return stats.minStr !== undefined && stats.minStr < value
  return stats.minStr !== undefined && stats.minStr <= value
}

/** Sound zone-map predicate check: returns `false` ONLY if no row in the block can match `where`. */
export function canBlockMatchWhere(zoneMapRaw: string | BlockZoneMap, where: unknown): boolean {
  const conditions = readWhere(where)
  if (conditions.length === 0) return true
  const zone: BlockZoneMap = typeof zoneMapRaw === 'string' ? JSON.parse(zoneMapRaw) : zoneMapRaw

  for (const cond of conditions) {
    // Nested field paths are not summarized in top-level zone maps — be conservative.
    if (!cond.field.startsWith('$') && cond.field.includes('.')) continue
    // $type is uniform per block.
    if (cond.field === '$type') continue

    const isSystemCol = cond.field === '$id' || cond.field === '$createdAt' || cond.field === '$updatedAt'
    const stats = zone[cond.field]

    if (!stats) {
      // Field absent in every row of this block (treated as null).
      if (cond.op === '$eq') {
        if (cond.value !== null) return false
      } else if (cond.op === '$in') {
        if (!cond.value.includes(null)) return false
      } else if (cond.op === '$ne' || cond.op === '$nin') {
        return false
      } else {
        return false
      }
      continue
    }

    if (cond.op === '$eq') {
      if (!statsCanEqualScalar(stats, cond.value)) return false
    } else if (cond.op === '$in') {
      if (!cond.value.some((v) => statsCanEqualScalar(stats, v))) return false
    } else if (cond.op === '$ne' || cond.op === '$nin') {
      const hasNonNull = Boolean(stats.hasNum || stats.hasStr || stats.hasTrue || stats.hasFalse)
      if (!hasNonNull) return false
      if (stats.distinct) {
        const excluded = cond.op === '$ne' ? [cond.value] : cond.value
        const anyAllowed = stats.distinct.some(
          (d) =>
            d !== null &&
            !excluded.some((ex) => sortKey(d) === sortKey(ex) && (typeof d === 'boolean') === (typeof ex === 'boolean'))
        )
        if (!anyAllowed) return false
      }
    } else {
      if (!statsCanCompare(stats, cond.op, cond.value, isSystemCol)) return false
    }
  }

  return true
}

export function canBlockContainId(zoneMapRaw: string | BlockZoneMap, id: string): boolean {
  const zone: BlockZoneMap = typeof zoneMapRaw === 'string' ? JSON.parse(zoneMapRaw) : zoneMapRaw
  const stats = zone['$id']
  if (!stats || !stats.hasStr) return false
  if (stats.minStr !== undefined && id < stats.minStr) return false
  if (stats.maxStr !== undefined && id > stats.maxStr) return false
  return true
}

// =============================================================================
// Chunked Embeddings (`_embedding_chunks`) Helpers
// =============================================================================

export interface EmbeddingChunkMetaEntry {
  entity_id: string
  id: string
  model: string
  content_hash: string | null
  created_at: string
  updated_at: string
  source: string | null
}

export function packVectorsFloat32(vectors: readonly (readonly number[] | Float32Array)[], dims: number): Uint8Array {
  const flat = new Float32Array(vectors.length * dims)
  for (let i = 0; i < vectors.length; i++) {
    const vec = vectors[i]!
    const offset = i * dims
    for (let j = 0; j < dims; j++) {
      flat[offset + j] = vec[j] ?? 0
    }
  }
  return new Uint8Array(flat.buffer, flat.byteOffset, flat.byteLength)
}

export function readVectorFromChunk(raw: unknown, slot: number, dims: number): number[] {
  const bytes = toUint8Array(raw)
  const byteOffset = slot * dims * 4
  const out = new Array<number>(dims)
  if ((bytes.byteOffset + byteOffset) % 4 === 0) {
    const view = new Float32Array(bytes.buffer, bytes.byteOffset + byteOffset, dims)
    for (let i = 0; i < dims; i++) out[i] = view[i]!
  } else {
    const dv = new DataView(bytes.buffer, bytes.byteOffset + byteOffset, dims * 4)
    for (let i = 0; i < dims; i++) out[i] = dv.getFloat32(i * 4, true)
  }
  return out
}

/** Zero-allocation cosine similarity directly over a packed Float32Array chunk BLOB. */
export function cosineSimilarityChunkSlot(
  query: readonly number[],
  raw: unknown,
  slot: number,
  dims: number
): number {
  if (query.length !== dims) {
    throw new Error(`Vector dimensions must match: ${query.length} vs ${dims}`)
  }
  const bytes = toUint8Array(raw)
  const byteOffset = slot * dims * 4
  let dot = 0
  let normA = 0
  let normB = 0

  if ((bytes.byteOffset + byteOffset) % 4 === 0) {
    const view = new Float32Array(bytes.buffer, bytes.byteOffset + byteOffset, dims)
    for (let i = 0; i < dims; i++) {
      const a = query[i]!
      const b = view[i]!
      dot += a * b
      normA += a * a
      normB += b * b
    }
  } else {
    const dv = new DataView(bytes.buffer, bytes.byteOffset + byteOffset, dims * 4)
    for (let i = 0; i < dims; i++) {
      const a = query[i]!
      const b = dv.getFloat32(i * 4, true)
      dot += a * b
      normA += a * a
      normB += b * b
    }
  }

  const mag = Math.sqrt(normA) * Math.sqrt(normB)
  if (mag === 0) return 0
  return Math.max(0, Math.min(1, (dot / mag + 1) / 2))
}

export function writeSlotIntoChunk(
  raw: unknown,
  currentCount: number,
  slot: number,
  dims: number,
  vec: readonly number[] | Float32Array
): Uint8Array {
  const existing = toUint8Array(raw)
  const newCount = Math.max(currentCount, slot + 1)
  const neededBytes = newCount * dims * 4
  const out = new Uint8Array(neededBytes)
  if (existing.byteLength > 0) {
    out.set(existing.subarray(0, Math.min(existing.byteLength, neededBytes)))
  }
  const offset = slot * dims * 4
  const dv = new DataView(out.buffer, offset, dims * 4)
  for (let i = 0; i < dims; i++) {
    dv.setFloat32(i * 4, vec[i] ?? 0, true)
  }
  return out
}

export function removeSlotFromChunk(
  raw: unknown,
  currentCount: number,
  slot: number,
  dims: number
): Uint8Array {
  const existing = toUint8Array(raw)
  const stride = dims * 4
  if (currentCount <= 1) return new Uint8Array(0)
  const out = new Uint8Array((currentCount - 1) * stride)
  if (slot > 0) {
    out.set(existing.subarray(0, slot * stride), 0)
  }
  if (slot < currentCount - 1) {
    out.set(existing.subarray((slot + 1) * stride, currentCount * stride), slot * stride)
  }
  return out
}

// =============================================================================
// Event Pattern & Epoch Table Helpers
// =============================================================================

export function eventMatchesPattern(event: string, pattern: string): boolean {
  if (pattern.startsWith('*.')) return event.endsWith(pattern.slice(1))
  if (pattern.endsWith('.*')) return event.startsWith(pattern.slice(0, -1))
  return event === pattern
}

export function epochTableName(epoch: number): string {
  if (!Number.isSafeInteger(epoch) || epoch < 0) {
    throw new Error(`Invalid epoch index: ${String(epoch)}`)
  }
  return `_events_e${epoch}`
}
