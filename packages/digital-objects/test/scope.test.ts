import { describe, expect, it, vi } from 'vitest'
import { bindScope, scopeName, type Scope } from '../src/scope.js'

const scope: Scope = { tenant: 'one', env: 'test', ns: 'shop', branch: 'main', variant: 'a/b' }

describe('scopeName', () => {
  it('gives every scope a distinct name, including labels that contain separators', () => {
    const scopes = [
      scope,
      ...Object.keys(scope).map((part) => ({ ...scope, [part]: 'other' })),
      { ...scope, branch: 'main/a', variant: 'b' },
      { ...scope, branch: 'main","a', variant: 'b' },
      { ...scope, branch: 'main', variant: 'a","b' },
      { ...scope, tenant: 'test', env: 'one' },
      { ...scope, tenant: 'One' },
      { ...scope, tenant: 'one ' },
      { ...scope, tenant: 'global' },
    ]
    const names = scopes.map(scopeName)
    expect(new Set(names).size).toBe(scopes.length)
    expect(names).not.toContain('global')
  })

  it('ignores property order and unrelated fields', () => {
    const { variant, ...rest } = scope
    expect(scopeName({ variant, ...rest, project: 'x' } as Scope)).toBe(scopeName(scope))
  })

  it.each([
    [undefined, 'missing_scope'],
    [null, 'missing_scope'],
    ['global', 'missing_scope'],
    [{}, 'invalid_scope'],
    [{ ...scope, tenant: '' }, 'invalid_scope'],
    [{ ...scope, variant: undefined }, 'invalid_scope'],
    [{ ...scope, tenant: ['one'] }, 'invalid_scope'],
    // An unpaired surrogate would alias U+FFFD once encoded as UTF-8.
    [{ ...scope, tenant: '\ud800' }, 'invalid_scope'],
  ])('refuses %j', (value, message) => {
    expect(() => scopeName(value)).toThrow(message)
  })
})

describe('bindScope', () => {
  it('fixes the scope when the grant is bound', async () => {
    const grant = { scope: { ...scope } }
    const resolve = bindScope(grant)
    grant.scope.tenant = 'two'
    expect(await resolve()).toBe(scopeName(scope))
  })

  it('requires a scope before any call is made', () => {
    expect(() => bindScope(undefined)).toThrow('missing_scope')
    expect(() => bindScope({} as never)).toThrow('missing_scope')
    expect(() => bindScope({ scope, authorize: true } as never)).toThrow('invalid_grant')
  })

  it('checks current access for every call and accepts only true', async () => {
    const authorize = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(true)
    const resolve = bindScope({ scope, authorize })
    await expect(resolve()).resolves.toBe(scopeName(scope))
    for (const answer of [false, undefined, 'yes', 1]) {
      authorize.mockResolvedValueOnce(answer as boolean)
      await expect(resolve()).rejects.toThrow('scope_denied')
    }
    authorize.mockRejectedValueOnce(new Error('directory offline'))
    await expect(resolve()).rejects.toThrow('directory offline')
    expect(authorize).toHaveBeenCalledTimes(6)
  })
})
