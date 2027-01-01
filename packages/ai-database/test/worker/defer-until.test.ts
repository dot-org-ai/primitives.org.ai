/** `deferUntil` with the timers of workerd, in a Durable Object too */
import { env, runInDurableObject } from 'cloudflare:test'
import { expect, it } from 'vitest'
import { DurablePromise } from '../../src/durable-promise.js'
import { createMemoryProvider } from '../../src/memory-provider.js'

async function delaysTheWork() {
  const start = Date.now()
  const make = (ms: number) => {
    const given = {
      method: 'a.b',
      provider: createMemoryProvider(),
      executor: async () => Date.now(),
    }
    return new DurablePromise({ ...given, deferUntil: new Date(start + ms) })
  }
  const cancelled = make(60_000)
  expect(await make(100)).toBeGreaterThanOrEqual(start + 100)
  await cancelled.cancel()
  await expect(cancelled.then()).rejects.toThrow('Promise cancelled')
}

it('delays the work', delaysTheWork)

it('delays the work in a Durable Object', async () => {
  const stub = env.DATABASE.get(env.DATABASE.idFromName('defer-until'))
  await runInDurableObject(stub, delaysTheWork)
})
