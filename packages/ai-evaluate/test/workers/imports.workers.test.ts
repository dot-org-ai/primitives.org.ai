/**
 * `dependencies` + real `import` syntax, resolved by @cloudflare/worker-bundler
 * inside workerd (the only runtime it loads in) and run against the real
 * `worker_loaders` binding. The registry and esm.sh are test/support/packages.ts, which also shows
 * what they were asked for. test/live/packages.live.test.ts runs against the real ones.
 */
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { env } from 'cloudflare:test'
import { describe, it, expect, beforeEach } from 'vitest'
import { evaluate, buildWorkerCode } from '../../src/evaluate.js'
import { resolveImports, clearBundlerCache, loadBundler } from '../../src/bundler.js'
import { PACKAGE_JSON_MODULE, workerCodeId } from '../../src/shared.js'
import { servePackages, tarballUrl } from '../support/packages.js'

const LODASH = { lodash: '4.17.21' }
const METADATA = 'https://registry.npmjs.org/lodash'
const TARBALL = 'https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz'
const ESM_SH = 'https://esm.sh/lodash@4.17.21?bundle'
const ESM_SH_BUNDLE = 'https://esm.sh/lodash@4.17.21/es2022/lodash.bundle.mjs'

describe('dependencies (workerd, @cloudflare/worker-bundler)', () => {
  const { requests, reply } = servePackages()
  beforeEach(() => clearBundlerCache())

  const warnings = (result: Awaited<ReturnType<typeof evaluate>>) =>
    result.logs.filter((log) => log.level === 'warn').map((log) => log.message)

  it('the bundler loads in this runtime', async () => {
    await expect(loadBundler()).resolves.toBeTypeOf('function')
  })

  it('module imports a dependency with real import syntax', async () => {
    const result = await evaluate(
      {
        module: "import { chunk } from 'lodash'; export const c = chunk([1, 2, 3], 2)",
        script: 'return c',
        dependencies: LODASH,
      },
      env
    )
    expect(result.error).toBeUndefined()
    expect(result.success).toBe(true)
    expect(result.value).toEqual([[1, 2], [3]])
    // Resolved by the bundler: no fallback warning in the logs, and nothing asked of esm.sh
    expect(warnings(result)).toEqual([])
    expect(requests).toEqual([METADATA, TARBALL])
  }, 60000)

  it('script imports are hoisted too', async () => {
    const result = await evaluate(
      { script: "import _ from 'lodash'; return _.sum([1, 2, 3])", dependencies: LODASH },
      env
    )
    expect(result.error).toBeUndefined()
    expect(result.value).toBe(6)
  }, 60000)

  it('the full template (tests) bundles with capnweb kept as a sibling module', async () => {
    const result = await evaluate(
      {
        module: "import { chunk } from 'lodash'; export const c = chunk([1, 2, 3, 4], 2)",
        tests: `
          describe('chunk', () => {
            it('splits', () => { expect(c).toEqual([[1, 2], [3, 4]]) })
          })
        `,
        dependencies: LODASH,
      },
      env
    )
    expect(result.error).toBeUndefined()
    expect(result.success).toBe(true)
    expect(result.testResults?.passed).toBe(1)
    expect(result.testResults?.failed).toBe(0)
  }, 60000)

  it('legacy imports: bare specifiers become dependencies and globals', async () => {
    const result = await evaluate(
      { imports: ['lodash@4.17.21'], script: 'return _.chunk([1, 2], 1)' },
      env
    )
    expect(result.error).toBeUndefined()
    expect(result.value).toEqual([[1], [2]])
    expect(requests).toEqual([METADATA, TARBALL])
  }, 60000)

  it.each([
    ['script', { script: "import { VERSION } from 'lodash'; return VERSION" }],
    [
      'module',
      { module: "import { VERSION } from 'lodash'; export const v = VERSION", script: 'return v' },
    ],
  ])(
    'an undeclared import in a %s resolves at latest with a warning',
    async (_name, options) => {
      const result = await evaluate(options, env)
      expect(result.error).toBeUndefined()
      expect(result.value).toBe('4.18.1')
      expect(requests).toEqual([METADATA, tarballUrl('lodash', '4.18.1')])
      expect(warnings(result)).toEqual([expect.stringMatching(/not declared/)])
    },
    60000
  )

  it.each([
    ['1.0.0', '1.0.0'],
    ['~1.0.0', '1.0.5'],
    ['^1.0.0', '1.2.0'],
    ['latest', '1.2.0'],
    ['*', '1.2.0'],
    ['next', '2.0.0-beta.1'],
  ])(
    'installs for the version %s the release %s',
    async (range, version) => {
      const result = await evaluate(
        {
          script: "import version from 'fixture-versions'; return version",
          dependencies: { 'fixture-versions': range },
        },
        env
      )
      expect(result.error).toBeUndefined()
      expect(result.value).toBe(version)
      expect(requests.at(-1)).toBe(tarballUrl('fixture-versions', version))
      expect(requests).toHaveLength(2)
    },
    60000
  )

  it('installs a scoped package and what it depends on', async () => {
    const result = await evaluate(
      {
        script: "import name from '@fixture/parent'; return name",
        dependencies: { '@fixture/parent': '1.0.0' },
      },
      env
    )
    expect(result.error).toBeUndefined()
    expect(result.value).toBe('parent of 1.0.5')
    expect(requests).toEqual([
      'https://registry.npmjs.org/@fixture%2Fparent',
      'https://registry.npmjs.org/@fixture/parent/-/parent-1.0.0.tgz',
      'https://registry.npmjs.org/fixture-versions',
      'https://registry.npmjs.org/fixture-versions/-/fixture-versions-1.0.5.tgz',
    ])
  }, 60000)

  it('the bundled spec carries package.json and no bare specifier', async () => {
    const code = await buildWorkerCode({
      module: "import { chunk } from 'lodash'; export const c = chunk([1], 1)",
      script: 'return c',
      dependencies: LODASH,
    })
    expect(code.modules[PACKAGE_JSON_MODULE]).toEqual({ json: { dependencies: LODASH } })
    const main = code.modules[code.mainModule]
    expect(typeof main).toBe('string')
    expect(main as string).not.toMatch(/from\s*['"]lodash['"]/)
    expect(main as string).toContain('chunk')
  }, 60000)

  it('is content-addressed by dependency version', async () => {
    const spec = (version: string) =>
      buildWorkerCode({
        script: "import _ from 'lodash'; return 1",
        dependencies: { lodash: version },
      })
    const a = workerCodeId(await spec('4.17.21'))
    const b = workerCodeId(await spec('4.17.20'))
    expect(a).not.toBe(b)
    expect(workerCodeId(await spec('4.17.21'))).toBe(a)
    // Each version is installed once, and the third spec asks for nothing
    expect(requests).toEqual([METADATA, TARBALL, METADATA, tarballUrl('lodash', '4.17.20')])
  }, 120000)

  it('caches resolved modules and installed node_modules by dependencies', async () => {
    const entry =
      "import { chunk } from 'lodash'; export default { fetch() { return Response.json(chunk([1, 2], 1)) } }"
    const first = await resolveImports({ entry, dependencies: LODASH })
    expect(requests).toEqual([METADATA, TARBALL])
    const again = await resolveImports({ entry, dependencies: LODASH })
    expect(again.cached).toBe(true)
    expect(again.modules).toEqual(first.modules)
    // A new entry over the same dependencies bundles from the cached install
    const other = await resolveImports({
      entry: entry.replace('[1, 2]', '[3]'),
      dependencies: LODASH,
    })
    expect(other.cached).toBe(false)
    expect(Object.keys(other.modules)).toEqual(Object.keys(first.modules))
    expect(requests).toHaveLength(2)
  }, 60000)

  it('bundler: false takes the esm.sh fallback (warning-free, same result)', async () => {
    const result = await evaluate(
      {
        module: "import { chunk } from 'lodash'; export const c = chunk([1, 2, 3], 2)",
        script: 'return c',
        dependencies: LODASH,
        bundler: false,
      },
      env
    )
    expect(result.error).toBeUndefined()
    expect(result.value).toEqual([[1, 2], [3]])
    expect(warnings(result)).toEqual([])
    // The answer to the first address is a stub that names the second
    expect(requests).toEqual([ESM_SH, ESM_SH_BUNDLE])
  }, 60000)

  it('the esm.sh fallback follows a redirect', async () => {
    reply(
      ESM_SH,
      () => new Response(null, { status: 302, headers: { location: '/lodash@4.17.20' } })
    )
    const result = await evaluate(
      {
        script: "import { VERSION } from 'lodash'; return VERSION",
        dependencies: LODASH,
        bundler: false,
      },
      env
    )
    expect(result.error).toBeUndefined()
    expect(result.value).toBe('4.17.20')
    expect(requests).toEqual([
      ESM_SH,
      'https://esm.sh/lodash@4.17.20',
      'https://esm.sh/lodash@4.17.20/es2022/lodash.bundle.mjs',
    ])
  }, 60000)

  // A failed install is a warning of the bundler, which leaves the import in the code. So the sandbox
  // does not start, and esm.sh is asked only when the bundler itself fails (test/imports.test.ts).
  it.each([
    ['the registry', [METADATA]],
    ['the archive', [METADATA, TARBALL]],
  ])(
    'does not keep an install when %s answered 503',
    async (_name, asked) => {
      const options = {
        script: "import { VERSION } from 'lodash'; return VERSION",
        dependencies: LODASH,
      }
      reply(asked.at(-1)!, () => new Response('down', { status: 503 }))
      const failed = await evaluate(options, env)
      expect(failed.success).toBe(false)
      expect(failed.error).toMatch(/No such module "lodash"[^]*Failed to install lodash: .*503/)
      expect(warnings(failed)).toEqual([
        expect.stringMatching(/^\[ai-evaluate\] bundler: Failed to install lodash: .*503/),
      ])
      expect(requests).toEqual(asked)

      requests.length = 0
      const { warnings: reasons } = await resolveImports({
        entry: "import 'lodash'",
        dependencies: LODASH,
      })
      expect(reasons).toEqual([expect.stringMatching(/^Failed to install lodash: .*503/)])
      expect(requests).toEqual(asked)
    },
    60000
  )

  it('installs again after a 503', async () => {
    const options = {
      script: "import { VERSION } from 'lodash'; return VERSION",
      dependencies: LODASH,
    }
    reply(TARBALL, () => new Response('down', { status: 503 }), { once: true })
    expect((await evaluate(options, env)).success).toBe(false)
    expect((await evaluate(options, env)).value).toBe('4.17.21')
    expect(requests).toEqual([METADATA, TARBALL, METADATA, TARBALL])
  }, 60000)

  it('leaves out the secrets of an address when it says why an install failed', async () => {
    const archive = 'https://me:secret1@registry.npmjs.org/files/lodash.tgz?token=secret2'
    const version = { name: 'lodash', version: '4.17.21', dist: { tarball: archive } }
    reply(METADATA, () => Response.json({ name: 'lodash', versions: { '4.17.21': version } }))
    reply(archive, () => new Response('down', { status: 503 }))
    const result = await evaluate({ script: "import 'lodash'", dependencies: LODASH }, env)
    expect(requests).toEqual([METADATA, archive])
    expect(result.error).toMatch(/Failed to install lodash: .*503/)
    expect(JSON.stringify(result)).not.toMatch(/secret/)
  }, 60000)

  it.each([
    ['a package', 'this-package-does-not-exist-ai-evaluate', '1.0.0', /returned 404/],
    [
      'a version',
      'fixture-versions',
      '9.9.9',
      /Could not resolve version|Version 9\.9\.9 not found/,
    ],
  ])(
    'reports %s that does not exist as an error result',
    async (_name, name, version, reason) => {
      const options = {
        script: `import x from '${name}'; return x`,
        dependencies: { [name]: version },
      }
      const result = await evaluate(options, env)
      expect(result.success).toBe(false)
      expect(result.error).toContain(`No such module "${name}"`)
      expect(result.error).toMatch(reason)
      expect(warnings(result)).toEqual([expect.stringMatching(reason)])
      expect(requests).toEqual([`https://registry.npmjs.org/${name}`])

      const fallback = await evaluate({ ...options, bundler: false }, env)
      expect(fallback.error).toBe(
        `Failed to fetch dependency ${name}@${version}: ` +
          `Failed to fetch https://esm.sh/${name}@${version}?bundle: 404`
      )
    },
    60000
  )
})
