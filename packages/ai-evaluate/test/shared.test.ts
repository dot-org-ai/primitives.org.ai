import { createHash } from 'node:crypto'
import { describe, it, expect, vi } from 'vitest'
import {
  matchesDomainPattern,
  isDomainAllowed,
  sha256,
  workerCodeId,
  stableStringify,
  parseImportSpecifier,
  partitionImports,
  extractPackageName,
  packageJsonModule,
  PACKAGE_JSON_MODULE,
  publicText,
} from '../src/shared.js'
import {
  createOutboundGateway,
  outboundPolicy,
  gatewayFromProps,
  registerInterceptor,
  releaseInterceptor,
  lendInterceptor,
  registeredInterceptorCount,
  loopbackOutboundGateway,
  blockedHostError,
  INTERCEPTOR_UNAVAILABLE_ERROR,
  FACET_INTERCEPTOR_UNAVAILABLE_ERROR,
} from '../src/outbound.js'
import { buildWorkerCode } from '../src/evaluate.js'
import type { WorkerCode } from '../src/types.js'

describe('domain matching utilities', () => {
  describe('matchesDomainPattern', () => {
    describe('exact matching', () => {
      it('matches exact domain', () => {
        expect(matchesDomainPattern('api.example.com', 'api.example.com')).toBe(true)
      })

      it('does not match different domains', () => {
        expect(matchesDomainPattern('api.example.com', 'other.example.com')).toBe(false)
      })

      it('is case-insensitive', () => {
        expect(matchesDomainPattern('API.EXAMPLE.COM', 'api.example.com')).toBe(true)
        expect(matchesDomainPattern('api.example.com', 'API.EXAMPLE.COM')).toBe(true)
      })
    })

    describe('wildcard matching', () => {
      it('matches subdomain with wildcard pattern', () => {
        expect(matchesDomainPattern('api.example.com', '*.example.com')).toBe(true)
        expect(matchesDomainPattern('data.example.com', '*.example.com')).toBe(true)
        expect(matchesDomainPattern('nested.api.example.com', '*.example.com')).toBe(true)
      })

      it('matches root domain with wildcard pattern', () => {
        // Wildcard also matches the root domain itself
        expect(matchesDomainPattern('example.com', '*.example.com')).toBe(true)
      })

      it('does not match unrelated domains with wildcard', () => {
        expect(matchesDomainPattern('api.other.com', '*.example.com')).toBe(false)
        expect(matchesDomainPattern('example.com.evil.com', '*.example.com')).toBe(false)
      })

      it('wildcard is case-insensitive', () => {
        expect(matchesDomainPattern('API.EXAMPLE.COM', '*.example.com')).toBe(true)
        expect(matchesDomainPattern('api.example.com', '*.EXAMPLE.COM')).toBe(true)
      })
    })
  })

  describe('isDomainAllowed', () => {
    it('returns true for allowed exact domain', () => {
      expect(isDomainAllowed('https://api.example.com/path', ['api.example.com'])).toBe(true)
    })

    it('returns false for non-allowed domain', () => {
      expect(isDomainAllowed('https://blocked.com/path', ['api.example.com'])).toBe(false)
    })

    it('returns true for domain matching wildcard', () => {
      expect(isDomainAllowed('https://api.example.com/path', ['*.example.com'])).toBe(true)
    })

    it('supports multiple allowed domains', () => {
      const allowed = ['api.example.com', '*.trusted.com', 'data.org']
      expect(isDomainAllowed('https://api.example.com/path', allowed)).toBe(true)
      expect(isDomainAllowed('https://any.trusted.com/path', allowed)).toBe(true)
      expect(isDomainAllowed('https://data.org/path', allowed)).toBe(true)
      expect(isDomainAllowed('https://blocked.com/path', allowed)).toBe(false)
    })

    it('returns false for invalid URLs', () => {
      expect(isDomainAllowed('not-a-url', ['api.example.com'])).toBe(false)
    })

    it('returns false for empty allowlist', () => {
      expect(isDomainAllowed('https://example.com', [])).toBe(false)
    })

    it('handles URLs with ports', () => {
      expect(isDomainAllowed('https://api.example.com:8080/path', ['api.example.com'])).toBe(true)
    })

    it('handles URLs with authentication', () => {
      expect(isDomainAllowed('https://user:pass@api.example.com/path', ['api.example.com'])).toBe(
        true
      )
    })
  })
})

describe('outbound gateway (src/outbound.ts)', () => {
  /** An upstream that never touches the network: records the request, answers 200 */
  function upstreamMock() {
    const forwarded: string[] = []
    const upstream = async (request: Request) => {
      forwarded.push(`${request.method} ${request.url}`)
      return new Response(`upstream ${new URL(request.url).hostname}`, { status: 200 })
    }
    return { upstream, forwarded }
  }

  describe('createOutboundGateway', () => {
    it('is Fetcher-shaped: rejects a host outside the allowlist and forwards one inside', async () => {
      const { upstream, forwarded } = upstreamMock()
      const gateway = createOutboundGateway(['a.com'], undefined, upstream)
      expect(typeof gateway.fetch).toBe('function')

      await expect(gateway.fetch(new Request('https://evil.com/x'))).rejects.toThrow(
        'Network access blocked: domain not in allowlist. Attempted: evil.com'
      )
      expect(forwarded).toEqual([])

      const response = await gateway.fetch(new Request('https://a.com/x'))
      expect(response.status).toBe(200)
      expect(await response.text()).toBe('upstream a.com')
      expect(forwarded).toEqual(['GET https://a.com/x'])
    })

    it('forwards with redirect: manual by default, so the gateway never follows a redirect itself', async () => {
      const seen: Request[] = []
      const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        seen.push(input as Request)
        return new Response(null, { status: 302, headers: { location: 'https://evil.com/' } })
      })
      try {
        const gateway = createOutboundGateway(['a.com'])
        const response = await gateway.fetch(new Request('https://a.com/r', { redirect: 'follow' }))
        expect(response.status).toBe(302)
        expect(seen).toHaveLength(1)
        expect(seen[0]!.redirect).toBe('manual')
        expect(seen[0]!.url).toBe('https://a.com/r')
      } finally {
        spy.mockRestore()
      }
    })

    it('accepts a URL string with init, like fetch', async () => {
      const { upstream, forwarded } = upstreamMock()
      const gateway = createOutboundGateway(['a.com'], undefined, upstream)
      await gateway.fetch('https://a.com/post', { method: 'POST', body: 'x' })
      expect(forwarded).toEqual(['POST https://a.com/post'])
      await expect(gateway.fetch('https://b.com/')).rejects.toThrow(/not in allowlist/)
    })

    it('uses isDomainAllowed: wildcards admit subdomains and the apex, nothing else', async () => {
      const { upstream, forwarded } = upstreamMock()
      const gateway = createOutboundGateway(['*.example.com'], undefined, upstream)
      await gateway.fetch('https://api.example.com/')
      await gateway.fetch('https://example.com/')
      await expect(gateway.fetch('https://notexample.com/')).rejects.toThrow(/not in allowlist/)
      await expect(gateway.fetch('https://example.com.evil.test/')).rejects.toThrow(
        /Attempted: example.com.evil.test/
      )
      expect(forwarded).toEqual(['GET https://api.example.com/', 'GET https://example.com/'])
    })

    it('an empty allowlist blocks every host; null restricts none', async () => {
      const { upstream, forwarded } = upstreamMock()
      await expect(
        createOutboundGateway([], undefined, upstream).fetch('https://a.com/')
      ).rejects.toThrow(/not in allowlist/)
      await createOutboundGateway(null, undefined, upstream).fetch('https://anything.test/')
      expect(forwarded).toEqual(['GET https://anything.test/'])
    })

    it('does not mutate or share the allowlist it was given', async () => {
      const { upstream } = upstreamMock()
      const hosts = ['a.com']
      const gateway = createOutboundGateway(hosts, undefined, upstream)
      hosts.push('evil.com')
      await expect(gateway.fetch('https://evil.com/')).rejects.toThrow(/not in allowlist/)
    })

    it('uses the default upstream (global fetch) when none is given', () => {
      expect(() => createOutboundGateway(['a.com'])).not.toThrow()
    })
  })

  describe('outboundRpc through the gateway', () => {
    it('is asked first: a Response answers the request, null declines it to the allowlist', async () => {
      const { upstream, forwarded } = upstreamMock()
      const asked: string[] = []
      const outboundRpc = (url: string) => {
        asked.push(url)
        return url.startsWith('https://rpc.test') ? new Response('rpc', { status: 201 }) : null
      }
      const gateway = createOutboundGateway(['a.com'], outboundRpc, upstream)

      const served = await gateway.fetch('https://rpc.test/call')
      expect(served.status).toBe(201)
      await gateway.fetch('https://a.com/')
      await expect(gateway.fetch('https://evil.com/')).rejects.toThrow(/not in allowlist/)

      expect(asked).toEqual(['https://rpc.test/call', 'https://a.com/', 'https://evil.com/'])
      expect(forwarded).toEqual(['GET https://a.com/'])
    })

    it('hands the interceptor a clone, so a declined request still has its body', async () => {
      const bodies: string[] = []
      const upstream = async (request: Request) => new Response(await request.text())
      const outboundRpc = async (_url: string, request: Request) => {
        bodies.push(await request.text())
        return null
      }
      const gateway = createOutboundGateway(null, outboundRpc, upstream)
      const response = await gateway.fetch('https://a.com/', { method: 'POST', body: 'payload' })
      expect(await response.text()).toBe('payload')
      expect(bodies).toEqual(['payload'])
    })
  })

  describe('outboundPolicy', () => {
    it('refuses a fetch that is not a FetchConfig, also for buildWorkerCode()', async () => {
      const error = 'fetch must be true, false, null or an array of host patterns'
      for (const value of [() => null, Symbol('no'), 'a.com', {}, ['']]) {
        const fetch = value as unknown as false
        expect(() => outboundPolicy({ fetch })).toThrow(error)
        await expect(buildWorkerCode({ script: 'return 1', fetch })).rejects.toThrow(error)
      }
    })

    it('an allowlist always needs the gateway', () => {
      expect(outboundPolicy({ fetch: ['a.com'] })).toEqual({ allowlist: ['a.com'] })
      expect(outboundPolicy({ fetch: ['a.com'], outboundRpc: () => null })).toEqual({
        allowlist: ['a.com'],
      })
    })

    it('without outboundRpc, true / false / null / absent need no gateway', () => {
      expect(outboundPolicy({})).toBeNull()
      expect(outboundPolicy({ fetch: true })).toBeNull()
      expect(outboundPolicy({ fetch: false })).toBeNull()
      expect(outboundPolicy({ fetch: null })).toBeNull()
    })

    it('outboundRpc needs the gateway: blocking all else under false, restricting none under true', () => {
      const outboundRpc = () => null
      expect(outboundPolicy({ fetch: false, outboundRpc })).toEqual({ allowlist: [] })
      expect(outboundPolicy({ fetch: null, outboundRpc })).toEqual({ allowlist: [] })
      expect(outboundPolicy({ fetch: true, outboundRpc })).toEqual({ allowlist: null })
      expect(outboundPolicy({ outboundRpc })).toEqual({ allowlist: null })
    })
  })

  describe('interceptor registry (what the OutboundGateway entrypoint resolves from props)', () => {
    it('registers for the duration of an evaluation and resolves by id', async () => {
      const before = registeredInterceptorCount()
      const id = registerInterceptor(() => new Response('hit'))
      expect(registeredInterceptorCount()).toBe(before + 1)
      const gateway = gatewayFromProps({ allowlist: [], interceptor: id })
      expect(await (await gateway.fetch('https://anything.test/')).text()).toBe('hit')
      releaseInterceptor(id)
      expect(registeredInterceptorCount()).toBe(before)
      releaseInterceptor(id) // idempotent
      expect(registeredInterceptorCount()).toBe(before)
    })

    it('fails closed when props name an interceptor this isolate does not hold', () => {
      expect(() => gatewayFromProps({ allowlist: null, interceptor: 'not-registered' })).toThrow(
        INTERCEPTOR_UNAVAILABLE_ERROR
      )
    })

    it('gives the interceptor of a facet back once for each evaluation', () => {
      const interceptor = () => new Response('hit')
      const props = { allowlist: [], facet: 'facet-of-this-test' }
      const first = lendInterceptor(props.facet, interceptor)
      const second = lendInterceptor(props.facet, interceptor)
      first()
      first()
      expect(() => gatewayFromProps(props)).not.toThrow()
      second()
      expect(() => gatewayFromProps(props)).toThrow(FACET_INTERCEPTOR_UNAVAILABLE_ERROR)
    })

    it('props without an interceptor build a plain allowlist gateway', async () => {
      const gateway = gatewayFromProps({ allowlist: ['a.com'] })
      await expect(gateway.fetch('https://b.com/')).rejects.toThrow(/not in allowlist/)
    })
  })

  describe('loopbackOutboundGateway', () => {
    it('resolves to null outside workerd (no cloudflare:workers loopback bindings)', async () => {
      expect(await loopbackOutboundGateway()).toBeNull()
    })
  })

  describe('blockedHostError', () => {
    it('names the attempted host, or the raw input when it is not a URL', () => {
      expect(blockedHostError('https://user:pw@evil.com:8443/p?q').message).toBe(
        'Network access blocked: domain not in allowlist. Attempted: evil.com'
      )
      expect(blockedHostError('not a url').message).toContain('Attempted: not a url')
    })
  })
})

describe('import specifiers', () => {
  it('parseImportSpecifier splits name and version', () => {
    expect(parseImportSpecifier('lodash')).toEqual({ name: 'lodash', version: 'latest' })
    expect(parseImportSpecifier('lodash@4.17.21')).toEqual({ name: 'lodash', version: '4.17.21' })
    expect(parseImportSpecifier('@scope/pkg')).toEqual({ name: '@scope/pkg', version: 'latest' })
    expect(parseImportSpecifier('@scope/pkg@1.0.0')).toEqual({
      name: '@scope/pkg',
      version: '1.0.0',
    })
    expect(parseImportSpecifier('pkg@^4')).toEqual({ name: 'pkg', version: '^4' })
  })

  it('parseImportSpecifier rejects URLs, paths, subpaths and malformed names', () => {
    for (const bad of [
      'https://esm.sh/lodash',
      './local.js',
      'lodash/fp',
      'Lodash',
      '',
      '@scope',
      'lodash@',
      'a b',
    ]) {
      expect(parseImportSpecifier(bad)).toBeNull()
    }
  })

  it('partitionImports splits bare specifiers (as dependencies) from URLs', () => {
    expect(
      partitionImports(['lodash@4.17.21', 'https://esm.sh/zod@3', '@scope/pkg'], { hono: '^4' })
    ).toEqual({
      dependencies: { hono: '^4', lodash: '4.17.21', '@scope/pkg': 'latest' },
      urls: ['https://esm.sh/zod@3'],
    })
  })

  it('partitionImports lets an explicit dependency win over an imports version', () => {
    expect(partitionImports(['lodash@4.17.20'], { lodash: '4.17.21' }).dependencies).toEqual({
      lodash: '4.17.21',
    })
  })

  it('extractPackageName yields an identifier for scoped and hyphenated names', () => {
    expect(extractPackageName('lodash@4.17.21', 0)).toBe('lodash')
    expect(extractPackageName('@faker-js/faker', 0)).toBe('faker_js_faker')
    expect(extractPackageName('https://esm.sh/@scope/pkg@1.0.0', 0)).toBe('scope_pkg')
    expect(extractPackageName('https://esm.sh/lodash@4.17.21', 0)).toBe('lodash')
    expect(extractPackageName('https://cdn.example.test/x.js', 3)).toBe('pkg3')
  })

  it('packageJsonModule is a json module with sorted dependencies', () => {
    expect(packageJsonModule({ zod: '3', lodash: '4' })).toEqual({
      json: { dependencies: { lodash: '4', zod: '3' } },
    })
    expect(Object.keys(packageJsonModule({ zod: '3', lodash: '4' }).json.dependencies)).toEqual([
      'lodash',
      'zod',
    ])
  })
})

describe('sha256', () => {
  it.each([0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 100_000])(
    'agrees with node:crypto for %d bytes',
    (length) => {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 31 + length) % 256)
      expect(sha256(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'))
    }
  )

  it('hashes text as UTF-8', () => {
    expect(sha256('héllo ✓ 𝄞')).toBe(createHash('sha256').update('héllo ✓ 𝄞').digest('hex'))
  })
})

describe('workerCodeId', () => {
  const spec = (): WorkerCode => ({
    mainModule: 'worker.js',
    modules: { 'worker.js': 'export default { fetch() { return new Response("a") } }' },
    compatibilityDate: '2026-01-01',
    compatibilityFlags: ['nodejs_compat'],
    limits: { cpuMs: 100 },
    env: { TEST: { connect: () => {} } },
  })

  it('is deterministic: the same spec yields the same id', () => {
    expect(workerCodeId(spec())).toBe(workerCodeId(spec()))
  })

  it('is prefixed and content-shaped', () => {
    expect(workerCodeId(spec())).toMatch(/^sandbox-[0-9a-f]{64}$/)
  })

  it('ignores property order', () => {
    const a = spec()
    const b: WorkerCode = {
      env: a.env,
      limits: { cpuMs: 100 },
      compatibilityFlags: ['nodejs_compat'],
      compatibilityDate: '2026-01-01',
      modules: a.modules,
      mainModule: a.mainModule,
    }
    expect(workerCodeId(b)).toBe(workerCodeId(a))
  })

  it('changes when the main module content changes', () => {
    const changed = spec()
    changed.modules = { 'worker.js': 'export default { fetch() { return new Response("b") } }' }
    expect(workerCodeId(changed)).not.toBe(workerCodeId(spec()))
  })

  it('changes when compatibilityFlags change', () => {
    const changed = spec()
    changed.compatibilityFlags = ['nodejs_compat', 'experimental']
    expect(workerCodeId(changed)).not.toBe(workerCodeId(spec()))

    const removed = spec()
    delete removed.compatibilityFlags
    expect(workerCodeId(removed)).not.toBe(workerCodeId(spec()))
  })

  it('changes when compatibilityDate changes', () => {
    const changed = spec()
    changed.compatibilityDate = '2025-01-01'
    expect(workerCodeId(changed)).not.toBe(workerCodeId(spec()))
  })

  it('changes when limits.cpuMs changes', () => {
    const changed = spec()
    changed.limits = { cpuMs: 200 }
    expect(workerCodeId(changed)).not.toBe(workerCodeId(spec()))
  })

  it('changes when a module is added', () => {
    const changed = spec()
    changed.modules = { ...changed.modules, 'extra.js': 'export const x = 1' }
    expect(workerCodeId(changed)).not.toBe(workerCodeId(spec()))
  })

  it('changes when an object-form module changes content', () => {
    const a = spec()
    a.modules = { ...a.modules, 'text.txt': { text: 'one' } }
    const b = spec()
    b.modules = { ...b.modules, 'text.txt': { text: 'two' } }
    expect(workerCodeId(a)).not.toBe(workerCodeId(b))
  })

  it('changes when a binary (wasm/data) module changes bytes', () => {
    const a = spec()
    a.modules = { ...a.modules, 'mod.wasm': { wasm: new Uint8Array([0, 97, 115, 109, 1]).buffer } }
    const b = spec()
    b.modules = { ...b.modules, 'mod.wasm': { wasm: new Uint8Array([0, 97, 115, 109, 2]).buffer } }
    const a2 = spec()
    a2.modules = {
      ...a2.modules,
      'mod.wasm': { wasm: new Uint8Array([0, 97, 115, 109, 1]).buffer },
    }
    expect(workerCodeId(a)).not.toBe(workerCodeId(b))
    expect(workerCodeId(a)).toBe(workerCodeId(a2))
  })

  it('changes when allowExperimental changes', () => {
    const changed = spec()
    changed.allowExperimental = true
    expect(workerCodeId(changed)).not.toBe(workerCodeId(spec()))
  })

  it('changes when outbound fetch is blocked (globalOutbound: null)', () => {
    const blocked = spec()
    blocked.globalOutbound = null
    expect(workerCodeId(blocked)).not.toBe(workerCodeId(spec()))
  })

  it('does not change when env values change', () => {
    const a = spec()
    a.env = { TEST: { connect: () => {} }, SECRET: 'one' }
    const b = spec()
    b.env = { SECRET: 'two' }
    const c = spec()
    delete c.env
    expect(workerCodeId(a)).toBe(workerCodeId(spec()))
    expect(workerCodeId(b)).toBe(workerCodeId(spec()))
    expect(workerCodeId(c)).toBe(workerCodeId(spec()))
  })

  it('does not change when tails or a globalOutbound service change', () => {
    const withTails = spec()
    withTails.tails = [{ fetch: () => {} }]
    const withOutbound = spec()
    withOutbound.globalOutbound = { fetch: () => {} }
    expect(workerCodeId(withTails)).toBe(workerCodeId(spec()))
    expect(workerCodeId(withOutbound)).toBe(workerCodeId(spec()))
  })

  it('differs by dependency version (the package.json module)', () => {
    const withDeps = (dependencies: Record<string, string>): WorkerCode => {
      const withModule = spec()
      withModule.modules = {
        ...withModule.modules,
        [PACKAGE_JSON_MODULE]: packageJsonModule(dependencies),
      }
      return withModule
    }
    expect(workerCodeId(withDeps({ lodash: '4.17.21' }))).not.toBe(
      workerCodeId(withDeps({ lodash: '4.17.20' }))
    )
    expect(workerCodeId(withDeps({ lodash: '4.17.21' }))).not.toBe(workerCodeId(spec()))
    expect(workerCodeId(withDeps({ lodash: '4.17.21', zod: '3' }))).toBe(
      workerCodeId(withDeps({ zod: '3', lodash: '4.17.21' }))
    )
  })

  it('accepts a large binary module', () => {
    const large = spec()
    large.modules = { ...large.modules, 'mod.wasm': { wasm: new ArrayBuffer(1_000_000) } }
    expect(workerCodeId(large)).not.toBe(workerCodeId(spec()))
  })

  it('does not throw on non-serializable bindings', () => {
    const a = spec()
    const cyclic: Record<string, unknown> = {}
    cyclic['self'] = cyclic
    a.env = { cyclic, stub: new Proxy({}, { get: () => () => {} }) }
    expect(() => workerCodeId(a)).not.toThrow()
  })
})

describe('stableStringify', () => {
  it('sorts keys at every depth', () => {
    expect(stableStringify({ b: { z: 1, a: 2 }, a: [{ y: 1, x: 2 }] })).toBe(
      '{"a":[{"x":2,"y":1}],"b":{"a":2,"z":1}}'
    )
  })

  it('keeps a key named __proto__', () => {
    const value: unknown = JSON.parse('{"b":1,"__proto__":"x"}')
    expect(stableStringify(value)).toBe('{"__proto__":"x","b":1}')
  })

  it('treats undefined and absent properties alike', () => {
    expect(stableStringify({ a: 1, b: undefined })).toBe(stableStringify({ a: 1 }))
  })

  it('preserves array order', () => {
    expect(stableStringify([2, 1])).not.toBe(stableStringify([1, 2]))
  })
})

describe('publicText', () => {
  it.each([
    // Our own services, with an `@` in the path
    [
      'Failed to install lodash: Registry returned 503 Service Unavailable for "lodash" at https://registry.npmjs.org/lodash (package not found — check the name)',
      'Failed to install lodash: Registry returned 503 Service Unavailable for "lodash" at https://registry.npmjs.org/lodash (package not found — check the name)',
    ],
    [
      'for "@scope/name" at https://registry.npmjs.org/@scope%2Fname',
      'for "@scope/name" at https://registry.npmjs.org/@scope/name',
    ],
    [
      'Failed to fetch tarball for @scope/name@1.0.0: 404 Not Found (https://registry.npmjs.org/@scope/name/-/name-1.0.0.tgz)',
      'Failed to fetch tarball for @scope/name@1.0.0: 404 Not Found (https://registry.npmjs.org/@scope/name/-/name-1.0.0.tgz)',
    ],
    [
      'https://esm.sh/lodash@4.17.21: 404 for lodash@4.17.21',
      'https://esm.sh/lodash@4.17.21: 404 for lodash@4.17.21',
    ],
    ['https://esm.sh/@scope/a@1?token=s3cret@x#s3cret end', 'https://esm.sh/@scope/a@1 end'],
    // A place in a file of our own services
    [
      'at https://esm.sh/lodash@4.17.21/a.js:10:5: ERROR in a@b',
      'at https://esm.sh/lodash@4.17.21/a.js:10:5: ERROR in a@b',
    ],
    ['https://registry.npmjs.org/@scope/a:3: a@b', 'https://registry.npmjs.org/@scope/a:3: a@b'],
    ['https://esm.sh/me:10:s3cret a@b', '(address)'],
    // Not our own services, or not only
    ['https://me:s3cret@registry.npmjs.org/a', '(address)'],
    ['https://registry.npmjs.org@npm.test/s3cret', '(address)'],
    ['https://registry.npmjs.org:s3cret@npm.test/a', '(address)'],
    ['https://esm.sh/https://me:s3cret@npm.test/a', '(address)'],
    ['https://esm.sh/https:me:s3 cret@npm.test/a', '(address)'],
    ['https://esm.sh/?of=https%3A%2F%2Fme%3As3 cret@npm.test/a', '(address)'],
    ['https://esm.sh/a%', '(address)'],
    // With an `@`
    ['https://me%40corp.io:s3%2Fcret@npm.test/a', '(address)'],
    ['https://me%40corp.io:s3%23cret@npm.test/a', '(address)'],
    ['https://me%40corp.io:s3%3Fcret@npm.test/a', '(address)'],
    ['at https://me:s3cret@npm.test:8080/a.tgz?token=s3cret now', 'at (address) now'],
    ['(https://me:s3cret@npm.test/a.tgz)', '((address)'],
    ['//me:s3cret@npm.test/a', '(address)'],
    ['//user:80/s3cret@npm.test', '(address)'],
    ['git+ssh://git:s3cret@git.test/a.git#s3cret', '(address)'],
    ['postgres://me:s3cret@db.test/a', '(address)'],
    ['https:/me:s3cret@npm.test/a', '(address)'],
    ['https:me:s3cret@npm.test/a', '(address)'],
    ['https:\\\\me:s3cret@npm.test/a', '(address)'],
    ['https%3A%2F%2Fme%3As3cret%40npm.test%2Fa', '(address)'],
    ['https%253A%252F%252Fme%253As3cret%2540npm.test%252Fa', '(address)'],
    ['https://proxy.test/https%3A%2F%2Fme%3As3cret%40npm.test%2Fa', '(address)'],
    ['https://proxy.test/me%25%34%30s3cret', '(address)'],
    ['https://npm.test/s3%cret', '(address)'],
    ['virtual://me:s3cret@h/a', '(address)'],
    ['file://me:s3cret@h/a now', '(address) now'],
    // A user and password without an `@`, because a port is a number
    ['at https://me:s3cret', 'at (address)'],
    ['https://me:s3cret/a now', '(address) now'],
    ['https://me:80s3cret', '(address)'],
    ['https:me:s3cret', '(address)'],
    ['https%3A%2F%2Fme%3As3cret', '(address)'],
    ['https://proxy.test/https://me:s3cret', '(address)'],
    // The `@` comes later
    ['https://me:s3 c"r et@npm.test/a now', '(address) now'],
    ['https://me:s3\ncret@npm.test/a now', '(address) now'],
    ['https:\n//me:s3cret@npm.test/a now', '(address) now'],
    ['https://npm.test/a: 404 for "@scope/name" now', '(address) now'],
    // Without an `@`
    ['at https://npm.test:443/a?token=s3"cret end', 'at https://npm.test:443/a end'],
    ['https://npm.test/a%3Ftoken%3Ds3cret end', 'https://npm.test/a end'],
    ['https://npm.test/a%0Ab', 'https://npm.test/a b'],
    ['http://[::1]:80/a#s3cret', 'http://[::1]:80/a'],
    ['one\r\ntwo\u001b[31mred\u2028three\u202efour', 'one two [31mred three four'],
  ])('shows %j as %j', (text, shown) => expect(publicText(text)).toBe(shown))

  it.each([
    'at C:/a/b and file:///a.js:10:5',
    'https://npm.test: refused, "http://npm.test:80", (https://npm.test:80), http://[::1]:80.',
    'https://npm.test:80: refused, and https://npm.test/a.js:10:5: ERROR',
    'file:/a@b.js and file://host/a.js',
    'file:///a/node_modules/@scope/name/a.js:10:5',
    'virtual:/a.js:3:4: ERROR: No matching export for import "x@y"',
    'virtual:node_modules/@scope/name/a.js:3:4: ERROR: Could not resolve "@scope/other"',
    'Could not resolve version for @scope/name@^1.0.0',
    'Version 9.9.9 not found for @scope/name',
    'Registry metadata for name@1.0.0 is missing `dist.tarball` — the registry response is malformed',
    "Failed to resolve './a' from node_modules/@scope/name/index.js: Module not found",
    'Could not resolve "node:fs/promises" from a@b',
    'a comment // for @scope/name, and /* a@b */',
    'the project allows: a@b, one digit: a@b',
    'no address: a/b, 1.0.0 // 50%',
  ])('shows %j as it is', (text) => expect(publicText(text)).toBe(text))

  it('shows no part of a password, whatever is in it and wherever the address is', () => {
    const users = ['me', '', 'me@corp.io', 'me%40corp.io', 'me%2540corp.io', '80']
    const characters = [...'/?#@:%"\'<> \\[]{}|^`&=+\t']
    const encode = encodeURIComponent
    const encodings = [
      (c: string) => c,
      (c: string) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`,
      (c: string) => `%25${c.charCodeAt(0).toString(16).padStart(2, '0')}`,
    ]
    const places = [
      (address: string) => address,
      (address: string) => `(${address}): 404 for "@scope/name"`,
      (address: string) => `https://proxy.test/${address}`,
      (address: string) => `https://proxy.test/${encode(address)}`,
      (address: string) => `https://esm.sh/${encode(encode(address))}`,
      (address: string) => address.replace('//', ''),
    ]
    const texts = users.flatMap((user) =>
      characters.flatMap((c) =>
        encodings.flatMap((encoding) =>
          places.map((place) => place(`https://${user}:s3${encoding(c)}cret@npm.test/a`))
        )
      )
    )
    expect(characters).toHaveLength(23)
    expect(texts).toHaveLength(2484)
    expect(texts.filter((text) => /s3|cret/.test(publicText(text)))).toEqual([])
  })

  it.each([
    ['letters', 'a'],
    ['slashes', '/'],
    ['addresses', '//'],
    ['addresses in addresses', '//a'],
    ['addresses with a space', '//a '],
    ['addresses that cannot be decoded', '//% '],
    ['schemes', 'a:/ '],
    ['user names', '//a:'],
    ['user names with a password', '//a:b@'],
    ['colons', ':/'],
    ['escapes', '%25'],
    ['escaped percent signs', '25'],
    ['escaped addresses', '%2525252F'],
    ['line breaks', '\n'],
    ['line breaks and letters', '\na'],
  ])(
    'is quick with 200 KB of %s, and short',
    (_name, part) => {
      const text = '//%' + part.repeat(200_000 / part.length)
      const start = performance.now()
      const shown = [publicText(text), publicText(text.slice(3))]
      // It takes less than 40 ms, and more than 20 s if the time grows with the square of the length
      expect(performance.now() - start).toBeLessThan(10_000)
      for (const { length } of shown) expect(length).toBeLessThanOrEqual(2001)
    },
    60_000
  )

  it('shows no part of a secret, wherever it cuts the text', () => {
    for (const address of [
      'https://user:s3cret-s3cret@npm.test/a',
      'https://s3cret-s3cret@npm.test/a',
      'https://user:s3cret "s3cret@npm.test/a',
      'https://user:12345678@npm.test/a',
      'https://user:123 45@npm.test/a',
      'https:user:12"345@npm.test/a',
      'https%3A%2F%2Fuser%3As3cret%40npm.test%2Fa',
      'https://user:s3cret%25%34%30npm.test/a',
      'https://npm.test/a?token=s3cret-s3cret',
      'https://esm.sh/https://user:s3cret s3cret@npm.test/a',
    ]) {
      for (let before = 1900; before < 2001; before++) {
        const shown = publicText('-'.repeat(before) + ' ' + address + ' '.repeat(2000))
        expect(shown).not.toMatch(/s3|cret|12/)
      }
    }
  }, 60_000)

  it('says that it cut a text', () => {
    expect(publicText('a'.repeat(2000))).toBe('a'.repeat(2000))
    expect(publicText('a'.repeat(2001))).toBe('a'.repeat(2000) + '…')
  })
})
