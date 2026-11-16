/**
 * Step definitions (name, version, kind, dependsOn, input projection), the
 * stale step-object pairs after a change, and the generation log a killed run
 * resumes from without repeating a call. Offline: the "model" is a function.
 */

import { describe, it, expect } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSpendLedger } from 'ai-functions'
import {
  defineSteps,
  runStep,
  MemoryGenerationLog,
  JsonlGenerationLog,
  type StepDefinition,
  type StepObject,
} from '../src/steps.js'

const steps: StepDefinition[] = [
  { name: 'Product.surface', version: '1', kind: 'extract', inputs: ['docs'] },
  {
    name: 'Product.map',
    version: '1',
    kind: 'judge',
    dependsOn: ['Product.surface'],
    inputs: ['docs', 'name'],
  },
  {
    name: 'Product.context',
    version: '1',
    kind: 'judge',
    dependsOn: ['Product.map'],
    inputs: ['name'],
  },
  { name: 'Offer.extract', version: '1', kind: 'extract', inputs: ['pricing'] },
]

const products: StepObject[] = [
  { id: 'stripe', type: 'Product', data: { name: 'Stripe', docs: 'payments api' } },
  { id: 'workos', type: 'Product', data: { name: 'WorkOS', docs: 'auth api' } },
]
const offers: StepObject[] = [{ id: 'o1', type: 'Offer', data: { pricing: '$1' } }]

const fakeCall = (calls: string[]) => async (o: StepObject) => {
  calls.push(o.id)
  return { value: { out: `${o.id}!` }, usage: { inputTokens: 10, outputTokens: 2, costUsd: 0.001 } }
}

async function runAll(graph: ReturnType<typeof defineSteps>, log: MemoryGenerationLog) {
  for (const name of graph.order) {
    const objects = graph.get(name).appliesTo === 'Offer' ? offers : products
    await runStep(graph, name, objects, { log, call: fakeCall([]) })
  }
}

describe('defineSteps', () => {
  it('orders steps by dependency and rejects unknown dependencies and cycles', () => {
    const g = defineSteps(steps)
    expect(g.order.indexOf('Product.surface')).toBeLessThan(g.order.indexOf('Product.map'))
    expect(g.order.indexOf('Product.map')).toBeLessThan(g.order.indexOf('Product.context'))
    expect(g.get('Offer.extract').appliesTo).toBe('Offer')
    expect(() =>
      defineSteps([{ name: 'A.x', version: '1', kind: 'compute', dependsOn: ['B.y'] }])
    ).toThrow(/unknown/)
    expect(() =>
      defineSteps([
        { name: 'A.x', version: '1', kind: 'compute', dependsOn: ['A.y'] },
        { name: 'A.y', version: '1', kind: 'compute', dependsOn: ['A.x'] },
      ])
    ).toThrow(/cycle/)
  })
})

describe('stale', () => {
  it('lists every pair before any run, and none after a full run', async () => {
    const g = defineSteps(steps)
    const log = new MemoryGenerationLog()
    const all = [...products, ...offers]
    expect(g.stale(all, await log.entries())).toHaveLength(7)
    await runAll(g, log)
    expect(g.stale(all, await log.entries())).toEqual([])
  })

  it('bumping one version lists exactly its pairs and the pairs downstream of it', async () => {
    const log = new MemoryGenerationLog()
    await runAll(defineSteps(steps), log)
    const bumped = defineSteps(
      steps.map((s) => (s.name === 'Product.map' ? { ...s, version: '2' } : s))
    )
    const stale = bumped.stale([...products, ...offers], await log.entries())
    expect(stale.map((p) => `${p.step}/${p.objectId}`).sort()).toEqual([
      'Product.context/stripe',
      'Product.context/workos',
      'Product.map/stripe',
      'Product.map/workos',
    ])
    expect(stale.find((p) => p.step === 'Product.map')!.reason).toMatch(/version 1 -> 2/)
    expect(stale.find((p) => p.step === 'Product.context')!.reason).toMatch(/Product.map/)
  })

  it('a changed input field makes only that object stale for steps that read it', async () => {
    const log = new MemoryGenerationLog()
    await runAll(defineSteps(steps), log)
    const changed = products.map((p) =>
      p.id === 'workos' ? { ...p, data: { ...p.data, name: 'WorkOS Inc' } } : p
    )
    const stale = defineSteps(steps).stale([...changed, ...offers], await log.entries())
    expect(stale.map((p) => `${p.step}/${p.objectId}`).sort()).toEqual([
      'Product.context/workos',
      'Product.map/workos',
    ])
  })
})

describe('runStep and the generation log', () => {
  it('appends every call before returning it, and a killed run resumes with no repeat calls', async () => {
    const g = defineSteps(steps)
    const dir = mkdtempSync(join(tmpdir(), 'genlog-'))
    const path = join(dir, 'generation.jsonl')
    const objects: StepObject[] = ['a', 'b', 'c', 'd'].map((id) => ({
      id,
      type: 'Product',
      data: { docs: id },
    }))

    const first: string[] = []
    let n = 0
    await expect(
      runStep(g, 'Product.surface', objects, {
        log: new JsonlGenerationLog(path),
        call: async (o) => {
          if (++n === 3) throw new Error('killed')
          return fakeCall(first)(o)
        },
      })
    ).rejects.toThrow('killed')
    expect(first).toEqual(['a', 'b'])

    const second: string[] = []
    const ledger = createSpendLedger({ maxUsd: 1 })
    const resumed = await runStep(g, 'Product.surface', objects, {
      log: new JsonlGenerationLog(path),
      call: fakeCall(second),
      ledger,
    })
    expect(second).toEqual(['c', 'd'])
    expect(resumed).toMatchObject({ called: 2, reused: 2 })
    expect(resumed.results.get('a')).toEqual({ out: 'a!' })
    expect(ledger.report()).toMatchObject({ calls: 2, cachedAnswers: 2 })
    const entries = await new JsonlGenerationLog(path).entries()
    expect(entries).toHaveLength(4)
    expect(entries[0]).toMatchObject({
      step: 'Product.surface',
      version: '1',
      objectId: 'a',
      costUsd: 0.001,
    })
  })

  it('runs only the pairs it is given (the stale list)', async () => {
    const g = defineSteps(steps)
    const log = new MemoryGenerationLog()
    const calls: string[] = []
    await runStep(g, 'Product.surface', products, {
      log,
      call: fakeCall(calls),
      only: [{ step: 'Product.surface', objectId: 'workos', reason: 'test' }],
    })
    expect(calls).toEqual(['workos'])
  })
})
