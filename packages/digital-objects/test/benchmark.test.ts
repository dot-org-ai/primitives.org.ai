import { describe, it, expect } from 'vitest'
import { createMemoryProvider } from '../src/memory-provider.js'
import type { DigitalObjectsProvider } from '../src/types.js'

type Run = () => Promise<unknown>

const SMALL = 2000
const LARGE = 32_000
/**
 * 16 times as many items take 16 times as long in linear time, and 256 times in quadratic time. In CI,
 * linear work took up to 2.6 times longer than that, since many items do not fit in the processor's cache.
 */
const MOST_GROWTH = 100

/**
 * The processor time of a run in milliseconds. Time by the clock also has the time that the process
 * waits for its turn, which on a busy machine is more than the run itself.
 */
async function timeOf(run: Run, times = 1): Promise<number> {
  const start = process.cpuUsage()
  for (let i = 0; i < times; i++) await run()
  const { user, system } = process.cpuUsage(start)
  return (user + system) / 1000
}

/**
 * Compares the fastest runs of two sizes, because other work can only add time. The sizes take turns,
 * so that both get the quiet moments. A quick run is measured `times` times together.
 */
async function expectLinear(
  label: string,
  times: number,
  prepare: (items: number) => Promise<Run> | Run
) {
  const runs = [await prepare(SMALL), await prepare(LARGE)] as const
  // The first runs are slower, because the code is not compiled yet
  for (const run of runs) await timeOf(run, times)
  let [small, large] = [Infinity, Infinity]
  for (let i = 0; i < 15; i++) {
    small = Math.min(small, await timeOf(runs[0], times))
    large = Math.min(large, await timeOf(runs[1], times))
  }
  console.log(`${label}: ${small.toFixed(2)}ms for ${SMALL}, ${large.toFixed(2)}ms for ${LARGE}`)
  expect(large / small).toBeLessThan(MOST_GROWTH)
}

async function open(): Promise<DigitalObjectsProvider> {
  const provider = createMemoryProvider()
  await provider.defineNoun({ name: 'Item' })
  await provider.defineVerb({ name: 'link' })
  return provider
}

async function add(provider: DigitalObjectsProvider, items: number): Promise<string[]> {
  const ids: string[] = []
  for (let index = 0; index < items; index++) {
    const name = `Item ${index}`
    const description = `This is a searchable description for item number ${index}`
    ids.push((await provider.create('Item', { index, name, description })).id)
  }
  return ids
}

async function filled(items: number) {
  const provider = await open()
  return { provider, ids: await add(provider, items) }
}

describe('Performance Benchmarks', () => {
  it('has a clock that runs while code does', async () => {
    const { provider } = await filled(LARGE)
    expect(await timeOf(() => provider.list('Item'))).toBeGreaterThan(0)
  })

  it('creates things in linear time', () =>
    expectLinear('create()', 1, async (items) => {
      const { provider } = await filled(items)
      // A tenth more, not all: that needs so much memory that it measures the garbage collector
      return () => add(provider, items / 10)
    }))

  it('lists 100 things in linear time', () =>
    expectLinear('list() of 100', 20, async (items) => {
      const { provider } = await filled(items)
      expect(await provider.list('Item', { limit: 100 })).toHaveLength(100)
      return () => provider.list('Item', { limit: 100 })
    }))

  it('lists with a where filter in linear time', () =>
    expectLinear('list() with where', 20, async (items) => {
      const { provider } = await filled(items)
      const where = { index: items / 2 }
      expect(await provider.list('Item', { where })).toHaveLength(1)
      return () => provider.list('Item', { where })
    }))

  it('traverses relations in linear time', () =>
    expectLinear('related()', 20, async (items) => {
      // Ten relations for each thing
      const { provider, ids } = await filled(items / 10)
      for (let i = 0; i < ids.length; i++)
        for (let j = 1; j <= 10; j++)
          await provider.perform('link', ids[i], ids[(i + j) % ids.length])
      expect(await provider.related(ids[0]!, 'link', 'out')).toHaveLength(10)
      return () => provider.related(ids[0]!, 'link', 'out')
    }))

  it('searches in linear time', () =>
    expectLinear('search()', 5, async (items) => {
      const { provider } = await filled(items)
      expect(await provider.search('searchable', { limit: 100 })).toHaveLength(100)
      return () => provider.search('searchable', { limit: 100 })
    }))
})
