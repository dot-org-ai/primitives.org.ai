import { describe, expect, it, vi } from 'vitest'
import { accepted, bindOwner, bindScope, putAll, scopeName, type Scope } from '../src/scope.js'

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

describe('bindOwner', () => {
  /** Objects whose stub fails for good after one failure, as a real one does */
  const setup = () => {
    let failing = false
    const calls: string[] = []
    const get = vi.fn((name: string) => {
      let broken = false
      return {
        async add(entry: string) {
          if (broken) throw new Error('broken stub')
          calls.push(entry)
          if (failing) {
            broken = true
            throw new Error('reset')
          }
          return name
        },
      }
    })
    const owners = { idFromName: (name: string) => name, get }
    return { owners, get, calls, fail: (value: boolean) => (failing = value) }
  }

  it('gives every call the one object of the scope, and checks access each time', async () => {
    const { owners, get } = setup()
    let granted = true
    const owner = bindOwner(owners, { scope, authorize: () => granted }, 'STATE to StateDO')
    expect(await (await owner()).add('a')).toBe(scopeName(scope))
    await (await owner()).add('b')
    // One stub delivers calls in order
    expect(get).toHaveBeenCalledTimes(1)
    granted = false
    await expect(owner()).rejects.toThrow('scope_denied')
  })

  it('takes a new stub after a failure, and does not repeat the call', async () => {
    const { owners, calls, fail } = setup()
    const owner = bindOwner(owners, { scope }, 'STATE to StateDO')
    const held = await owner()
    fail(true)
    await expect(held.add('a')).rejects.toThrow('reset')
    fail(false)
    await held.add('b')
    await (await owner()).add('c')
    expect(calls).toEqual(['a', 'b', 'c'])
  })

  it('refuses before any call when the scope or the binding is missing', () => {
    expect(() => bindOwner(setup().owners, undefined, 'STATE to StateDO')).toThrow('missing_scope')
    expect(() => bindOwner(undefined, { scope }, 'STATE to StateDO')).toThrow(
      'missing_owner: bind STATE to StateDO'
    )
  })
})

describe('putAll', () => {
  it('writes everything in one transaction, 128 keys at a time', async () => {
    const put = vi.fn(async (_: Record<string, unknown>) => {})
    const transaction = vi.fn(async (run: (tx: { put: typeof put }) => Promise<void>) =>
      run({ put })
    )
    const entries = Array.from({ length: 200 }, (_, n): [string, unknown] => [`key:${n}`, n])
    await putAll({ transaction }, entries)
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(put.mock.calls.map(([batch]) => Object.keys(batch).length)).toEqual([128, 72])
  })
})

describe('accepted', () => {
  it('returns the value, also one that has a field named denied, and throws a refusal', () => {
    expect(accepted({ value: { denied: 'data' } })).toEqual({ denied: 'data' })
    expect(accepted({ value: null })).toBeNull()
    expect(() => accepted({ denied: 'Not found' })).toThrow('Not found')
  })
})
