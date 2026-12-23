/** What the host fetches from esm.sh for a sandbox, which must never be a URL of the caller's choice. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearBundlerCache, overrideBundler } from '../src/bundler.js'
import { evaluate } from '../src/evaluate.js'
import { parseImportSpecifier } from '../src/shared.js'

const responses = new Map<string, () => Response>()
const requested: string[] = []
const loader = {
  load: () => {
    throw new Error('loaded')
  },
  get: () => {
    throw new Error('loaded')
  },
}

const run = (options: object) =>
  evaluate({ script: 'return 1', bundler: false, ...options }, { loader } as never)

beforeEach(() => {
  clearBundlerCache()
  requested.length = 0
  responses.clear()
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    let url = String(input)
    for (;;) {
      if (requested.length > 20) throw new TypeError('redirect count exceeded')
      requested.push(url)
      const response = responses.get(url)?.() ?? new Response('not found', { status: 404 })
      const location = response.headers.get('location')
      if (!location || init?.redirect === 'manual') return response
      url = new URL(location, url).href
    }
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  overrideBundler(null)
})

const PACKAGE = 'https://esm.sh/is-number@7.0.0?bundle'
const redirect = (location: string) => () =>
  new Response(null, { status: 302, headers: { location } })

describe('esm.sh fallback', () => {
  it('follows a stub and a redirect within esm.sh', async () => {
    responses.set(PACKAGE, redirect('/is-number@7.0.0/stub.mjs'))
    responses.set(
      'https://esm.sh/is-number@7.0.0/stub.mjs',
      () => new Response('export * from "/is-number@7.0.0/bundle.mjs"')
    )
    responses.set(
      'https://esm.sh/is-number@7.0.0/bundle.mjs',
      () => new Response('export default 1')
    )
    const result = await run({ dependencies: { 'is-number': '7.0.0' } })
    expect(result.error).toBe('loaded')
    expect(requested).toHaveLength(3)
  })

  it('follows a redirect to a subdomain of esm.sh', async () => {
    responses.set(PACKAGE, redirect('https://cdn.esm.sh/is-number@7.0.0/bundle.mjs'))
    responses.set(
      'https://cdn.esm.sh/is-number@7.0.0/bundle.mjs',
      () => new Response('export default 1')
    )
    expect((await run({ dependencies: { 'is-number': '7.0.0' } })).error).toBe('loaded')
  })

  it.each(['https', 'http'])('bundles an import from %s://cdn.esm.sh', async (protocol) => {
    responses.set(
      'https://cdn.esm.sh/is-number@7.0.0?bundle',
      () => new Response('export * from "/is-number@7.0.0/bundle.mjs"')
    )
    responses.set(
      'https://cdn.esm.sh/is-number@7.0.0/bundle.mjs',
      () => new Response('export default 1')
    )
    const result = await run({ imports: [`${protocol}://cdn.esm.sh/is-number@7.0.0`] })
    expect(result.error).toBe('loaded')
    expect(requested).toHaveLength(2)
  })

  it.each([
    ['a host that ends like esm.sh', redirect('https://evil-esm.sh/x')],
    ['a host that starts like esm.sh', redirect('https://cdn.esm.sh.any.host/x')],
    ['another port of esm.sh', redirect('https://cdn.esm.sh:8443/x')],
    ['a subdomain over http', redirect('http://cdn.esm.sh/x')],
    ['a stub', () => new Response('export * from "//any.host/x"')],
    ['a stub with a backslash', () => new Response('export * from "/\\any.host/x"')],
    ['a redirect', redirect('https://any.host/x')],
    ['a redirect to http', redirect('http://esm.sh/x')],
  ])('does not follow %s to another origin', async (_name, response) => {
    responses.set(PACKAGE, response)
    const result = await run({ dependencies: { 'is-number': '7.0.0' } })
    expect(result.error).toMatch(/outside https:\/\/esm\.sh/)
    expect(requested).toEqual([PACKAGE])
  })

  it('gives up on endless redirects', async () => {
    responses.set(PACKAGE, redirect(PACKAGE))
    expect((await run({ dependencies: { 'is-number': '7.0.0' } })).error).toMatch(/redirects/)
    expect(requested.length).toBeLessThan(10)
  })

  it.each(['7.0.0/evil.js?raw', '7.0.0\\evil.js', '7.0.0?raw', '7.0.0#x', '7.0.0%2fevil.js'])(
    'refuses the version %s before any request',
    async (version) => {
      expect(parseImportSpecifier(`is-number@${version}`)).toBeNull()
      expect((await run({ dependencies: { 'is-number': version } })).error).toMatch(/version/)
      expect((await run({ imports: [`is-number@${version}`] })).success).toBe(false)
      expect(requested).toEqual([])
    }
  )

  it.each(['4.17.21', '^4', '~1.2', '>=1.2.3-beta.1', '1.x||2.x', '*', 'latest', '1.0.0+build'])(
    'accepts the version %s',
    (version) => expect(parseImportSpecifier(`a@${version}`)).toEqual({ name: 'a', version })
  )
})

describe('a bundler error', () => {
  const failure = (file: string, text: string) =>
    overrideBundler(async () => {
      throw Object.assign(new Error('Build failed'), {
        errors: [{ text, location: { file, lineText: 'const = ;' } }],
      })
    })
  const options = { bundler: true, dependencies: { 'is-number': '7.0.0' } }

  it("in the caller's own code is reported without asking esm.sh", async () => {
    failure('virtual:index.js', 'Expected identifier but found "="')
    expect((await run(options)).error).toBe(
      'SyntaxError: Expected identifier but found "=" (const = ;)'
    )
    expect(requested).toEqual([])
  })

  it('about a missing export of a package falls back to esm.sh', async () => {
    // The bundler has one version of each package, so the right one can be missing
    failure(
      'virtual:index.js',
      'No matching export in "virtual:node_modules/is-number/index.js" for import "x"'
    )
    responses.set(PACKAGE, () => new Response('export default 1'))
    expect((await run(options)).error).toBe('loaded')
    expect(requested).toEqual([PACKAGE])
  })

  it("about a missing export of the caller's own module does not", async () => {
    failure('virtual:index.js', 'No matching export in "virtual:own.js" for import "x"')
    expect((await run(options)).error).toMatch(/^SyntaxError: No matching export/)
    expect(requested).toEqual([])
  })

  it('in a package still falls back to esm.sh', async () => {
    failure('virtual:node_modules/is-number/index.js', 'Unexpected "x"')
    responses.set(PACKAGE, () => new Response('export default 1'))
    expect((await run(options)).error).toBe('loaded')
    expect(requested).toEqual([PACKAGE])
  })

  it('is in the logs, without the secrets of an address, when esm.sh fails too', async () => {
    overrideBundler(async () => {
      throw new Error('no answer from https://me:secret1@npm.test/a.tgz?token=secret2#secret3')
    })
    const result = await run(options)
    expect(result.error).toMatch(/Failed to fetch dependency is-number@7.0.0: .*404/)
    expect(result.logs.map(({ message }) => message)).toEqual([
      '[ai-evaluate] bundler failed (no answer from https://npm.test/a.tgz); ' +
        'dependencies resolved from esm.sh instead',
    ])
  })
})
