import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  validateOptions,
  ValidationError,
  isReservedModuleName,
  isFetchConfig,
  MAX_SCRIPT_SIZE,
  MAX_IMPORTS,
  MAX_TIMEOUT,
  DEFAULT_TIMEOUT,
} from '../src/validation.js'
import { evaluate } from '../src/evaluate.js'
import { OUTBOUND_RPC_CACHED_ERROR } from '../src/outbound.js'
import type * as ValidationModule from '../src/validation.js'
import type { WorkerLoader, WorkerStub } from '../src/types.js'

// Wrap `validateOptions` so the test below can witness `evaluate()` calling
// it; every other export (and the wrapped implementation) is the original.
vi.mock('../src/validation.js', async (importOriginal) => {
  const original = await importOriginal<typeof ValidationModule>()
  return { ...original, validateOptions: vi.fn(original.validateOptions) }
})

describe('validation', () => {
  describe('constants', () => {
    it('exports expected constant values', () => {
      expect(MAX_SCRIPT_SIZE).toBe(1024 * 1024) // 1MB
      expect(MAX_IMPORTS).toBe(100)
      expect(MAX_TIMEOUT).toBe(60000) // 60s
      expect(DEFAULT_TIMEOUT).toBe(5000) // 5s
    })
  })

  describe('validateOptions', () => {
    describe('valid options', () => {
      it('accepts empty options', () => {
        expect(() => validateOptions({})).not.toThrow()
      })

      it('accepts valid script', () => {
        expect(() => validateOptions({ script: 'return 1 + 1' })).not.toThrow()
      })

      it('accepts valid module', () => {
        expect(() => validateOptions({ module: 'export const x = 1' })).not.toThrow()
      })

      it('accepts valid tests', () => {
        expect(() => validateOptions({ tests: 'it("works", () => {})' })).not.toThrow()
      })

      it('accepts valid timeout', () => {
        expect(() => validateOptions({ timeout: 5000 })).not.toThrow()
        expect(() => validateOptions({ timeout: 1 })).not.toThrow()
        expect(() => validateOptions({ timeout: MAX_TIMEOUT })).not.toThrow()
      })

      it('accepts valid imports array', () => {
        expect(() => validateOptions({ imports: ['https://esm.sh/lodash'] })).not.toThrow()
        expect(() =>
          validateOptions({ imports: ['http://localhost:3000/module.js'] })
        ).not.toThrow()
      })

      it('accepts undefined values', () => {
        expect(() =>
          validateOptions({
            script: undefined,
            module: undefined,
            tests: undefined,
            timeout: undefined,
            imports: undefined,
          })
        ).not.toThrow()
      })
    })

    describe('outboundRpc and isolation', () => {
      const outboundRpc = () => null

      it('rejects outboundRpc with isolation: cached (the interceptor is per evaluation)', () => {
        expect(() =>
          validateOptions({ script: 'return 1', outboundRpc, isolation: 'cached' })
        ).toThrow(ValidationError)
        expect(() =>
          validateOptions({ script: 'return 1', outboundRpc, isolation: 'cached' })
        ).toThrow(OUTBOUND_RPC_CACHED_ERROR)
      })

      it('accepts outboundRpc under fresh isolation, explicit or default', () => {
        expect(() =>
          validateOptions({ script: 'return 1', outboundRpc, isolation: 'fresh' })
        ).not.toThrow()
        expect(() => validateOptions({ script: 'return 1', outboundRpc })).not.toThrow()
      })

      it('accepts isolation: cached without outboundRpc (an allowlist is hashed, not registered)', () => {
        expect(() =>
          validateOptions({ script: 'return 1', fetch: ['a.test'], isolation: 'cached' })
        ).not.toThrow()
      })
    })

    // Integration review (aip-263g): a malformed fetch must not fail open, and
    // isolation / outboundRpc / jsx are checked like every other option.
    describe('fetch, isolation, outboundRpc and jsx validation', () => {
      it('accepts every FetchConfig form', () => {
        for (const fetch of [true, false, null, [], ['a.com', '*.b.com']]) {
          expect(() => validateOptions({ script: 'return 1', fetch })).not.toThrow()
          expect(isFetchConfig(fetch)).toBe(true)
        }
      })

      it('rejects a string, an object, or a list with a non-host entry (fail closed, not open)', () => {
        const lostInJson = [
          () => null,
          Symbol('a.com'),
          [() => 'a.com'],
          { toJSON: () => undefined },
        ]
        for (const fetch of ['a.com', 0, {}, [''], ['a.com', 1], ['a b.com'], ...lostInJson]) {
          expect(() =>
            validateOptions({ script: 'return 1', fetch: fetch as unknown as string[] })
          ).toThrow('fetch must be true, false, null or an array of host patterns')
          expect(isFetchConfig(fetch)).toBe(false)
        }
      })

      it('rejects an isolation other than fresh or cached (aip-263g.38)', () => {
        expect(() =>
          validateOptions({ script: 'return 1', isolation: 'shared' as unknown as 'fresh' })
        ).toThrow("isolation must be 'fresh' or 'cached'")
      })

      it('rejects a non-function outboundRpc and a non-object jsx', () => {
        expect(() =>
          validateOptions({ script: 'return 1', outboundRpc: 'x' as unknown as () => null })
        ).toThrow('outboundRpc must be a function')
        expect(() =>
          validateOptions({ script: 'return 1', jsx: 'h' as unknown as object })
        ).toThrow('jsx must be an object')
        expect(() => validateOptions({ script: 'return 1', jsx: { factory: 'h' } })).not.toThrow()
      })
    })

    describe('reserved module names', () => {
      it('include every json module the generated worker owns', () => {
        for (const name of [
          'worker.js',
          'capnweb.js',
          'package.json',
          'outbound.json',
          'sandbox.json',
          '__external_0__.js',
        ]) {
          expect(isReservedModuleName(name), name).toBe(true)
        }
        expect(isReservedModuleName('helper.js')).toBe(false)
      })
    })

    describe('timeout validation', () => {
      it('rejects non-number timeout', () => {
        expect(() => validateOptions({ timeout: '5000' as unknown as number })).toThrow(
          ValidationError
        )
        expect(() => validateOptions({ timeout: '5000' as unknown as number })).toThrow(
          'timeout must be a number'
        )
      })

      it('rejects non-finite timeout', () => {
        expect(() => validateOptions({ timeout: Infinity })).toThrow(ValidationError)
        expect(() => validateOptions({ timeout: Infinity })).toThrow(
          'timeout must be a finite number'
        )
        expect(() => validateOptions({ timeout: NaN })).toThrow('timeout must be a finite number')
      })

      it('rejects zero timeout', () => {
        expect(() => validateOptions({ timeout: 0 })).toThrow(ValidationError)
        expect(() => validateOptions({ timeout: 0 })).toThrow('timeout must be a positive number')
      })

      it('rejects negative timeout', () => {
        expect(() => validateOptions({ timeout: -1000 })).toThrow(ValidationError)
        expect(() => validateOptions({ timeout: -1000 })).toThrow(
          'timeout must be a positive number'
        )
      })

      it('rejects timeout exceeding maximum', () => {
        expect(() => validateOptions({ timeout: MAX_TIMEOUT + 1 })).toThrow(ValidationError)
        expect(() => validateOptions({ timeout: MAX_TIMEOUT + 1 })).toThrow(
          `timeout exceeds maximum allowed value of ${MAX_TIMEOUT}ms`
        )
      })
    })

    describe('script validation', () => {
      it('rejects non-string script', () => {
        expect(() => validateOptions({ script: 123 as unknown as string })).toThrow(ValidationError)
        expect(() => validateOptions({ script: 123 as unknown as string })).toThrow(
          'script must be a string'
        )
      })

      it('rejects script exceeding size limit', () => {
        const largeScript = 'a'.repeat(MAX_SCRIPT_SIZE + 1)
        expect(() => validateOptions({ script: largeScript })).toThrow(ValidationError)
        expect(() => validateOptions({ script: largeScript })).toThrow(
          /script size.*exceeds maximum allowed size/
        )
      })

      it('accepts script at exact size limit', () => {
        const maxScript = 'a'.repeat(MAX_SCRIPT_SIZE)
        expect(() => validateOptions({ script: maxScript })).not.toThrow()
      })
    })

    describe('module validation', () => {
      it('rejects non-string module', () => {
        expect(() => validateOptions({ module: {} as unknown as string })).toThrow(ValidationError)
        expect(() => validateOptions({ module: {} as unknown as string })).toThrow(
          'module must be a string'
        )
      })

      it('rejects module exceeding size limit', () => {
        const largeModule = 'a'.repeat(MAX_SCRIPT_SIZE + 1)
        expect(() => validateOptions({ module: largeModule })).toThrow(ValidationError)
        expect(() => validateOptions({ module: largeModule })).toThrow(
          /module size.*exceeds maximum allowed size/
        )
      })
    })

    describe('tests validation', () => {
      it('rejects non-string tests', () => {
        expect(() => validateOptions({ tests: [] as unknown as string })).toThrow(ValidationError)
        expect(() => validateOptions({ tests: [] as unknown as string })).toThrow(
          'tests must be a string'
        )
      })

      it('rejects tests exceeding size limit', () => {
        const largeTests = 'a'.repeat(MAX_SCRIPT_SIZE + 1)
        expect(() => validateOptions({ tests: largeTests })).toThrow(ValidationError)
        expect(() => validateOptions({ tests: largeTests })).toThrow(
          /tests size.*exceeds maximum allowed size/
        )
      })
    })

    describe('imports validation', () => {
      it('rejects non-array imports', () => {
        expect(() =>
          validateOptions({ imports: 'https://esm.sh/lodash' as unknown as string[] })
        ).toThrow(ValidationError)
        expect(() =>
          validateOptions({ imports: 'https://esm.sh/lodash' as unknown as string[] })
        ).toThrow('imports must be an array')
      })

      it('rejects imports exceeding count limit', () => {
        const tooManyImports = Array(MAX_IMPORTS + 1).fill('https://esm.sh/lodash')
        expect(() => validateOptions({ imports: tooManyImports })).toThrow(ValidationError)
        expect(() => validateOptions({ imports: tooManyImports })).toThrow(
          `imports count (${MAX_IMPORTS + 1}) exceeds maximum allowed count of ${MAX_IMPORTS}`
        )
      })

      it('accepts imports at exact count limit', () => {
        const maxImports = Array(MAX_IMPORTS).fill('https://esm.sh/lodash')
        expect(() => validateOptions({ imports: maxImports })).not.toThrow()
      })

      it('rejects non-string import entries', () => {
        expect(() => validateOptions({ imports: [123 as unknown as string] })).toThrow(
          ValidationError
        )
        expect(() => validateOptions({ imports: [123 as unknown as string] })).toThrow(
          'imports[0] must be a string'
        )
      })

      it('accepts bare package specifiers (dependencies for the bundler)', () => {
        expect(() =>
          validateOptions({
            imports: ['lodash', 'dayjs@1.11.10', '@faker-js/faker', '@scope/pkg@1.0.0', 'pkg@^4'],
          })
        ).not.toThrow()
      })

      it('rejects bare specifiers that are not package names', () => {
        for (const bad of ['Lodash', 'lodash/fp', '.hidden', 'a b', 'lodash@']) {
          expect(() => validateOptions({ imports: [bad] })).toThrow(ValidationError)
          expect(() => validateOptions({ imports: [bad] })).toThrow(
            `imports[0] is not a valid URL: ${bad}`
          )
        }
      })

      it('rejects invalid URLs', () => {
        expect(() => validateOptions({ imports: ['://not-a-url'] })).toThrow(ValidationError)
        expect(() => validateOptions({ imports: ['://not-a-url'] })).toThrow(
          'imports[0] is not a valid URL: ://not-a-url'
        )
        expect(() => validateOptions({ imports: [''] })).toThrow('imports[0] is not a valid URL')
      })

      it('rejects non-http/https URLs', () => {
        expect(() => validateOptions({ imports: ['file:///etc/passwd'] })).toThrow(ValidationError)
        expect(() => validateOptions({ imports: ['file:///etc/passwd'] })).toThrow(
          'imports[0] is not a valid URL: file:///etc/passwd'
        )
      })

      it('accepts both http and https URLs', () => {
        expect(() =>
          validateOptions({
            imports: ['https://esm.sh/lodash', 'http://localhost:3000/module.js'],
          })
        ).not.toThrow()
      })

      it('reports correct index for invalid import', () => {
        expect(() =>
          validateOptions({
            imports: ['https://esm.sh/lodash', 'ftp://invalid-url', 'https://esm.sh/react'],
          })
        ).toThrow('imports[1] is not a valid URL: ftp://invalid-url')
      })
    })

    // aip-263g.9: npm dependencies for the bundler
    describe('dependencies validation', () => {
      it('accepts package.json-style dependencies', () => {
        expect(() =>
          validateOptions({
            dependencies: { lodash: '4.17.21', '@scope/pkg': '^1.0.0', hono: 'latest', zod: '*' },
          })
        ).not.toThrow()
      })

      it('rejects a non-object', () => {
        expect(() =>
          validateOptions({ dependencies: ['lodash'] as unknown as Record<string, string> })
        ).toThrow('dependencies must be an object of package name -> version')
      })

      it('rejects an invalid package name', () => {
        expect(() => validateOptions({ dependencies: { 'Not A Package': '1' } })).toThrow(
          'dependencies has an invalid package name: Not A Package'
        )
        expect(() => validateOptions({ dependencies: { 'file:///etc/passwd': '1' } })).toThrow(
          ValidationError
        )
      })

      it('rejects a non-string or empty version', () => {
        expect(() => validateOptions({ dependencies: { lodash: 4 as unknown as string } })).toThrow(
          'dependencies.lodash must be a version or range string'
        )
        expect(() => validateOptions({ dependencies: { lodash: '' } })).toThrow(ValidationError)
      })

      it('rejects more dependencies than MAX_IMPORTS', () => {
        const dependencies = Object.fromEntries(
          Array.from({ length: MAX_IMPORTS + 1 }, (_, i) => [`pkg${i}`, '1.0.0'])
        )
        expect(() => validateOptions({ dependencies })).toThrow(
          `dependencies count (${MAX_IMPORTS + 1}) exceeds maximum allowed count of ${MAX_IMPORTS}`
        )
      })

      it('bundler must be a boolean', () => {
        expect(() => validateOptions({ bundler: false })).not.toThrow()
        expect(() => validateOptions({ bundler: 'no' as unknown as boolean })).toThrow(
          'bundler must be a boolean'
        )
      })
    })

    // aip-263g.5: Dynamic Workers limits, compatibility settings and tails
    describe('limits validation', () => {
      it('accepts positive limits', () => {
        expect(() => validateOptions({ limits: { cpuMs: 50, subRequests: 2 } })).not.toThrow()
        expect(() => validateOptions({ limits: {} })).not.toThrow()
        expect(() => validateOptions({ limits: undefined })).not.toThrow()
      })

      it('rejects a negative cpuMs', () => {
        expect(() => validateOptions({ limits: { cpuMs: -1 } })).toThrow(ValidationError)
        expect(() => validateOptions({ limits: { cpuMs: -1 } })).toThrow(
          'limits.cpuMs must be a positive number'
        )
      })

      it('rejects zero, non-finite and non-numeric cpuMs', () => {
        expect(() => validateOptions({ limits: { cpuMs: 0 } })).toThrow(ValidationError)
        expect(() => validateOptions({ limits: { cpuMs: Infinity } })).toThrow(
          'limits.cpuMs must be a finite number'
        )
        expect(() => validateOptions({ limits: { cpuMs: '50' as unknown as number } })).toThrow(
          'limits.cpuMs must be a number'
        )
      })

      it('rejects a non-positive or fractional subRequests', () => {
        expect(() => validateOptions({ limits: { subRequests: 0 } })).toThrow(ValidationError)
        expect(() => validateOptions({ limits: { subRequests: 1.5 } })).toThrow(
          'limits.subRequests must be an integer'
        )
      })

      // aip-263g.35: workerd's field is subRequests; the lowercase key would be
      // accepted by the loader and silently ignored
      it('rejects the misspelled limits.subrequests instead of dropping it', () => {
        expect(() =>
          validateOptions({ limits: { subrequests: 2 } as unknown as { subRequests: number } })
        ).toThrow('limits.subrequests is not a Dynamic Workers limit; use limits.subRequests')
      })

      it('rejects non-object limits', () => {
        expect(() => validateOptions({ limits: 50 as unknown as { cpuMs: number } })).toThrow(
          'limits must be an object'
        )
        expect(() => validateOptions({ limits: [] as unknown as { cpuMs: number } })).toThrow(
          'limits must be an object'
        )
      })
    })

    describe('compatibility validation', () => {
      it('accepts flags and a YYYY-MM-DD date', () => {
        expect(() =>
          validateOptions({
            compatibilityFlags: ['nodejs_compat'],
            compatibilityDate: '2026-06-01',
          })
        ).not.toThrow()
        expect(() => validateOptions({ compatibilityFlags: [] })).not.toThrow()
      })

      it('rejects non-array or non-string flags', () => {
        expect(() =>
          validateOptions({ compatibilityFlags: 'nodejs_compat' as unknown as string[] })
        ).toThrow('compatibilityFlags must be an array of strings')
        expect(() => validateOptions({ compatibilityFlags: [1 as unknown as string] })).toThrow(
          'compatibilityFlags[0] must be a non-empty string'
        )
        expect(() => validateOptions({ compatibilityFlags: [''] })).toThrow(ValidationError)
      })

      it('rejects a malformed compatibility date', () => {
        expect(() => validateOptions({ compatibilityDate: '2026-6-1' })).toThrow(
          'compatibilityDate must be a YYYY-MM-DD string'
        )
        expect(() => validateOptions({ compatibilityDate: 20260601 as unknown as string })).toThrow(
          ValidationError
        )
      })
    })

    describe('tails validation', () => {
      it('accepts stubs (anything with a fetch method)', () => {
        expect(() =>
          validateOptions({ tails: [{ fetch: async () => new Response('') }] })
        ).not.toThrow()
        expect(() => validateOptions({ tails: [] })).not.toThrow()
      })

      it('rejects a non-array', () => {
        expect(() => validateOptions({ tails: {} as unknown as unknown[] })).toThrow(
          'tails must be an array of tail worker stubs'
        )
      })

      it('rejects an entry that is not a stub', () => {
        expect(() => validateOptions({ tails: ['https://tail.example'] })).toThrow(ValidationError)
        expect(() => validateOptions({ tails: [{}] })).toThrow(
          /tails\[0\] is not a tail worker stub/
        )
      })
    })

    describe('options object', () => {
      it('rejects a non-object', () => {
        expect(() => validateOptions(null as unknown as Record<string, never>)).toThrow(
          'options must be an object'
        )
        expect(() => validateOptions([] as unknown as Record<string, never>)).toThrow(
          ValidationError
        )
      })
    })
  })

  // aip-263g.5: validateOptions is wired into evaluate()
  describe('evaluate() calls validateOptions', () => {
    const stub: WorkerStub = {
      getEntrypoint: () => ({
        fetch: async () => Response.json({ success: true, value: 1, logs: [], duration: 0 }),
      }),
      getDurableObjectClass: () => undefined,
    }
    const loader: WorkerLoader = { get: () => stub, load: () => stub }

    beforeEach(() => {
      vi.mocked(validateOptions).mockClear()
    })

    it('is called once, with the raw options, before the loader is used', async () => {
      const options = { script: 'return 1', limits: { cpuMs: 50 } }
      const result = await evaluate(options, { loader })
      expect(result.success).toBe(true)
      expect(validateOptions).toHaveBeenCalledTimes(1)
      expect(validateOptions).toHaveBeenCalledWith(options)
    })

    it('is called even when there is no loader (validation comes first)', async () => {
      await evaluate({ script: 'return 1' })
      expect(validateOptions).toHaveBeenCalledTimes(1)
    })

    it('reports the ValidationError as an error result', async () => {
      const result = await evaluate({ script: 'return 1', limits: { cpuMs: -1 } }, { loader })
      expect(validateOptions).toHaveBeenCalledTimes(1)
      expect(result.success).toBe(false)
      expect(result.error).toBe('limits.cpuMs must be a positive number')
      const tooLong = await evaluate({ script: 'return 1', timeout: MAX_TIMEOUT + 1 }, { loader })
      expect(tooLong.success).toBe(false)
      expect(tooLong.error).toMatch(/timeout exceeds maximum/)
    })
  })

  describe('ValidationError', () => {
    it('is an instance of Error', () => {
      const error = new ValidationError('test message')
      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(ValidationError)
    })

    it('has correct name', () => {
      const error = new ValidationError('test message')
      expect(error.name).toBe('ValidationError')
    })

    it('has correct message', () => {
      const error = new ValidationError('test message')
      expect(error.message).toBe('test message')
    })
  })
})

describe('sdk.aiGatewayUrl', () => {
  const check = (aiGatewayUrl: unknown) => () =>
    validateOptions({ script: 'return 1', sdk: { aiGatewayUrl } } as never)

  it.each([
    'user:s3cret@gateway.test',
    'ftp://user:s3cret@gateway.test',
    'https://user:s3cret@',
    ' https://user:s3cret@gateway.test',
    'https://gateway.test/s3cret\n',
    { url: 's3cret' },
    5,
  ])('refuses %j, and does not repeat it', (url) => {
    expect(check(url)).toThrow(ValidationError)
    expect(check(url)).toThrow(/^sdk\.aiGatewayUrl must be an http\(s\) URL$/)
  })

  it.each(['https://user:s3cret@gateway.test/v1', 'https://s3cret@gateway.test'])(
    'refuses the login in %j, which is not sent, and does not repeat it',
    (url) => {
      expect(check(url)).toThrow(/^sdk\.aiGatewayUrl must not have a login.*aiGatewayToken$/)
    }
  )

  it.each(['https://gateway.test/v1/a/b', "http://127.0.0.1:80/it's", '', undefined])(
    'accepts %j',
    (url) => {
      expect(check(url)).not.toThrow()
    }
  )
})
