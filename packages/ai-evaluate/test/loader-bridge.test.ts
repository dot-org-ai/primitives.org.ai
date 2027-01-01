/** The time that the bridge needs to start must not count as time of the script under test. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type * as MiniflareModule from 'miniflare'
import { evaluate } from '../src/evaluate.js'
import { createLoaderBridge } from './helpers/loader-bridge.js'

const START_MS = 2500

vi.mock('miniflare', async (importOriginal) => {
  const original = await importOriginal<typeof MiniflareModule>()
  // As slow as a busy CI machine
  class Miniflare extends original.Miniflare {
    private slowReady: Promise<URL> | undefined
    override get ready() {
      this.slowReady ??= super.ready.then(async (url) => {
        await new Promise((resolve) => setTimeout(resolve, START_MS))
        return url
      })
      return this.slowReady
    }
  }
  return { ...original, Miniflare }
})

describe('the loader bridge', () => {
  const bridge = createLoaderBridge()
  beforeAll(() => bridge.start(), 60_000)
  afterAll(() => bridge.dispose())

  it('runs the first script within its timeout, also when workerd starts slowly', async () => {
    const options = { script: 'return 1', timeout: START_MS - 500 }
    const result = await evaluate(options, { loader: bridge.loader })
    expect(result.error).toBeUndefined()
    expect(result.value).toBe(1)
  })
})
