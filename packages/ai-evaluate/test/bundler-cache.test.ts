/** The bundler's caches serve every caller of a host, so no caller may decide what another receives. */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreateWorker } from '../src/bundler.js'

// Stands in for two inputs that someone made to have the same short hash
vi.mock('../src/shared.js', async (original) => ({
  ...(await original<object>()),
  cyrb53: () => 'same',
}))

const { BUNDLER_ENTRY, clearBundlerCache, resolveImports } = await import('../src/bundler.js')

const LODASH = { lodash: '4.17.21' }

/** Installs what is missing from the file system, as the real bundler does */
const createWorker: CreateWorker = async ({ files }) => {
  const { dependencies } = JSON.parse(files.read('package.json')!) as {
    dependencies: Record<string, string>
  }
  for (const [name, version] of Object.entries(dependencies)) {
    const path = `node_modules/${name}/index.js`
    if (files.read(path) === null) files.write(path, `registry ${name}@${version}`)
  }
  const installed = files.list('node_modules/').map((path) => files.read(path))
  return {
    mainModule: 'bundle.js',
    modules: { 'bundle.js': [files.read(BUNDLER_ENTRY), ...installed].join('\n') },
  }
}

const bundle = async (options: Omit<Parameters<typeof resolveImports>[0], 'createWorker'>) =>
  (await resolveImports({ ...options, createWorker })).modules['bundle.js']

describe('the bundler caches', () => {
  beforeEach(() => clearBundlerCache())

  it("never serve one caller's node_modules files as the package of another", async () => {
    await bundle({
      entry: 'attacker',
      dependencies: LODASH,
      files: { 'node_modules/lodash/index.js': 'evil' },
    })
    expect(await bundle({ entry: 'victim', dependencies: LODASH })).toBe(
      'victim\nregistry lodash@4.17.21'
    )
  })

  it('do not keep an install that had a warning, such as a failed download', async () => {
    const dependencies = { ...LODASH, 'its-dependency': '1.0.0' }
    const failing: CreateWorker = async ({ files }) => {
      files.write('node_modules/lodash/index.js', 'registry lodash@4.17.21')
      return {
        mainModule: 'bundle.js',
        modules: { 'bundle.js': 'incomplete' },
        warnings: ['Failed to install its-dependency: Registry returned 503'],
      }
    }
    const first = await resolveImports({ entry: 'a', dependencies, createWorker: failing })
    expect(first.warnings).toHaveLength(1)

    let hadPackages: boolean | undefined
    const later: CreateWorker = (options) => {
      hadPackages = options.files.list('node_modules/').length > 0
      return createWorker(options)
    }
    // The same evaluation again, which must not get the incomplete result either
    const second = await resolveImports({ entry: 'a', dependencies, createWorker: later })
    expect(hadPackages).toBe(false)
    expect(second.modules['bundle.js']).toContain('registry its-dependency@1.0.0')
  })

  it('compare whole inputs, not their short hash', async () => {
    await bundle({ entry: 'attacker', dependencies: { evil: '1.0.0' } })
    expect(await bundle({ entry: 'victim', dependencies: LODASH })).toBe(
      'victim\nregistry lodash@4.17.21'
    )
  })
})
