/**
 * The time before a script starts is not the script's time: the start of the local runtime, and the
 * download of what the script imports. Each has a limit of its own.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type * as MiniflareModule from 'miniflare'
import { createLocalRuntime, type LocalRuntime } from '../src/node.js'

const TIMEOUT_MS = 500
const SLOW_MS = 2000

const host = vi.hoisted(() => ({ start: 'slow' as 'slow' | 'never', starts: 0 }))

vi.mock('miniflare', async (importOriginal) => {
  const original = await importOriginal<typeof MiniflareModule>()
  class SlowMiniflare extends original.Miniflare {
    private slowReady: Promise<URL> | undefined
    override get ready() {
      this.slowReady ??= super.ready.then(async (url) => {
        await new Promise((resolve) => setTimeout(resolve, SLOW_MS))
        return url
      })
      return this.slowReady
    }
  }
  class StuckMiniflare {
    ready = new Promise<URL>(() => {})
    dispose = () => this.ready // like the real one, which waits for its start
  }
  return {
    ...original,
    Miniflare: function (options: ConstructorParameters<typeof original.Miniflare>[0]) {
      host.starts++
      return host.start === 'slow' ? new SlowMiniflare(options) : new StuckMiniflare()
    },
  }
})

let source: Server
let address: string
beforeAll(async () => {
  source = createServer(({ url }, response) => {
    if (url === '/never.js') return
    setTimeout(() => {
      response.setHeader('content-type', 'text/javascript')
      response.end('export default 7')
    }, SLOW_MS)
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => source.once('listening', resolve))
  address = `http://127.0.0.1:${(source.address() as AddressInfo).port}`
})
afterAll(() => {
  source.closeAllConnections()
  source.close()
})

let runtime: LocalRuntime
const start = () => (runtime = createLocalRuntime())
afterEach(async () => {
  vi.useRealTimers()
  host.start = 'slow'
  host.starts = 0
  await runtime.dispose()
})

describe('the time before a script starts', () => {
  it('does not count against its timeout', async () => {
    start()
    const first = await runtime.evaluate({ script: 'return 1', timeout: TIMEOUT_MS })
    expect(first.error).toBeUndefined()

    // The download is longer than the timeout too
    const imports = [`${address}/slow.js`]
    const second = await runtime.evaluate({ imports, script: 'return pkg', timeout: TIMEOUT_MS })
    expect(second.error).toBeUndefined()
    expect(second.value).toBe(7)
    expect(second.duration).toBeGreaterThanOrEqual(SLOW_MS - 50)
    expect(host.starts).toBe(1)
  }, 30_000)

  it.each([
    ['blocks the runtime', 'for (;;) {}', 2],
    ['waits', 'await new Promise((resolve) => setTimeout(resolve, 20_000))', 1],
  ])(
    'does not keep a script that %s after a slow download from its timeout',
    async (_name, script, starts) => {
      start()
      const imports = [`${address}/slow.js`]
      const result = await runtime.evaluate({ imports, script, timeout: TIMEOUT_MS })
      expect(result.error).toBe(`Timeout: Script execution exceeded ${TIMEOUT_MS}ms`)
      expect((await runtime.evaluate({ script: 'return 1' })).value).toBe(1)
      expect(host.starts).toBe(starts)
    },
    30_000
  )

  it('has a limit when the runtime does not start', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    host.start = 'never'
    start()
    const result = runtime.evaluate({ script: 'return 1' })
    await vi.waitFor(() => expect(host.starts).toBe(1))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await result).toMatchObject({
      success: false,
      error: 'The local runtime did not start within 60 seconds',
    })
    vi.useRealTimers()

    // The next evaluation starts another one
    host.start = 'slow'
    expect((await runtime.evaluate({ script: 'return 1' })).value).toBe(1)
  }, 30_000)

  it('has a limit when a download does not end', async () => {
    start()
    await runtime.evaluate({ script: 'return 1' })
    const now = Date.now
    const clock = vi.spyOn(Date, 'now')
    try {
      const imports = [`${address}/never.js`]
      const result = runtime.evaluate({ imports, script: 'return 1', timeout: TIMEOUT_MS })
      setTimeout(() => clock.mockImplementation(() => now() + 61_000), TIMEOUT_MS / 2)
      expect((await result).error).toMatch(/^The script did not start within 60 seconds/)
      // The runtime was not blocked, so it stays
      expect((await runtime.evaluate({ script: 'return 1' })).value).toBe(1)
      expect(host.starts).toBe(1)
    } finally {
      clock.mockRestore()
    }
  }, 30_000)
})
