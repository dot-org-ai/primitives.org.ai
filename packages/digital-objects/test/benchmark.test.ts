import { describe, it, expect } from 'vitest'
import { createMemoryProvider } from '../src/memory-provider.js'
import type { DigitalObjectsProvider } from '../src/types.js'

/**
 * Fastest of several runs. Other work on the machine can only add time, and shared CI machines are
 * busy, so one slow run says nothing about the code.
 */
async function fastest(run: () => Promise<unknown>): Promise<number> {
  let best = Infinity
  for (let i = 0; i < 5; i++) {
    const start = performance.now()
    await run()
    best = Math.min(best, performance.now() - start)
  }
  return best
}

const SMALL = 1000
const LARGE = 10_000
/**
 * Ten times as many items take about ten times as long in linear time, and a hundred times in
 * quadratic time. A slow machine is slow at both sizes, so this does not measure the machine.
 */
const MOST_GROWTH = 40

async function expectLinear(label: string, time: (items: number) => Promise<number>) {
  const [small, large] = [await time(SMALL), await time(LARGE)]
  console.log(`${label}: ${small.toFixed(2)}ms for ${SMALL}, ${large.toFixed(2)}ms for ${LARGE}`)
  expect(large / small).toBeLessThan(MOST_GROWTH)
}

async function open(): Promise<DigitalObjectsProvider> {
  const provider = createMemoryProvider()
  await provider.defineNoun({ name: 'Item' })
  await provider.defineVerb({ name: 'link' })
  return provider
}

async function filled(items: number) {
  const provider = await open()
  const ids: string[] = []
  for (let index = 0; index < items; index++) {
    const name = `Item ${index}`
    const description = `This is a searchable description for item number ${index}`
    ids.push((await provider.create('Item', { index, name, description })).id)
  }
  return { provider, ids }
}

describe('Performance Benchmarks', () => {
  it('has a clock that runs while code does', async () => {
    const { provider } = await filled(LARGE)
    expect(await fastest(() => provider.list('Item'))).toBeGreaterThan(0)
  })

  it('creates things in linear time', () =>
    expectLinear('create()', (items) => fastest(() => filled(items))))

  it('lists 100 things in linear time', () =>
    expectLinear('list() of 100', async (items) => {
      const { provider } = await filled(items)
      expect(await provider.list('Item', { limit: 100 })).toHaveLength(100)
      return fastest(() => provider.list('Item', { limit: 100 }))
    }))

  it('lists with a where filter in linear time', () =>
    expectLinear('list() with where', async (items) => {
      const { provider } = await filled(items)
      const where = { index: items / 2 }
      expect(await provider.list('Item', { where })).toHaveLength(1)
      return fastest(() => provider.list('Item', { where }))
    }))

  it('traverses relations in linear time', () =>
    expectLinear('related()', async (items) => {
      // Ten relations for each thing
      const { provider, ids } = await filled(items / 10)
      for (let i = 0; i < ids.length; i++)
        for (let j = 1; j <= 10; j++)
          await provider.perform('link', ids[i], ids[(i + j) % ids.length])
      expect(await provider.related(ids[0]!, 'link', 'out')).toHaveLength(10)
      return fastest(() => provider.related(ids[0]!, 'link', 'out'))
    }))

  it('searches in linear time', () =>
    expectLinear('search()', async (items) => {
      const { provider } = await filled(items)
      expect(await provider.search('searchable', { limit: 100 })).toHaveLength(100)
      return fastest(() => provider.search('searchable', { limit: 100 }))
    }))
})
