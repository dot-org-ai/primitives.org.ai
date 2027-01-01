/**
 * The real npm registry and esm.sh, which the other tests replace with test/support/packages.ts.
 * Only `pnpm --filter ai-evaluate test:live` runs this. A failure means that one of them is down, or
 * answers in another way than the stand-in does.
 */
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { clearBundlerCache } from '../../src/bundler.js'
import { evaluate } from '../../src/evaluate.js'
import { servePackages } from '../support/packages.js'

const LODASH = { lodash: '4.17.21' }
const script = "import _ from 'lodash'; return [_.VERSION, _.chunk([1, 2, 3], 2)]"

beforeEach(() => clearBundlerCache())

describe('the real services', () => {
  it.each([
    ['npm', true],
    ['esm.sh', false],
  ])('run lodash from %s', async (_name, bundler) => {
    const result = await evaluate({ script, dependencies: LODASH, bundler }, env)
    expect(result.error).toBeUndefined()
    expect(result.value).toEqual(['4.17.21', [[1, 2], [3]]])
    expect(result.logs).toEqual([])
  })
})

describe('the stand-in answers like the real services', () => {
  const realFetch = globalThis.fetch
  servePackages()

  const both = async (url: string) => {
    const [real, standIn] = await Promise.all([realFetch(url), fetch(url)])
    expect(standIn.status).toBe(real.status)
    return [await real.text(), await standIn.text()] as const
  }

  it.each([
    'https://esm.sh/lodash@4.17.21?bundle', // A stub that names the bundle
    'https://esm.sh/this-package-does-not-exist-ai-evaluate@1.0.0?bundle',
    'https://registry.npmjs.org/this-package-does-not-exist-ai-evaluate',
  ])('for %s', async (url) => {
    const [real, standIn] = await both(url)
    expect(standIn).toBe(real)
  })

  it('for the metadata of a package', async () => {
    const [real, standIn] = (await both('https://registry.npmjs.org/lodash')).map((text) => {
      const { name, versions } = JSON.parse(text) as {
        name: string
        versions: Record<string, { version: string; main: string; dist: { tarball: string } }>
      }
      const { version, main, dist } = versions['4.17.21']!
      return { name, version, main, tarball: dist.tarball }
    })
    expect(standIn).toEqual(real)
  })
})
