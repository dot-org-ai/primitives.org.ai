/**
 * Low-level storage layout helpers for NS (Durable Object SQLite).
 *
 * Pure, dependency-free codecs and paging primitives that work identically in
 * Cloudflare Workers (`workerd`), Node.js (`node:sqlite`), and mock SQL adapters.
 */

export type NSStorageMode = 'row' | 'packed' | 'columnar'
export type ActionGcMode = 'table' | 'ring' | 'epoch-drop'

export type ActionColumn =
  | 'id'
  | 'verb'
  | 'subject'
  | 'object'
  | 'status'
  | 'createdAt'
  | 'completedAt'
  | 'data'

export interface NSOptions {
  /**
   * Physical SQLite storage layout mode.
   *
   * Default: `'row'` (backwards-compatible for 1.x callers).
   *
   * Recommended intelligent defaults per workload:
   * - `'row'`: Hot contended single-record OLTP (locks, balances, counters, frequent point updates).
   * - `'packed'`: General / bulk OLTP (range-split 16–64 KB JSONB/JSON pages per noun; cuts batch
   *   writes significantly while keeping point lookups ≤ 64 KB).
   * - `'columnar'`: Append-heavy `actions` / event logs and filtered/projected scans (zone-mapped
   *   column-shredded blocks; cuts append writes by ~`blockRows`× and prunes non-matching blocks).
   */
  storageMode?: NSStorageMode
  /**
   * Target page size in bytes for `'packed'` mode.
   * Default: `32768` (32 KB). Clamped to `[4096, 65536]` to uphold OLTP point-lookup ≤ 64 KB.
   */
  pageSizeBytes?: number
  /** Target number of rows per columnar block in `'columnar'` mode. Default: `256`. */
  blockRows?: number
  /**
   * Garbage-collection strategy for `actions`:
   * - `'table'`: Standard row table (default; `DELETE` bills `1 + N_idx` rows).
   * - `'ring'`: Fixed-capacity circular buffer via `REPLACE INTO` (1 billed write, 0 delete).
   * - `'epoch-drop'`: Epoch-partitioned tables retired with `DROP TABLE` (0 billed GC rows).
   */
  actionGcMode?: ActionGcMode
  /** Slot capacity when `actionGcMode` is `'ring'`. Default: `4096`. */
  actionRingCapacity?: number
  /** Rows per epoch before rotation when `actionGcMode` is `'epoch-drop'`. Default: `4096`. */
  actionEpochRows?: number
  /**
   * Opt-in: also store `things` in columnar blocks when `storageMode` is `'columnar'`.
   * Default: `false` (`things` stays in lean `'row'` mode so OLTP point reads stay ≤ 64 KB).
   */
  columnarThings?: boolean
}

export interface ActionScanOptions {
  verb?: string | undefined
  subject?: string | undefined
  object?: string | undefined
  status?: string | string[] | undefined
  createdAfter?: number | undefined
  createdBefore?: number | undefined
  columns?: ActionColumn[] | undefined
  limit?: number | undefined
  offset?: number | undefined
}

export const DEFAULT_PAGE_SIZE_BYTES = 32_768
export const MIN_PAGE_SIZE_BYTES = 4_096
export const MAX_PAGE_SIZE_BYTES = 65_536
export const DEFAULT_BLOCK_ROWS = 256
export const DEFAULT_ACTION_RING_CAPACITY = 4_096
export const DEFAULT_ACTION_EPOCH_ROWS = 4_096

export function clampPageSize(value?: number): number {
  const n = value ?? DEFAULT_PAGE_SIZE_BYTES
  if (!Number.isFinite(n)) return DEFAULT_PAGE_SIZE_BYTES
  return Math.min(MAX_PAGE_SIZE_BYTES, Math.max(MIN_PAGE_SIZE_BYTES, Math.floor(n)))
}

export function clampBlockRows(value?: number): number {
  const n = value ?? DEFAULT_BLOCK_ROWS
  if (!Number.isFinite(n) || n < 1) return DEFAULT_BLOCK_ROWS
  return Math.max(1, Math.min(4096, Math.floor(n)))
}

// ==================== UTF-8 / Binary Ordering ====================

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function utf8ByteLength(text: string): number {
  // Fast path: ASCII strings have byteLength === length
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) >= 0x80) return encoder.encode(text).byteLength
  }
  return text.length
}

/**
 * Compare two strings in SQLite BINARY (UTF-8 byte) order.
 * Identical to JS `<` / `>` for ASCII and BMP strings outside U+E000..U+FFFF vs astral chars.
 */
export function compareBinaryText(a: string, b: string): number {
  if (a === b) return 0
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i++) {
    const ca = a.charCodeAt(i)
    const cb = b.charCodeAt(i)
    if (ca === cb) continue
    if (ca < 0xd800 && cb < 0xd800) return ca < cb ? -1 : 1
    // Fall back to full code-point comparison when surrogates are involved
    const cpa = a.codePointAt(i)!
    const cpb = b.codePointAt(i)!
    return cpa < cpb ? -1 : cpa > cpb ? 1 : 0
  }
  return a.length < b.length ? -1 : 1
}

// ==================== Packed Page Helpers ====================

/** Compact tuple representation stored inside `_thing_pages`. */
export type PackedThingEntry = [
  id: string,
  seq: number,
  createdAt: number,
  updatedAt: number,
  data: unknown,
]

/** Binary search for the largest page `min_id <= id` (or index 0 if `id < dir[0]`). */
export function findPageIndex(dir: readonly string[], id: string): number {
  if (dir.length === 0) return -1
  let lo = 0
  let hi = dir.length - 1
  let ans = 0
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const cmp = compareBinaryText(dir[mid]!, id)
    if (cmp <= 0) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}

/** Binary search for `id` inside a sorted `PackedThingEntry[]`. Returns index or `-1`. */
export function findEntryIndex(entries: readonly PackedThingEntry[], id: string): number {
  let lo = 0
  let hi = entries.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const cmp = compareBinaryText(entries[mid]![0], id)
    if (cmp === 0) return mid
    if (cmp < 0) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}

/** Insertion point for `id` inside a sorted `PackedThingEntry[]`. */
export function lowerBoundEntry(entries: readonly PackedThingEntry[], id: string): number {
  let lo = 0
  let hi = entries.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (compareBinaryText(entries[mid]![0], id) < 0) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Split a sorted list of packed entries into pages targeting `pageSizeBytes`.
 * Single entries larger than `pageSizeBytes` are isolated in their own 1-entry page
 * so large values never inflate neighboring OLTP point reads.
 */
export function splitPackedEntries(
  entries: PackedThingEntry[],
  pageSizeBytes: number
): PackedThingEntry[][] {
  if (entries.length === 0) return []
  const whole = JSON.stringify(entries)
  if (entries.length === 1 || utf8ByteLength(whole) <= pageSizeBytes) {
    return [entries]
  }
  const chunks: PackedThingEntry[][] = []
  let current: PackedThingEntry[] = []
  let currentBytes = 2 // '[' + ']'

  for (const entry of entries) {
    const encoded = JSON.stringify(entry)
    const entryBytes = utf8ByteLength(encoded) + (current.length > 0 ? 1 : 0)
    if (current.length > 0 && currentBytes + entryBytes > pageSizeBytes) {
      chunks.push(current)
      current = []
      currentBytes = 2
    }
    current.push(entry)
    currentBytes += entryBytes
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

// ==================== Binary Framed Columnar Codec (CLM1) ====================

const CLM_MAGIC_0 = 0x43 // 'C'
const CLM_MAGIC_1 = 0x4c // 'L'
const CLM_MAGIC_2 = 0x4d // 'M'
const CLM_MAGIC_3 = 0x31 // '1'

export const ACTION_COLUMNS: readonly ActionColumn[] = [
  'id',
  'verb',
  'subject',
  'object',
  'status',
  'createdAt',
  'completedAt',
  'data',
] as const

const ACTION_COL_INDEX: Record<ActionColumn, number> = {
  id: 0,
  verb: 1,
  subject: 2,
  object: 3,
  status: 4,
  createdAt: 5,
  completedAt: 6,
  data: 7,
}

export interface ActionColumnarBlock {
  id: string[]
  verb: string[]
  subject: (string | null)[]
  object: (string | null)[]
  status: string[]
  createdAt: number[]
  completedAt: (number | null)[]
  data: (string | null)[]
}

export interface ActionZoneMap {
  verb: [string, string] | null
  subject: [string, string] | null
  object: [string, string] | null
  status: [string, string] | null
  createdAt: [number, number] | null
}

function updateStrRange(
  range: [string, string] | null,
  val: string | null | undefined
): [string, string] | null {
  if (val == null) return range
  if (range === null) return [val, val]
  if (val < range[0]) range[0] = val
  if (val > range[1]) range[1] = val
  return range
}

function updateNumRange(
  range: [number, number] | null,
  val: number | null | undefined
): [number, number] | null {
  if (val == null) return range
  if (range === null) return [val, val]
  if (val < range[0]) range[0] = val
  if (val > range[1]) range[1] = val
  return range
}

export function computeActionZoneMap(block: ActionColumnarBlock): ActionZoneMap {
  let verb: [string, string] | null = null
  let subject: [string, string] | null = null
  let object: [string, string] | null = null
  let status: [string, string] | null = null
  let createdAt: [number, number] | null = null
  const n = block.id.length
  for (let i = 0; i < n; i++) {
    verb = updateStrRange(verb, block.verb[i])
    subject = updateStrRange(subject, block.subject[i])
    object = updateStrRange(object, block.object[i])
    status = updateStrRange(status, block.status[i])
    createdAt = updateNumRange(createdAt, block.createdAt[i])
  }
  return { verb, subject, object, status, createdAt }
}

export function actionZoneMapMatches(
  zm: ActionZoneMap,
  filter: {
    verb?: string | undefined
    subject?: string | undefined
    object?: string | undefined
    statuses?: string[] | undefined
    createdAfter?: number | undefined
    createdBefore?: number | undefined
  }
): boolean {
  if (filter.verb !== undefined) {
    if (!zm.verb || filter.verb < zm.verb[0] || filter.verb > zm.verb[1]) return false
  }
  if (filter.subject !== undefined) {
    if (!zm.subject || filter.subject < zm.subject[0] || filter.subject > zm.subject[1]) return false
  }
  if (filter.object !== undefined) {
    if (!zm.object || filter.object < zm.object[0] || filter.object > zm.object[1]) return false
  }
  if (filter.statuses !== undefined && filter.statuses.length > 0) {
    if (!zm.status) return false
    let any = false
    for (const s of filter.statuses) {
      if (s >= zm.status[0] && s <= zm.status[1]) {
        any = true
        break
      }
    }
    if (!any) return false
  }
  if (filter.createdAfter !== undefined) {
    if (!zm.createdAt || zm.createdAt[1] < filter.createdAfter) return false
  }
  if (filter.createdBefore !== undefined) {
    if (!zm.createdAt || zm.createdAt[0] > filter.createdBefore) return false
  }
  return true
}

/**
 * Encode an array of column JSON values into a framed binary envelope:
 *   [4B "CLM1"][1B colCount][colCount * (4B offset LE, 4B length LE)][UTF-8 JSON arrays...]
 */
export function encodeColumnFrame(columns: readonly unknown[][]): Uint8Array {
  const colCount = columns.length
  const encoded: Uint8Array[] = new Array(colCount)
  let dataBytes = 0
  for (let i = 0; i < colCount; i++) {
    const bytes = encoder.encode(JSON.stringify(columns[i]))
    encoded[i] = bytes
    dataBytes += bytes.byteLength
  }
  const headerBytes = 5 + colCount * 8
  const out = new Uint8Array(headerBytes + dataBytes)
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  out[0] = CLM_MAGIC_0
  out[1] = CLM_MAGIC_1
  out[2] = CLM_MAGIC_2
  out[3] = CLM_MAGIC_3
  out[4] = colCount
  let offset = 0
  for (let i = 0; i < colCount; i++) {
    const bytes = encoded[i]!
    view.setUint32(5 + i * 8, offset, true)
    view.setUint32(5 + i * 8 + 4, bytes.byteLength, true)
    out.set(bytes, headerBytes + offset)
    offset += bytes.byteLength
  }
  return out
}

function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  if (ArrayBuffer.isView(raw)) return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
  throw new Error('Expected binary columnar blob')
}

/**
 * Decode ONLY the specified column indices from a CLM1 binary frame.
 * Unrequested columns are never UTF-8 decoded or JSON parsed.
 */
export function decodeColumnFrame(
  raw: unknown,
  columnIndices: readonly number[]
): Map<number, unknown[]> {
  if (typeof raw === 'string') {
    const all = JSON.parse(raw) as unknown[][]
    const result = new Map<number, unknown[]>()
    for (const idx of columnIndices) {
      result.set(idx, all[idx] ?? [])
    }
    return result
  }
  const buf = toUint8Array(raw)
  if (
    buf.byteLength < 5 ||
    buf[0] !== CLM_MAGIC_0 ||
    buf[1] !== CLM_MAGIC_1 ||
    buf[2] !== CLM_MAGIC_2 ||
    buf[3] !== CLM_MAGIC_3
  ) {
    throw new Error('Corrupt CLM1 columnar block header')
  }
  const colCount = buf[4]!
  const headerBytes = 5 + colCount * 8
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const result = new Map<number, unknown[]>()
  for (const idx of columnIndices) {
    if (idx < 0 || idx >= colCount) continue
    const offset = view.getUint32(5 + idx * 8, true)
    const length = view.getUint32(5 + idx * 8 + 4, true)
    const slice = buf.subarray(headerBytes + offset, headerBytes + offset + length)
    result.set(idx, JSON.parse(decoder.decode(slice)) as unknown[])
  }
  return result
}

export function encodeActionBlock(block: ActionColumnarBlock): Uint8Array {
  return encodeColumnFrame([
    block.id,
    block.verb,
    block.subject,
    block.object,
    block.status,
    block.createdAt,
    block.completedAt,
    block.data,
  ])
}

export function decodeActionColumns(
  raw: unknown,
  columns: readonly ActionColumn[] = ACTION_COLUMNS
): Partial<ActionColumnarBlock> {
  const indices = columns.map((c) => ACTION_COL_INDEX[c])
  const decoded = decodeColumnFrame(raw, indices)
  const out: Partial<ActionColumnarBlock> = {}
  for (const col of columns) {
    const arr = decoded.get(ACTION_COL_INDEX[col])
    if (arr !== undefined) {
      ;(out as Record<string, unknown>)[col] = arr
    }
  }
  return out
}

export function emptyActionBlock(): ActionColumnarBlock {
  return {
    id: [],
    verb: [],
    subject: [],
    object: [],
    status: [],
    createdAt: [],
    completedAt: [],
    data: [],
  }
}

// ==================== Columnar Things (Opt-in) ====================

export interface ThingColumnarBlock {
  id: string[]
  seq: number[]
  createdAt: number[]
  updatedAt: number[]
  data: string[]
}

export interface ThingZoneMap {
  id: [string, string] | null
  seq: [number, number] | null
  createdAt: [number, number] | null
  updatedAt: [number, number] | null
}

export function emptyThingBlock(): ThingColumnarBlock {
  return { id: [], seq: [], createdAt: [], updatedAt: [], data: [] }
}

export function computeThingZoneMap(block: ThingColumnarBlock): ThingZoneMap {
  let id: [string, string] | null = null
  let seq: [number, number] | null = null
  let createdAt: [number, number] | null = null
  let updatedAt: [number, number] | null = null
  for (let i = 0; i < block.id.length; i++) {
    id = updateStrRange(id, block.id[i])
    seq = updateNumRange(seq, block.seq[i])
    createdAt = updateNumRange(createdAt, block.createdAt[i])
    updatedAt = updateNumRange(updatedAt, block.updatedAt[i])
  }
  return { id, seq, createdAt, updatedAt }
}

export function encodeThingBlock(block: ThingColumnarBlock): Uint8Array {
  return encodeColumnFrame([block.id, block.seq, block.createdAt, block.updatedAt, block.data])
}

export function decodeThingColumns(
  raw: unknown,
  indices: readonly number[] = [0, 1, 2, 3, 4]
): Partial<ThingColumnarBlock> {
  const decoded = decodeColumnFrame(raw, indices)
  const out: Partial<ThingColumnarBlock> = {}
  if (decoded.has(0)) out.id = decoded.get(0) as string[]
  if (decoded.has(1)) out.seq = decoded.get(1) as number[]
  if (decoded.has(2)) out.createdAt = decoded.get(2) as number[]
  if (decoded.has(3)) out.updatedAt = decoded.get(3) as number[]
  if (decoded.has(4)) out.data = decoded.get(4) as string[]
  return out
}
