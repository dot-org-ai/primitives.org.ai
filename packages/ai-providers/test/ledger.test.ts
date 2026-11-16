/**
 * The shared spend ledger and response cache: one ceiling and one report across
 * embedding, judge and generation calls. Offline; nothing is called but stubs.
 */

import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createSpendLedger,
  cachedCall,
  MemoryResponseCache,
  JsonlResponseCache,
  SpendLedgerExceeded,
  ReplayMiss,
  staleEntries,
  jsonlSpendLog,
  responseCacheKey,
} from '../src/ledger.js'

const usage = (costUsd: number) => ({ inputTokens: 100, outputTokens: 10, costUsd })

describe('createSpendLedger', () => {
  it('refuses a call whose estimate would pass the ceiling, before it is made', () => {
    const ledger = createSpendLedger({ maxUsd: 0.01 })
    ledger.reserve('judge', 'm', 0.006)
    ledger.record({ kind: 'judge', model: 'm', ...usage(0.006) })
    expect(() => ledger.reserve('judge', 'm', 0.005)).toThrow(SpendLedgerExceeded)
    const r = ledger.report()
    expect(r.usd).toBeCloseTo(0.006)
    expect(r.refused).toBe(1)
    expect(r.stopped).toBe(true)
    expect(r.byKind['judge']).toMatchObject({ calls: 1, refused: 1, inputTokens: 100 })
  })

  it('reports per kind and per model; cached answers are free and counted', () => {
    const ledger = createSpendLedger({ maxUsd: 1 })
    ledger.record({ kind: 'embedding', model: 'e', ...usage(0.001) })
    ledger.record({ kind: 'generate', model: 'g', ...usage(0.01) })
    ledger.record({ kind: 'generate', model: 'g', ...usage(0), cached: true })
    const r = ledger.report()
    expect(r.calls).toBe(2)
    expect(r.cachedAnswers).toBe(1)
    expect(r.byModel['g']).toMatchObject({ calls: 1, cachedAnswers: 1 })
    expect(r.byKind['embedding']!.usd).toBeCloseTo(0.001)
    expect(ledger.formatReport()).toMatch(/generate/)
  })

  it('appends every entry to the spend log before anything else sees it', () => {
    const lines: string[] = []
    const ledger = createSpendLedger({ maxUsd: 1, log: (e) => lines.push(JSON.stringify(e)) })
    ledger.record({ kind: 'judge', model: 'm', ...usage(0.002), label: 'Noun:charge' })
    expect(JSON.parse(lines[0]!)).toMatchObject({
      kind: 'judge',
      label: 'Noun:charge',
      costUsd: 0.002,
    })
  })
})

describe('cachedCall', () => {
  it('pays once, then serves the cache for free', async () => {
    const ledger = createSpendLedger({ maxUsd: 1 })
    const cache = new MemoryResponseCache<{ v: number }>()
    let calls = 0
    const run = () =>
      cachedCall({
        ledger,
        cache,
        kind: 'generate',
        model: 'g',
        key: 'k1',
        estimateUsd: 0.01,
        call: async () => ({ value: { v: ++calls }, usage: usage(0.008) }),
      })
    const a = await run()
    const b = await run()
    expect(a).toEqual({ value: { v: 1 }, cached: false })
    expect(b).toEqual({ value: { v: 1 }, cached: true })
    expect(calls).toBe(1)
    expect(ledger.report()).toMatchObject({ calls: 1, cachedAnswers: 1 })
  })

  it('in replay mode a miss is refused and counted with its estimate; nothing is called', async () => {
    const ledger = createSpendLedger({ maxUsd: 1, replay: true })
    const cache = new MemoryResponseCache<number>()
    await cache.set('hit', 7)
    let called = false
    const call = async () => {
      called = true
      return { value: 1, usage: usage(0) }
    }
    expect(
      await cachedCall({
        ledger,
        cache,
        kind: 'judge',
        model: 'm',
        key: 'hit',
        estimateUsd: 0.5,
        call,
      })
    ).toEqual({ value: 7, cached: true })
    await expect(
      cachedCall({ ledger, cache, kind: 'judge', model: 'm', key: 'miss', estimateUsd: 0.25, call })
    ).rejects.toBeInstanceOf(ReplayMiss)
    expect(called).toBe(false)
    expect(ledger.report()).toMatchObject({ replay: true, misses: 1, missEstimateUsd: 0.25 })
  })

  it('records the upstream inputs an answer rests on and reports entries whose upstream changed', async () => {
    const ledger = createSpendLedger({ maxUsd: 1 })
    const cache = new MemoryResponseCache<string>()
    await cachedCall({
      ledger,
      cache,
      kind: 'judge',
      model: 'm',
      key: 'a',
      upstream: { verbs: 'v1' },
      call: async () => ({ value: 'x', usage: usage(0) }),
    })
    await cachedCall({
      ledger,
      cache,
      kind: 'judge',
      model: 'm',
      key: 'b',
      upstream: { verbs: 'v2' },
      call: async () => ({ value: 'y', usage: usage(0) }),
    })
    expect(await staleEntries(cache, { verbs: 'v2' })).toEqual([
      { key: 'a', changed: { verbs: { recorded: 'v1', current: 'v2' } } },
    ])
  })
})

describe('JsonlResponseCache and jsonlSpendLog (node)', () => {
  it('survives a restart and skips a torn last line', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ledger-'))
    const file = join(dir, 'cache.jsonl')
    const a = new JsonlResponseCache<{ n: number }>(file)
    await a.set('k', { n: 1 }, { upstream: { u: '1' } })
    const { appendFileSync } = await import('node:fs')
    appendFileSync(file, '{"key":"torn","val')
    const b = new JsonlResponseCache<{ n: number }>(file)
    expect(await b.get('k')).toEqual({ n: 1 })
    expect(await b.get('torn')).toBeUndefined()
    expect([...(await b.entries())].map((e) => e.key)).toEqual(['k'])
  })

  it('writes one JSON line per spend entry', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ledger-'))
    const file = join(dir, 'spend.jsonl')
    const log = jsonlSpendLog(file)
    const ledger = createSpendLedger({ maxUsd: 1, log: log.append })
    ledger.record({ kind: 'embedding', model: 'e', ...usage(0.001) })
    await log.flush()
    expect(JSON.parse(readFileSync(file, 'utf8').trim())).toMatchObject({ kind: 'embedding' })
  })
})

describe('responseCacheKey', () => {
  it('is stable over key order and changes with any part', () => {
    expect(responseCacheKey('g', { a: 1, b: 2 })).toBe(responseCacheKey('g', { b: 2, a: 1 }))
    expect(responseCacheKey('g', { a: 1 })).not.toBe(responseCacheKey('h', { a: 1 }))
  })
})
