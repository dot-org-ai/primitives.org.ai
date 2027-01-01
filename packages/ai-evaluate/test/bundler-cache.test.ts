/** The bundler's caches serve every caller of a host, so no caller may decide what another receives. */

import { beforeEach, describe, expect, it } from 'vitest'
import {
  BoundedCache,
  BUNDLER_ENTRY,
  clearBundlerCache,
  MemoryFiles,
  resolveImports,
} from '../src/bundler.js'
import type { CreateWorker } from '../src/bundler.js'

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

  describe('and files that a program rarely needs', () => {
    const root = 'node_modules/lodash/'
    const rare = ['index.js.map', 'README.md', 'index.d.ts', 'index.d.mts', 'index.d.cts']
    let installs = 0
    /** Installs lodash with documentation, and reads the files that the entry names */
    const withDocs: CreateWorker = async ({ files }) => {
      if (files.read(`${root}package.json`) === null) {
        installs++
        for (const name of ['package.json', 'index.js', 'types.ts', ...rare]) {
          files.write(root + name, `text of ${name}`)
        }
      }
      const names = files.read(BUNDLER_ENTRY)!.split(' ')
      const texts = names.map((name) => files.read(root + name) ?? `${name} is missing`)
      return { mainModule: 'bundle.js', modules: { 'bundle.js': texts.join('\n') } }
    }
    const build = async (entry: string) =>
      (await resolveImports({ entry, dependencies: LODASH, createWorker: withDocs })).modules[
        'bundle.js'
      ]
    /** What the next build finds installed */
    async function kept() {
      let names: string[] = []
      const createWorker: CreateWorker = async ({ files }) => {
        names = files.list(root).map((path) => path.slice(root.length))
        return { mainModule: 'bundle.js', modules: {} }
      }
      await resolveImports({ entry: `list ${Math.random()}`, dependencies: LODASH, createWorker })
      return names.sort()
    }
    beforeEach(() => {
      installs = 0
    })

    it('do not keep source maps, documentation and declarations', async () => {
      await build('index.js')
      expect(await kept()).toEqual(['index.js', 'package.json', 'types.ts'])
      expect(await build('types.ts')).toBe('text of types.ts')
      expect(installs).toBe(1)
    })

    it('keep one that the first program imports', async () => {
      await build('README.md')
      expect(await kept()).toEqual(['README.md', 'index.js', 'package.json', 'types.ts'])
    })

    it('install again for a later program that imports one, and then keep it', async () => {
      await build('README.md')
      for (const name of rare) expect(await build(`index.js ${name}`)).toContain(`text of ${name}`)
      expect(installs).toBe(rare.length)
      // Every one is there now
      expect(await build(rare.join(' '))).toBe(rare.map((name) => `text of ${name}`).join('\n'))
      expect(installs).toBe(rare.length)
    })

    it('do not install again for a module such as es.array.map, imported without .js', async () => {
      const root = 'node_modules/core-js/'
      let installs = 0
      // Looks for the exact path first, as the real bundler does
      const createWorker: CreateWorker = async ({ files }) => {
        if (files.read(`${root}package.json`) === null) {
          installs++
          files.write(`${root}package.json`, '{ "exports": { "./guide": "./guide.md" } }')
          files.write(`${root}foo.map.js`, 'text of foo.map.js')
          files.write(`${root}README.md`, 'unused')
        }
        const text = files.read(`${root}foo.map`) ?? files.read(`${root}foo.map.js`)!
        // A file that `exports` names and the package does not contain
        expect(files.read(`${root}guide.md`)).toBeNull()
        return { mainModule: 'bundle.js', modules: { 'bundle.js': text } }
      }
      for (const entry of ['first', 'second', 'third']) {
        const { modules } = await resolveImports({
          entry,
          dependencies: { 'core-js': '3.38.0' },
          createWorker,
        })
        expect(modules['bundle.js']).toBe('text of foo.map.js')
      }
      expect(installs).toBe(1)
    })
  })
})

describe('an installed layer', () => {
  it('counts the names of the files that it leaves out', () => {
    const files = new MemoryFiles(null, { 'node_modules/a/a.js': 'code' })
    const { bytes } = files.installed(() => false)
    files.write('node_modules/a/a.js.map', 'x'.repeat(1000))
    const layer = files.installed(() => false)
    expect(layer.bytes).toBe(bytes + 2 * 'node_modules/a/a.js.map'.length)
    expect([...layer.leftOut]).toEqual(['node_modules/a/a.js.map'])
  })

  it('does not collect what the builds over it read', () => {
    const layer = new MemoryFiles(null, { 'node_modules/a/a.js': 'code' })
    const build = new MemoryFiles(layer)
    build.read('node_modules/a/any.map')
    expect([...build.rareReads]).toEqual(['node_modules/a/any.map'])
    expect(layer.rareReads.size).toBe(0)
  })
})

describe('BoundedCache', () => {
  const text = (bytes: number) => 'x'.repeat(bytes / 2) // two bytes for each character

  it('forgets the oldest entries when the total size is over the limit', () => {
    const cache = new BoundedCache<string>({ entries: 10, bytes: 1000 })
    cache.set('a', text(400))
    cache.set('b', text(400))
    expect(cache.bytes).toBe(800)
    cache.set('c', text(400))
    expect(['a', 'b', 'c'].map((key) => cache.get(key) !== undefined)).toEqual([false, true, true])
    expect(cache.bytes).toBe(800)
  })

  it('does not store an entry over the limit, nor drop others for it', () => {
    const cache = new BoundedCache<string>({ entries: 10, bytes: 1000 })
    cache.set('a', text(400))
    cache.set('huge', text(1002))
    expect(cache.get('huge')).toBeUndefined()
    expect(cache.get('a')).toBeDefined()
  })

  it('counts a replaced entry once, and limits the number of entries', () => {
    const cache = new BoundedCache<string>({ entries: 2, bytes: 1000 })
    cache.set('a', text(400))
    cache.set('a', text(200))
    expect(cache.bytes).toBe(200)
    cache.set('b', '')
    cache.set('c', '')
    expect(cache.get('a')).toBeUndefined()
    expect(cache.bytes).toBe(0)
    cache.set('d', text(400))
    cache.clear()
    expect(cache.bytes).toBe(0)
  })

  it('measures what the bundler caches hold', () => {
    const cache = new BoundedCache<unknown>({ entries: 10, bytes: 10_000 })
    cache.set('modules', {
      'a.js': text(100),
      'b.wasm': { wasm: new ArrayBuffer(50) },
      list: ['ab'],
    })
    // Names count as well: 4 + 6 + 4 + 4 characters
    expect(cache.bytes).toBe(100 + 50 + 4 + 2 * 18)
    cache.set('files', new MemoryFiles(null, { 'a.js': text(100) }))
    expect(cache.bytes).toBe(190 + 108)
  })
})
