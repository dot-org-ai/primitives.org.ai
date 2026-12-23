/** withContext() where the runtime hides Node's version, or offers only part of `process`. */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

/** The part of Miniflare used here. The Workers test pool of ai-database brings the package. */
interface Runtime {
  dispatchFetch(url: string): Promise<Response>
  dispose(): Promise<void>
}
const database = createRequire(new URL('../../ai-database/package.json', import.meta.url))
const pool = database.resolve('@cloudflare/vitest-pool-workers/config')
const { Miniflare } = createRequire(pool)('miniflare') as {
  Miniflare: new (options: object) => Runtime
}

const WORKER = `
  import { getModel, withContext } from './context.ts'
  export default {
    async fetch() {
      const models = await Promise.all(['first', 'second'].map((model, index) =>
        withContext({ model }, async () => {
          await scheduler.wait(20 - index * 10)
          return getModel()
        })
      ))
      return Response.json(models)
    }
  }`

describe('withContext() in workerd', () => {
  let contents: string
  beforeAll(async () => {
    const bundle = await build({
      stdin: {
        contents: WORKER,
        resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
      },
      bundle: true,
      write: false,
      format: 'esm',
      external: ['node:*', 'async_hooks'],
    })
    contents = bundle.outputFiles[0]!.text
  })

  const run = async (compatibilityDate: string, compatibilityFlags: string[]) => {
    const runtime = new Miniflare({
      modules: [{ type: 'ESModule', path: 'worker.mjs', contents }],
      compatibilityDate,
      compatibilityFlags,
    })
    try {
      return await (await runtime.dispatchFetch('http://worker/')).json()
    } finally {
      await runtime.dispose()
    }
  }

  it.each([
    ['2023-06-01', ['nodejs_compat']],
    ['2024-09-01', ['nodejs_compat']],
    ['2024-09-01', ['nodejs_als']],
    ['2024-09-01', ['nodejs_compat_v2']],
    ['2025-01-20', ['nodejs_compat']],
    ['2025-09-01', ['nodejs_compat']],
  ])('keeps the settings of each call at %s with %j', async (date, flags) => {
    expect(await run(date, flags)).toEqual(['first', 'second'])
  })

  it('loses them after an await without a compatibility flag for AsyncLocalStorage', async () => {
    expect(await run('2025-09-01', [])).toEqual(['sonnet', 'sonnet'])
  })
})

describe('withContext() with a partial polyfill of getBuiltinModule()', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each([
    [
      'throws',
      () => {
        throw new Error('not implemented')
      },
    ],
    ['lacks AsyncLocalStorage', () => ({})],
  ])('works when it %s', async (_problem, getBuiltinModule) => {
    vi.spyOn(process, 'getBuiltinModule').mockImplementation(getBuiltinModule as never)
    vi.resetModules()
    const { getModel, withContext } = await import('../src/context.js')
    await vi.waitFor(async () => {
      const model = await withContext({ model: 'mine' }, async () => {
        await Promise.resolve()
        return getModel()
      })
      expect(model).toBe('mine')
    }, 10_000)
  })
})
