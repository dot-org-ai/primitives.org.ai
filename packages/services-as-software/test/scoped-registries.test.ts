/**
 * Every registry in the monorepo extends one `$` through `$.extend`, and none of
 * them writes to the process-wide registry it stands beside.
 */

import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { $ } from 'business-as-code'
import { External } from 'business-as-code/finance'
import { clearRegistry, defineNoun, getAllNouns, nouns } from 'digital-objects'
import { products, registry as productRegistry, type AppDefinition } from 'digital-products'
import {
  builtinProviders,
  createToolExecutor,
  defineTool,
  emailProviders,
  getTool,
  listMCPTools,
  listProviders,
  providers,
  tools,
} from 'digital-tools'
import {
  __resetVerifiersForTests,
  evaluatePredicate,
  getVerifier,
  registerVerifier,
  verifiers,
} from '../src/v3/index.js'

const lookup = (id: string, audience: 'human' | 'both' = 'both') =>
  defineTool({
    id,
    name: id,
    description: 'Look up a record',
    category: 'data',
    options: { audience },
    input: { type: 'object', properties: { key: { type: 'string' } } },
    handler: async ({ key }: { key: string }) => `${id}:${key}`,
  })
// A literal, because App() and the other typed builders also register globally.
const editor: AppDefinition = {
  type: 'app',
  id: 'editor',
  name: 'Editor',
  description: 'Edits text',
  version: '1.0.0',
}
const passing = { name: 'audit', verify: async () => ({ passed: true }) }
const external = External({ verifier: 'audit', spec: {} })

afterEach(() => {
  clearRegistry()
  __resetVerifiersForTests()
})

describe('registries on one $', () => {
  it('composes every registry on one $ and leaves the process-wide ones alone', () => {
    const scoped = $.extend(nouns([defineNoun('Contact', { name: 'string!' })]))
      .extend(products([editor]))
      .extend(tools([lookup('scoped.lookup')]))
      .extend(providers(emailProviders))
      .extend(verifiers([passing]))

    expect(scoped.nouns.get('Contact')?.plural).toBe('contacts')
    expect(scoped.products.listByType('app')).toEqual([editor])
    expect(scoped.tools.list()).toEqual(['scoped.lookup'])
    expect(scoped.providers.has('email.resend')).toBe(true)
    expect(scoped.verifiers.get('audit')).toBe(passing)
    expect(scoped.margin(100, 60)).toBe(40)
    expectTypeOf(scoped.tools.has).returns.toEqualTypeOf<boolean>()

    expect(getAllNouns().size).toBe(0)
    expect(productRegistry.list()).toEqual([])
    expect(getTool('scoped.lookup')).toBeUndefined()
    expect(listProviders()).toEqual([])
    expect(getVerifier('audit')).toBeUndefined()
    for (const name of ['nouns', 'products', 'tools', 'providers', 'verifiers']) {
      expect(name in $).toBe(false)
    }
  })

  it('keeps two $ apart and offers no way to change one after the fact', () => {
    const list = [lookup('a')]
    const first = $.extend(tools(list))
    const second = $.extend(tools([lookup('b')]))
    list.push(lookup('late'))

    expect(first.tools.list()).toEqual(['a'])
    expect(second.tools.list()).toEqual(['b'])
    const all = first.extend(products([])).extend(providers([])).extend(nouns([]))
    for (const set of [all.tools, all.products, all.providers, all.nouns]) {
      for (const writer of ['register', 'unregister', 'remove', 'clear']) {
        expect(writer in set).toBe(false)
      }
    }
  })

  it('rejects a second set of the same kind instead of replacing the first', () => {
    const scoped = $.extend(tools([lookup('a')]))
    expect(() => scoped.extend(tools([lookup('b')]))).toThrow('Extension already added')
  })
})

describe('$.tools', () => {
  it('runs, lists and guards only its own tools', async () => {
    const { tools: own } = $.extend(tools([lookup('open'), lookup('desk', 'human')]))
    expect(await own.execute('open', { key: '1' })).toBe('open:1')
    await expect(own.execute('missing', {})).rejects.toThrow('Tool "missing" not found')
    expect(listMCPTools(own).map(({ name }) => name)).toEqual(['open', 'desk'])

    const agent = createToolExecutor({ executor: { type: 'agent', id: 'a', name: 'A' } }, own)
    expect(agent.listAvailable().map(({ id }) => id)).toEqual(['open'])
    expect(await agent.execute('open', { key: '2' })).toMatchObject({ data: 'open:2' })
    expect(await agent.execute('desk', { key: '2' })).toMatchObject({
      error: { code: 'ACCESS_DENIED' },
    })
  })
})

describe('$.providers', () => {
  it('creates a provider and still validates its config', async () => {
    const scoped = $.extend(providers(builtinProviders))
    expect(scoped.providers.list('email')).toHaveLength(2)
    const resend = await scoped.providers.create('email.resend', { apiKey: 'test' })
    expect(resend.info.id).toBe('email.resend')
    await expect(scoped.providers.create('email.resend', {})).rejects.toThrow('missing required')
    expect(listProviders()).toEqual([])
  })
})

describe('$.verifiers', () => {
  const scoped = $.extend(verifiers([passing]))

  it('resolves external predicates without the process-wide registry', async () => {
    expect((await evaluatePredicate(external, { verifiers: scoped.verifiers })).passed).toBe(true)
    expect((await evaluatePredicate(external, {})).passed).toBe(false)
  })

  it('never falls back to the process-wide registry when it lacks the verifier', async () => {
    const verify = vi.fn(async () => ({ passed: true }))
    registerVerifier({ name: 'audit', verify })
    const empty = $.extend(verifiers([])).verifiers
    expect(await evaluatePredicate(external, { verifiers: empty })).toEqual({
      passed: false,
      failures: ['external[audit]: no verifier registered for "audit"'],
    })
    expect(verify).not.toHaveBeenCalled()
    expect((await evaluatePredicate(external, {})).passed).toBe(true)
  })
})
