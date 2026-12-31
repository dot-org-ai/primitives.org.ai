/**
 * Storage mode unit & parity tests for ns-storage helpers and NS modes.
 * Runs cleanly inside Cloudflare vitest-pool-workers (workerd).
 * Real SQLite DO parity tests live in test/storage-modes.integration.ts.
 */

import { describe, it, expect } from 'vitest'
import {
  clampPageSize,
  clampBlockRows,
  compareBinaryText,
  findPageIndex,
  findEntryIndex,
  lowerBoundEntry,
  splitPackedEntries,
  computeActionZoneMap,
  actionZoneMapMatches,
  encodeActionBlock,
  decodeActionColumns,
  encodeThingBlock,
  decodeThingColumns,
  computeThingZoneMap,
  type PackedThingEntry,
  type ActionColumnarBlock,
  type ThingColumnarBlock,
} from '../src/ns-storage.js'

describe('ns-storage: paging and clamping guardrails', () => {
  it('clamps pageSizeBytes to [4096, 65536] (OLTP point-lookup guardrail)', () => {
    expect(clampPageSize(undefined)).toBe(32_768)
    expect(clampPageSize(512)).toBe(4_096)
    expect(clampPageSize(16_384)).toBe(16_384)
    expect(clampPageSize(1_048_576)).toBe(65_536) // never dense-pack OLTP to 1 MiB
    expect(clampPageSize(Number.NaN)).toBe(32_768)
  })

  it('clamps blockRows to [1, 4096] with default 256', () => {
    expect(clampBlockRows(undefined)).toBe(256)
    expect(clampBlockRows(0)).toBe(256)
    expect(clampBlockRows(64)).toBe(64)
    expect(clampBlockRows(10_000)).toBe(4_096)
  })

  it('compares ASCII and Unicode strings in SQLite BINARY (UTF-8) order', () => {
    expect(compareBinaryText('a', 'b')).toBe(-1)
    expect(compareBinaryText('b', 'a')).toBe(1)
    expect(compareBinaryText('same', 'same')).toBe(0)
    expect(compareBinaryText('', 'a')).toBe(-1)
    // U+E000 (0xEE 0x80 0x80) < U+1F600 (0xF0 0x9F 0x98 0x80) in UTF-8,
    // even though UTF-16 surrogate 0xD83D < 0xE000!
    expect(compareBinaryText('\uE000', '\u{1F600}')).toBe(-1)
    expect(compareBinaryText('\u{1F600}', '\uE000')).toBe(1)
  })

  it('finds page and entry positions via binary search', () => {
    const dir = ['', 'd', 'm', 't']
    expect(findPageIndex([], 'a')).toBe(-1)
    expect(findPageIndex(dir, 'a')).toBe(0)
    expect(findPageIndex(dir, 'd')).toBe(1)
    expect(findPageIndex(dir, 'f')).toBe(1)
    expect(findPageIndex(dir, 'z')).toBe(3)

    const entries: PackedThingEntry[] = [
      ['a', 1, 100, 100, { v: 1 }],
      ['c', 2, 100, 100, { v: 2 }],
      ['e', 3, 100, 100, { v: 3 }],
    ]
    expect(findEntryIndex(entries, 'a')).toBe(0)
    expect(findEntryIndex(entries, 'c')).toBe(1)
    expect(findEntryIndex(entries, 'e')).toBe(2)
    expect(findEntryIndex(entries, 'b')).toBe(-1)
    expect(lowerBoundEntry(entries, 'b')).toBe(1)
    expect(lowerBoundEntry(entries, 'z')).toBe(3)
  })

  it('splits packed pages at pageSizeBytes and isolates oversized single entries', () => {
    const entries: PackedThingEntry[] = []
    for (let i = 0; i < 40; i++) {
      entries.push([`id-${String(i).padStart(3, '0')}`, i + 1, 1000, 1000, { pad: 'x'.repeat(250) }])
    }
    const chunks = splitPackedEntries(entries, 4096)
    expect(chunks.length).toBeGreaterThan(2)
    for (const c of chunks) {
      expect(new TextEncoder().encode(JSON.stringify(c)).byteLength).toBeLessThanOrEqual(4096)
    }
    // Round-trip preserves order and all entries
    expect(chunks.flat()).toEqual(entries)

    // Oversized single entry stays isolated on its own page
    const mixed: PackedThingEntry[] = [
      ['a', 1, 1, 1, { small: true }],
      ['b', 2, 1, 1, { huge: 'y'.repeat(10_000) }],
      ['c', 3, 1, 1, { small: true }],
    ]
    const mixedChunks = splitPackedEntries(mixed, 4096)
    expect(mixedChunks).toHaveLength(3)
    expect(mixedChunks[0]).toHaveLength(1)
    expect(mixedChunks[1]).toHaveLength(1)
    expect(mixedChunks[2]).toHaveLength(1)
  })
})

describe('ns-storage: CLM1 binary columnar codec & zone maps', () => {
  const sampleBlock: ActionColumnarBlock = {
    id: ['a1', 'a2', 'a3'],
    verb: ['created', 'liked', 'published'],
    subject: ['u1', 'u2', 'u3'],
    object: ['p1', 'p2', 'p3'],
    status: ['completed', 'completed', 'pending'],
    createdAt: [1000, 2000, 3000],
    completedAt: [1001, 2001, null],
    data: [JSON.stringify({ big: 'payload-1' }), JSON.stringify({ big: 'payload-2' }), null],
  }

  it('encodes and selectively decodes ONLY requested action columns', () => {
    const blob = encodeActionBlock(sampleBlock)
    expect(blob[0]).toBe(0x43) // 'C'
    expect(blob[1]).toBe(0x4c) // 'L'
    expect(blob[2]).toBe(0x4d) // 'M'
    expect(blob[3]).toBe(0x31) // '1'

    const partial = decodeActionColumns(blob, ['verb', 'status'])
    expect(partial.verb).toEqual(['created', 'liked', 'published'])
    expect(partial.status).toEqual(['completed', 'completed', 'pending'])
    // Unrequested columns MUST be absent (never decoded)
    expect(partial.data).toBeUndefined()
    expect(partial.subject).toBeUndefined()
    expect(partial.id).toBeUndefined()

    const full = decodeActionColumns(blob)
    expect(full).toEqual(sampleBlock)
  })

  it('computes accurate zone maps and prunes non-matching blocks', () => {
    const zm = computeActionZoneMap(sampleBlock)
    expect(zm.verb).toEqual(['created', 'published'])
    expect(zm.subject).toEqual(['u1', 'u3'])
    expect(zm.object).toEqual(['p1', 'p3'])
    expect(zm.status).toEqual(['completed', 'pending'])
    expect(zm.createdAt).toEqual([1000, 3000])

    expect(actionZoneMapMatches(zm, { verb: 'liked' })).toBe(true)
    expect(actionZoneMapMatches(zm, { verb: 'archived' })).toBe(false)
    expect(actionZoneMapMatches(zm, { verb: 'z_after' })).toBe(false)
    expect(actionZoneMapMatches(zm, { subject: 'u2' })).toBe(true)
    expect(actionZoneMapMatches(zm, { subject: 'u9' })).toBe(false)
    expect(actionZoneMapMatches(zm, { object: 'p0' })).toBe(false)
    expect(actionZoneMapMatches(zm, { statuses: ['failed'] })).toBe(true) // 'failed' in ['completed', 'pending']
    expect(actionZoneMapMatches(zm, { statuses: ['active'] })).toBe(false)
    expect(actionZoneMapMatches(zm, { createdAfter: 2500 })).toBe(true)
    expect(actionZoneMapMatches(zm, { createdAfter: 3500 })).toBe(false)
    expect(actionZoneMapMatches(zm, { createdBefore: 500 })).toBe(false)
  })

  it('supports JSON string fallback frame decoding for mock SQL adapters', () => {
    const jsonFallback = JSON.stringify([
      sampleBlock.id,
      sampleBlock.verb,
      sampleBlock.subject,
      sampleBlock.object,
      sampleBlock.status,
      sampleBlock.createdAt,
      sampleBlock.completedAt,
      sampleBlock.data,
    ])
    const partial = decodeActionColumns(jsonFallback, ['verb', 'createdAt'])
    expect(partial.verb).toEqual(sampleBlock.verb)
    expect(partial.createdAt).toEqual(sampleBlock.createdAt)
    expect(partial.data).toBeUndefined()
  })

  it('encodes and selectively decodes columnar thing blocks', () => {
    const tBlock: ThingColumnarBlock = {
      id: ['t1', 't2'],
      seq: [10, 20],
      createdAt: [100, 200],
      updatedAt: [150, 250],
      data: ['{"a":1}', '{"a":2}'],
    }
    const zm = computeThingZoneMap(tBlock)
    expect(zm).toEqual({
      id: ['t1', 't2'],
      seq: [10, 20],
      createdAt: [100, 200],
      updatedAt: [150, 250],
    })
    const blob = encodeThingBlock(tBlock)
    const idsOnly = decodeThingColumns(blob, [0])
    expect(idsOnly.id).toEqual(['t1', 't2'])
    expect(idsOnly.data).toBeUndefined()
  })
})
