/**
 * A bulk extract step: calls side by side under one ceiling, an outcome per
 * object (done, failed, deferred), a worst-case hold for calls in flight, an
 * early stop, and an offline stand-in. Offline: the "model" is a function;
 * the generation log is a real JSONL file.
 */

import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSpendLedger } from 'ai-functions'
import {
  defineSteps,
  runStep,
  createStepRunner,
  JsonlGenerationLog,
  MemoryGenerationLog,
  type StepObject,
} from '../src/steps.js'

const graph = defineSteps([
  { name: 'Page.extract', version: '1', kind: 'extract', inputs: ['text'], model: 'fast' },
  { name: 'Page.describe', version: '1', kind: 'judge', dependsOn: ['Page.extract'] },
])
const pages = (n: number): StepObject[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, type: 'Page', data: { text: `page ${i}` } }))
const usage = (costUsd: number) => ({ inputTokens: 100, outputTokens: 20, costUsd })
const tick = (ms = 5) => new Promise((done) => setTimeout(done, ms))
const logFile = () => join(mkdtempSync(join(tmpdir(), 'aidb-steps-bulk-')), 'generations.jsonl')

describe('runStep as a bulk step', () => {
  it('runs calls side by side, bounded, and one that throws does not stop the others', async () => {
    const path = logFile()
    let inFlight = 0
    let most = 0
    const call = async (o: StepObject) => {
      inFlight++
      most = Math.max(most, inFlight)
      await tick()
      inFlight--
      if (o.id === 'p7') throw new Error('schema refused')
      return { value: { facts: o.id }, usage: usage(0.001) }
    }
    const run = await runStep(graph, 'Page.extract', pages(30), {
      log: new JsonlGenerationLog(path),
      call,
      concurrency: 8,
      onError: 'continue',
    })
    expect(most).toBeGreaterThan(1)
    expect(most).toBeLessThanOrEqual(8)
    expect(run.called).toBe(29)
    expect(run.results.size).toBe(29)
    expect([...run.failed.keys()]).toEqual(['p7'])
    expect(run.failed.get('p7')!.message).toBe('schema refused')
    expect(run.stopped).toBeUndefined()
    // every answer is on disk, and a second process resumes from the file: only the failure is asked again
    expect(readFileSync(path, 'utf8').trim().split('\n')).toHaveLength(29)
    const asked: string[] = []
    const again = await runStep(graph, 'Page.extract', pages(30), {
      log: new JsonlGenerationLog(path),
      call: async (o) => {
        asked.push(o.id)
        return { value: { facts: o.id }, usage: usage(0.001) }
      },
      concurrency: 8,
      onError: 'continue',
    })
    expect(asked).toEqual(['p7'])
    expect(again).toMatchObject({ called: 1, reused: 29 })
    expect(again.results.size).toBe(30)
  })

  it('without onError: continue a thrown call still stops the run, and what was logged stays', async () => {
    const log = new MemoryGenerationLog()
    await expect(
      runStep(graph, 'Page.extract', pages(5), {
        log,
        call: async (o) => {
          if (o.id === 'p2') throw new Error('boom')
          return { value: o.id, usage: usage(0) }
        },
      })
    ).rejects.toThrow('boom')
    expect((await log.entries()).map((e) => e.objectId)).toEqual(['p0', 'p1'])
  })

  it('holds the worst case of calls in flight: together they cannot pass the ceiling, and the rest are deferred', async () => {
    const ledger = createSpendLedger({ maxUsd: 0.1 })
    const started: string[] = []
    const run = await runStep(graph, 'Page.extract', pages(10), {
      log: new JsonlGenerationLog(logFile()),
      ledger,
      concurrency: 10,
      onError: 'continue',
      estimateUsd: () => 0.01,
      worstCaseUsd: () => 0.04,
      call: async (o) => {
        started.push(o.id)
        await tick(20)
        return { value: o.id, usage: usage(0.04) }
      },
    })
    // typical cost says ten fit; the worst case says two do
    expect(started).toHaveLength(2)
    expect(run.called).toBe(2)
    expect(run.deferred.size).toBe(8)
    expect(new Set(run.deferred.values())).toEqual(new Set(['overBudget']))
    expect(run.failed.size).toBe(0)
    expect(ledger.spentUsd()).toBeLessThanOrEqual(0.1)
    expect(ledger.report().refused).toBe(8)
  })

  it('in replay mode a pair that is not logged is deferred as notCached and counted, with no call', async () => {
    const path = logFile()
    await runStep(graph, 'Page.extract', pages(3), {
      log: new JsonlGenerationLog(path),
      call: async (o) => ({ value: o.id, usage: usage(0.002) }),
    })
    const ledger = createSpendLedger({ replay: true })
    let calls = 0
    const run = await runStep(graph, 'Page.extract', pages(5), {
      log: new JsonlGenerationLog(path),
      ledger,
      onError: 'continue',
      concurrency: 4,
      estimateUsd: () => 0.002,
      call: async (o) => {
        calls++
        return { value: o.id, usage: usage(0.002) }
      },
    })
    expect(calls).toBe(0)
    expect(run.reused).toBe(3)
    expect([...run.deferred]).toEqual([
      ['p3', 'notCached'],
      ['p4', 'notCached'],
    ])
    expect(ledger.report()).toMatchObject({ misses: 2, cachedAnswers: 3, calls: 0 })
  })

  it('stops early when the first calls all fail, before spending on the rest', async () => {
    let calls = 0
    const run = await runStep(graph, 'Page.extract', pages(50), {
      log: new MemoryGenerationLog(),
      onError: 'continue',
      call: async () => {
        calls++
        throw new Error('401 bad key')
      },
    })
    expect(calls).toBe(3)
    expect(run.failed.size).toBe(3)
    expect(run.stopped).toMatch(/first 3 calls all failed \(401 bad key\)/)
    expect(run.results.size).toBe(0)
  })

  it('stops when most recent calls fail, and not for a few failures among successes', async () => {
    const flaky = (bad: (i: number) => boolean) => {
      let i = 0
      return async (o: StepObject) => {
        if (bad(i++)) throw new Error('503')
        return { value: o.id, usage: usage(0) }
      }
    }
    const some = await runStep(graph, 'Page.extract', pages(60), {
      log: new MemoryGenerationLog(),
      onError: 'continue',
      call: flaky((i) => i % 4 === 1),
    })
    expect(some.stopped).toBeUndefined()
    expect(some.failed.size).toBe(15)
    const most = await runStep(graph, 'Page.extract', pages(60), {
      log: new MemoryGenerationLog(),
      onError: 'continue',
      call: flaky((i) => i >= 10),
    })
    expect(most.stopped).toMatch(/more than 10 of the last 20 calls failed/)
    expect(most.results.size).toBe(10)
    expect(most.failed.size).toBe(11)
    const never = await runStep(graph, 'Page.extract', pages(30), {
      log: new MemoryGenerationLog(),
      onError: 'continue',
      stopAfter: false,
      call: flaky(() => true),
    })
    expect(never.stopped).toBeUndefined()
    expect(never.failed.size).toBe(30)
  })

  it('offline, every call runs on the stand-in: free, never the model, and logged apart from real answers', async () => {
    const path = logFile()
    const ledger = createSpendLedger({ maxUsd: 0 })
    let modelCalls = 0
    const step = {
      call: async (o: StepObject) => {
        modelCalls++
        return { value: `model:${o.id}`, usage: usage(0.01) }
      },
      estimateUsd: () => 0.01,
      standIn: (o: StepObject) => `stand-in:${o.id}`,
    }
    const offline = await runStep(graph, 'Page.extract', pages(4), {
      log: new JsonlGenerationLog(path),
      ledger,
      offline: true,
      concurrency: 2,
      onError: 'continue',
      ...step,
    })
    expect(modelCalls).toBe(0)
    expect([...offline.results.values()]).toEqual([
      'stand-in:p0',
      'stand-in:p1',
      'stand-in:p2',
      'stand-in:p3',
    ])
    expect(ledger.spentUsd()).toBe(0)
    // a real run on the same log does not take a stand-in's answer for the model's
    const real = await runStep(graph, 'Page.extract', pages(4), {
      log: new JsonlGenerationLog(path),
      ...step,
    })
    expect(modelCalls).toBe(4)
    expect(real.results.get('p0')).toBe('model:p0')
    expect(real.reused).toBe(0)
    // a step with no stand-in fails offline instead of calling the model
    const none = await runStep(graph, 'Page.extract', pages(1), {
      log: new MemoryGenerationLog(),
      offline: true,
      onError: 'continue',
      call: step.call,
    })
    expect(none.failed.get('p0')!.message).toMatch(/no stand-in/)
    expect(modelCalls).toBe(4)
  })
})

describe('createStepRunner', () => {
  it('runs pairs of different steps from anywhere under one ceiling, and reports per pair', async () => {
    const ledger = createSpendLedger({ maxUsd: 0.05 })
    const runner = createStepRunner(graph, {
      log: new JsonlGenerationLog(logFile()),
      ledger,
      concurrency: 3,
    })
    const [page] = pages(1)
    const extract = await runner.run('Page.extract', page!, {
      call: async () => ({ value: { facts: 1 }, usage: usage(0.03) }),
      worstCaseUsd: () => 0.04,
    })
    expect(extract).toEqual({ status: 'done', value: { facts: 1 }, reused: false })
    const describeIt = await runner.run('Page.describe', page!, {
      call: async () => ({ value: 'a page', usage: usage(0.03) }),
      worstCaseUsd: () => 0.04,
    })
    expect(describeIt).toMatchObject({ status: 'deferred', why: 'overBudget' })
    expect((describeIt as { error: Error }).error.name).toBe('SpendLedgerExceeded')
    // the logged pair is free on the next ask
    const again = await runner.run('Page.extract', page!, {
      call: async () => {
        throw new Error('not called')
      },
    })
    expect(again).toEqual({ status: 'done', value: { facts: 1 }, reused: true })
    expect(runner.totals()).toEqual({ called: 1, reused: 1, failed: 0, deferred: 1, stopped: '' })
  })

  it('takes the log key from the caller, so a run resumes from answers keyed some other way', async () => {
    const log = new MemoryGenerationLog()
    const keys: string[] = []
    const runner = createStepRunner(graph, {
      log,
      key: (step, object, parts) => {
        const key = `legacy:${step.name}@${step.version}:${String(object.data['text'])}:${
          parts.standIn
        }`
        keys.push(key)
        return key
      },
    })
    const call = { call: async () => ({ value: 'v', usage: usage(0) }) }
    await runner.run('Page.extract', { id: 'a', data: { text: 'same words' } }, call)
    const other = await runner.run('Page.extract', { id: 'b', data: { text: 'same words' } }, call)
    expect(other).toMatchObject({ status: 'done', reused: true })
    expect(keys[0]).toBe('legacy:Page.extract@1:same words:false')
    expect((await log.entries())[0]!.key).toBe(keys[0])
  })

  it('a call answered by its own cache is recorded as a cached answer, not a paid call', async () => {
    const ledger = createSpendLedger()
    const runner = createStepRunner(graph, { log: new MemoryGenerationLog(), ledger })
    const r = await runner.run('Page.extract', pages(1)[0]!, {
      call: async () => ({ value: 'v', usage: usage(0), cached: true }),
    })
    expect(r).toMatchObject({ status: 'done', reused: true })
    expect(ledger.report()).toMatchObject({ calls: 0, cachedAnswers: 1 })
    expect(runner.totals()).toMatchObject({ called: 0, reused: 1 })
  })

  it('a call refused by a ledgered cache of its own is deferred, not failed', async () => {
    const runner = createStepRunner(graph, { log: new MemoryGenerationLog() })
    const refused = Object.assign(new Error('replay: nothing cached'), { name: 'ReplayMiss' })
    const r = await runner.run('Page.extract', pages(1)[0]!, {
      call: async () => {
        throw refused
      },
    })
    expect(r).toMatchObject({ status: 'deferred', why: 'notCached' })
    expect(runner.totals()).toMatchObject({ failed: 0, deferred: 1 })
  })
})

describe('the hold and a slow log', () => {
  it('a call whose answer is still being written to the log already counts as spent', async () => {
    // Calls that return at once, a log whose append takes a while: between a call's return and its
    // log line, the next call's ceiling check must still see what the first one cost.
    const inner = new MemoryGenerationLog()
    const slowLog = {
      get: (key: string) => inner.get(key),
      entries: () => inner.entries(),
      append: async (entry: Parameters<MemoryGenerationLog['append']>[0]) => {
        await new Promise((done) => setTimeout(done, 10))
        await inner.append(entry)
      },
    }
    const ledger = createSpendLedger({ maxUsd: 0.025 })
    const runner = createStepRunner(graph, { log: slowLog, ledger, concurrency: 8 })
    const call = {
      call: async () => ({ value: 'v', usage: { inputTokens: 0, outputTokens: 0, costUsd: 0.01 } }),
      estimateUsd: () => 0.01,
    }
    const outcomes = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        runner.run('Page.extract', { id: `p${i}`, type: 'Page', data: { text: `t${i}` } }, call)
      )
    )
    expect(outcomes.filter((o) => o.status === 'done')).toHaveLength(2)
    expect(outcomes.filter((o) => o.status === 'deferred')).toHaveLength(4)
    expect(ledger.spentUsd()).toBeLessThanOrEqual(0.025)
  })
})
