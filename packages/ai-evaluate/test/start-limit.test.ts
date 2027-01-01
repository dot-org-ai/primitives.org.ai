/**
 * The limit for the work before a script. After it, the caller hears that the script did not start
 * and may try again, so that script must never start.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type * as MiniflareModule from 'miniflare'
import hostWorker from '../src/host-worker.js'
import { createLocalRuntime, type LocalRuntime } from '../src/node.js'
import { EVALUATE_PATH, START_LIMIT_HEADER } from '../src/shared.js'

const LIMIT_MS = 600
const SLOW_MS = 1500

const state = vi.hoisted(() => ({
  limit: 60_000,
  miniflare: 'real' as 'real' | 'silent' | 'stuck',
  starts: 0,
  disposed: 0,
  checks: 0,
  spawnWorkerd: () => {},
}))

vi.mock('../src/limits.js', () => ({
  get START_LIMIT_MS() {
    return state.limit
  },
  CONFIRM_MS: 200,
}))

// It needs `cloudflare:workers`
vi.mock('../src/worker.js', () => ({ OutboundGateway: class {}, SandboxHost: class {} }))

vi.mock('miniflare', async (importOriginal) => {
  const original = await importOriginal<typeof MiniflareModule>()
  /** Answers checks, but no evaluation */
  class SilentMiniflare {
    ready = Promise.resolve()
    dispose = async () => void state.disposed++
    dispatchFetch(_url: string, { method }: { method?: string }): Promise<Response> {
      if (method === 'POST') return new Promise(() => {})
      state.checks++
      return Promise.resolve(new Response())
    }
  }
  /** Never starts */
  class StuckMiniflare {
    ready = new Promise<URL>(() => {})
    dispose = () => this.ready
    constructor() {
      void Promise.resolve().then(state.spawnWorkerd)
    }
  }
  return {
    ...original,
    Miniflare: function (options: ConstructorParameters<typeof original.Miniflare>[0]) {
      state.starts++
      if (state.miniflare === 'silent') return new SilentMiniflare()
      if (state.miniflare === 'stuck') return new StuckMiniflare()
      return new original.Miniflare(options)
    },
  }
})

const open = new Set<Socket>()
let effects = 0
/** Requests for downloads that take longer than the limit, or never end */
let slow = 0
let source: Server
let address: string
beforeAll(async () => {
  source = createServer(({ url, socket }, response) => {
    if (url === '/effect') effects++
    if (url === '/slow.js' || url?.startsWith('/never')) slow++
    if (url?.startsWith('/never')) {
      open.add(socket)
      socket.once('close', () => open.delete(socket))
      return
    }
    setTimeout(
      () => {
        response.setHeader('content-type', 'text/javascript')
        response.end('export default 7')
      },
      url === '/slow.js' ? SLOW_MS : 0
    )
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => source.once('listening', resolve))
  address = `http://127.0.0.1:${(source.address() as AddressInfo).port}`
})
afterAll(() => {
  source.closeAllConnections()
  source.close()
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const NOT_STARTED = /^The script did not start within 0\.6 seconds/

let runtime: LocalRuntime
afterEach(async () => {
  await runtime?.dispose()
  Object.assign(state, { limit: 60_000, miniflare: 'real', starts: 0, disposed: 0, checks: 0 })
  effects = 0
  slow = 0
})

describe('the limit for the work before a script', () => {
  /** A real runtime, which takes longer to start than the limit of these tests */
  async function started() {
    runtime = createLocalRuntime()
    expect((await runtime.evaluate({ script: 'return 1' })).value).toBe(1)
    state.limit = LIMIT_MS
  }

  it('keeps a script from its side effects when its download ends after that', async () => {
    await started()
    const script = `await fetch('${address}/effect'); return pkg`
    const late = await runtime.evaluate({ imports: [`${address}/slow.js`], script })
    expect(late.error).toMatch(NOT_STARTED)
    await pause(SLOW_MS + 500)
    expect(effects).toBe(0)

    // So the caller can try again. A slow machine may need longer than the limit above.
    state.limit = 60_000
    const again = await runtime.evaluate({ imports: [`${address}/fast.js`], script })
    expect(again.value).toBe(7)
    expect(effects).toBe(1)
    expect(state.starts).toBe(1)
  }, 30_000)

  it('keeps the runtime free for other callers', async () => {
    await started()
    const imports = [`${address}/slow.js`]
    const late = runtime.evaluate({ imports, script: 'for (;;) {}', timeout: 100 })
    // The limit is only for the first, because a slow machine may need longer for the others
    await vi.waitFor(() => expect(slow).toBe(1), 10_000)
    state.limit = 60_000
    const other = runtime.evaluate({
      script: `await new Promise((resolve) => setTimeout(resolve, ${SLOW_MS + 500})); return 2`,
    })
    expect((await late).error).toMatch(NOT_STARTED)
    expect((await other).value).toBe(2)
    expect((await runtime.evaluate({ script: 'return 3' })).value).toBe(3)
    expect(state.starts).toBe(1)
  }, 30_000)

  it('closes the downloads', async () => {
    await started()
    const downloads = Array.from({ length: 40 }, (_, index) => `${address}/never${index}.js`)
    const result = runtime.evaluate({ imports: downloads, script: 'return 1' })
    expect((await result).error).toMatch(NOT_STARTED)
    expect(slow).toBeGreaterThan(0)
    await vi.waitFor(() => expect(open.size).toBe(0), 5000)
    expect(state.starts).toBe(1)
  }, 30_000)

  it('closes the other downloads when one fails', async () => {
    await started()
    state.limit = 60_000
    const imports = [`${address}/never.js`, 'http://127.0.0.1:1/refused.js']
    const result = await runtime.evaluate({ imports, script: 'return 1' })
    expect(result.error).toMatch(/Failed to fetch import/)
    await vi.waitFor(() => expect(open.size).toBe(0), 5000)
  }, 30_000)

  it('replaces a runtime that does not confirm it', async () => {
    Object.assign(state, { miniflare: 'silent', limit: LIMIT_MS })
    runtime = createLocalRuntime()
    const result = await runtime.evaluate({ script: 'return 1', timeout: 100 })
    expect(result.error).toMatch(/may have run/)
    expect(state.disposed).toBe(1)
  })

  it('leaves some time between two checks of a runtime, also with a tiny timeout', async () => {
    Object.assign(state, { miniflare: 'silent', limit: 1000 })
    runtime = createLocalRuntime()
    await runtime.evaluate({ script: 'return 1', timeout: 1 })
    expect(state.checks).toBeGreaterThan(1)
    expect(state.checks).toBeLessThan(8)
  })
})

describe('the host worker', () => {
  const loaded = vi.fn(() => {
    throw new Error('started')
  })
  const env = { loader: { load: loaded, get: loaded } } as never
  const post = (init: RequestInit = {}) =>
    hostWorker
      .fetch(
        new Request(`http://host${EVALUATE_PATH}`, {
          method: 'POST',
          body: JSON.stringify({ imports: ['http://packages.test/a.js'], script: 'return 1' }),
          ...init,
        }),
        env
      )
      .then((response) => response.json() as Promise<{ error?: string }>)
  const limited = { headers: { [START_LIMIT_HEADER]: '100' } }
  const answer = () => new Response('export default 1')
  afterEach(() => {
    vi.unstubAllGlobals()
    loaded.mockClear()
  })

  it('starts a script within the limit', async () => {
    vi.stubGlobal('fetch', async () => answer())
    const headers = { [START_LIMIT_HEADER]: '60000' }
    expect((await post({ headers })).error).toBe('started')
  })

  it('does not start a script when a download ignores its end', async () => {
    vi.stubGlobal('fetch', () => pause(250).then(answer))
    expect((await post(limited)).error).toMatch(/^The script did not start within 0\.1 seconds/)
    await pause(300)
    expect(loaded).not.toHaveBeenCalled()
  })

  it('does not start a script when its timer is late', async () => {
    vi.stubGlobal('fetch', async () => {
      const end = Date.now() + 150
      while (Date.now() < end);
      return answer()
    })
    expect((await post(limited)).error).toMatch(/^The script did not start/)
    expect(loaded).not.toHaveBeenCalled()
  })

  it('does not start a script when its caller has gone', async () => {
    let download: AbortSignal | null | undefined
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      download = init?.signal
      return pause(200).then(answer)
    })
    const caller = new AbortController()
    const result = post({ signal: caller.signal })
    await vi.waitFor(() => expect(download).toBeDefined(), 10_000)
    caller.abort()
    expect((await result).error).toMatch(/caller/)
    expect(download?.aborted).toBe(true)
    await pause(300)
    expect(loaded).not.toHaveBeenCalled()
  })
})

describe('a runtime that never starts', () => {
  const folder = mkdtempSync(join(tmpdir(), 'start-limit-'))
  const children: ChildProcess[] = []
  /** A program with the name of workerd, which stays until something ends it */
  const spawnWorkerd = () => {
    const child = spawn(join(folder, 'workerd'), ['-e', 'setInterval(() => {}, 1000)'])
    children.push(child)
    return child
  }
  beforeAll(() => symlinkSync(process.execPath, join(folder, 'workerd')))
  afterAll(() => {
    for (const child of children) child.kill('SIGKILL')
    rmSync(folder, { recursive: true })
  })

  it.each([
    ['ends', true],
    ['has none, and that of somebody else stays', false],
  ])('%s with its workerd', async (_name, spawns) => {
    let own: ChildProcess | undefined
    state.spawnWorkerd = () => void (own = spawns ? spawnWorkerd() : undefined)
    Object.assign(state, { miniflare: 'stuck', limit: LIMIT_MS })
    runtime = createLocalRuntime()
    const result = runtime.evaluate({ script: 'return 1' })
    await vi.waitFor(() => expect(state.starts).toBe(1), 10_000)
    const other = spawnWorkerd()
    expect((await result).error).toMatch(/^The local runtime did not start/)
    if (spawns) await vi.waitFor(() => expect(own?.signalCode).toBe('SIGKILL'), 10_000)
    await pause(200)
    expect(other.exitCode ?? other.signalCode).toBeNull()
    state.miniflare = 'real'
  })
})
