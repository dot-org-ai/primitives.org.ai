/** The bundler's caches serve every caller of a host, so no caller may decide what another receives. */

import { beforeEach, describe, expect, it, vi } from 'vitest'

// Stands in for two inputs that someone made to have the same short hash
vi.mock('../src/shared.js', async (original) => ({
  ...(await original<typeof import('../src/shared.js')>()),
  cyrb53: () => 'same',
}))

const { BUNDLER_ENTRY, clearBundlerCache, resolveImports } = await import('../src/bundler.js')
type CreateWorker = import('../src/bundler.js').CreateWorker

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

  it('compare whole inputs, not their short hash', async () => {
    await bundle({ entry: 'attacker', dependencies: { evil: '1.0.0' } })
    expect(await bundle({ entry: 'victim', dependencies: LODASH })).toBe(
      'victim\nregistry lodash@4.17.21'
    )
  })
})
