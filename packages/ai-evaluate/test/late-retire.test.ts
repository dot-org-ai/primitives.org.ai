/** An evaluation that times out late may not tear down the host that replaced its own. */
import { expect, it, vi } from 'vitest'

interface FakeHost {
  dispose: ReturnType<typeof vi.fn>
  /** End the checks that hang, in the order in which they came */
  fail: Array<() => void>
}

const hosts = vi.hoisted((): FakeHost[] => [])

vi.mock('miniflare', () => ({
  /**
   * The first host answers nothing. The checks whether it still runs fail only when the test says so.
   * Later hosts work.
   */
  Miniflare: class {
    ready = Promise.resolve()
    dispose = vi.fn(async () => {})
    fail: Array<() => void> = []
    isFirst = hosts.push(this) === 1
    dispatchFetch(_url: string, { method }: { method?: string }): Promise<Response> {
      if (!this.isFirst) return Promise.resolve(Response.json({ success: true, logs: [] }))
      if (method === 'POST') return new Promise(() => {})
      return new Promise((_, reject) => this.fail.push(() => reject(new Error('aborted'))))
    }
  },
}))

it('keeps the new host when an evaluation on the old one times out late', async () => {
  const { createLocalRuntime } = await import('../src/node.js')
  const runtime = createLocalRuntime()
  const early = runtime.evaluate({ script: 'while(true){}', timeout: 10 })
  const late = runtime.evaluate({ script: 'while(true){}', timeout: 10 })
  await vi.waitFor(() => expect(hosts[0]?.fail).toHaveLength(2), 10_000)
  // Longer than the timeout and its grace, so that both have run out of time
  await new Promise((resolve) => setTimeout(resolve, 1000))

  hosts[0]?.fail[0]?.()
  expect((await early).error).toMatch(/^Timeout/)
  expect(hosts[0]?.dispose).toHaveBeenCalledOnce()
  expect((await runtime.evaluate({ script: 'return 1' })).success).toBe(true)
  expect(hosts).toHaveLength(2)

  hosts[0]?.fail[1]?.()
  expect((await late).error).toMatch(/^Timeout/)
  expect(hosts[1]?.dispose).not.toHaveBeenCalled()
  expect((await runtime.evaluate({ script: 'return 2' })).success).toBe(true)
  expect(hosts).toHaveLength(2)
  await runtime.dispose()
  expect(hosts[1]?.dispose).toHaveBeenCalledOnce()
})
