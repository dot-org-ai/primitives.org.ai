/** Two client Workers share one deployment, over real service bindings and Durable Objects. */
import { createExecutionContext, env as testEnv, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
import { describe, expect, it } from 'vitest'
import { ProductCatalogDO, ProductService, ProductServiceCore, type Env } from '../src/worker.js'
import { scopeOf, type TenantHost } from './fixtures/host.js'

const env = testEnv as unknown as Env & Record<'TENANT_A' | 'TENANT_B', Pick<TenantHost, 'open'>>
const details = { name: 'Product', description: 'Secret of A', version: '1.0.0' }

async function clients() {
  return [await env.TENANT_A.open(), await env.TENANT_B.open()] as const
}

// Construct a second owner over the same storage, as eviction and restart do.
function restarted<T>(tenant: string, use: (owner: ProductCatalogDO) => Promise<T>): Promise<T> {
  const id = env.PRODUCT_CATALOG.idFromName(scopeName(scopeOf(tenant)))
  const stub = env.PRODUCT_CATALOG.get(id) as unknown as DurableObjectStub<ProductCatalogDO>
  return runInDurableObject(stub, (_, state) => use(new ProductCatalogDO(state, env)))
}

async function stock(service: Awaited<ReturnType<typeof clients>>[number]) {
  await service.create({ ...details, id: 'p1' })
  await service.addFeature('p1', { id: 'f1', name: 'Search', description: 'Secret feature' })
  await service.publish('p1', '1.0.0', 'Secret changes')
  return service.compose('Suite', ['p1'])
}

async function contents(service: Awaited<ReturnType<typeof clients>>[number]) {
  return {
    products: await service.list(),
    features: await service.listFeatures('p1'),
    versions: await service.listVersions('p1'),
    bundles: await service.listBundles(),
  }
}

describe('two client Workers that share one deployment', () => {
  it('cannot list, read, change or delete the data of each other', async () => {
    const [a, b] = await clients()
    const bundle = await stock(a)
    const before = await contents(a)

    expect(await contents(b)).toEqual({ products: [], features: [], versions: [], bundles: [] })
    expect(await b.get('p1')).toBeNull()
    expect(await b.getVersion('p1', '1.0.0')).toBeNull()
    expect(await b.getBundle(bundle.id)).toBeNull()

    await expect(b.update('p1', { description: 'Changed by B' })).rejects.toThrow('not found')
    await expect(b.updateFeature('f1', { name: 'Changed by B' })).rejects.toThrow('not found')
    await expect(b.deprecateVersion('p1', '1.0.0')).rejects.toThrow('not found')
    await expect(b.updateBundle(bundle.id, { name: 'Changed by B' })).rejects.toThrow('not found')
    await expect(b.addFeature('p1', { name: 'x', description: 'x' })).rejects.toThrow('not found')
    await expect(b.publish('p1', '2.0.0')).rejects.toThrow('not found')
    await expect(b.compose('Stolen', ['p1'])).rejects.toThrow('not found')
    expect(await b.delete('p1')).toBe(false)
    expect(await b.removeFeature('f1')).toBe(false)

    expect(await contents(a)).toEqual(before)
  })

  it('can use the same IDs', async () => {
    const [a, b] = await clients()
    await stock(a)
    await stock(b)
    await b.update('p1', { description: 'Changed by B' })
    expect(await b.delete('p1')).toBe(true)
    expect(await a.get('p1')).toMatchObject({ description: 'Secret of A' })
    expect(await a.listFeatures('p1')).toHaveLength(1)
    expect(await a.listVersions('p1')).toHaveLength(1)
  })
})

describe('storage', () => {
  it('keeps products, features, versions and bundles after an eviction', async () => {
    const [a] = await clients()
    await stock(a)
    const before = await contents(a)
    expect(before.products[0]!.createdAt).toBeInstanceOf(Date)
    const after = await restarted('a', async (owner) => ({
      products: await owner.list(),
      features: await owner.listFeatures('p1'),
      versions: await owner.listVersions('p1'),
      bundles: await owner.listBundles(),
    }))
    expect(after).toEqual(before)
  })

  it('lists in the order of creation', async () => {
    const [a] = await clients()
    for (const id of ['c', 'a', 'b']) await a.create({ ...details, id })
    await a.update('c', { name: 'Later' })
    expect((await a.list()).map(({ id }) => id)).toEqual(['c', 'a', 'b'])
  })

  it('deletes only the features and versions of the deleted product', async () => {
    const [a] = await clients()
    await stock(a)
    await a.create({ ...details, id: 'p2' })
    await a.addFeature('p2', { id: 'f2', name: 'Search', description: 'Other' })
    // More than the 128 keys that one storage call accepts
    for (let i = 0; i < 130; i++) await a.addFeature('p1', { name: 'x', description: 'x' })
    await a.delete('p1')
    expect(await a.listFeatures('p1')).toEqual([])
    expect(await a.listVersions('p1')).toEqual([])
    expect(await a.listFeatures('p2')).toHaveLength(1)
  })
})

describe('the scope of a deployment', () => {
  const host = (overrides: object) =>
    new ProductService(createExecutionContext(), { ...env, ...overrides })

  it('refuses connections until the host configures it', () => {
    expect(() => host({ PRODUCT_SCOPE: undefined }).open()).toThrow('PRODUCT_SCOPE')
    expect(() => host({ PRODUCT_SCOPE: { tenant: 'a' } }).open()).toThrow('invalid_scope')
    expect(() => host({ PRODUCT_CATALOG: undefined }).open()).toThrow(
      'bind PRODUCT_CATALOG to ProductCatalogDO'
    )
    expect(() => new ProductServiceCore(env, undefined as never)).toThrow('missing_scope')
  })

  it('ignores a scope supplied by the caller', async () => {
    const [a] = await clients()
    await stock(a)
    const worker = host({})
    const open = worker.open.bind(worker) as (scope: Scope) => ProductServiceCore
    expect(await open(scopeOf('a')).list({ scope: scopeOf('a') } as never)).toEqual([])
  })

  it('denies every operation on a held connection after access is revoked', async () => {
    let granted = true
    const held = new ProductServiceCore(env, { scope: scopeOf('a'), authorize: () => granted })
    await held.create({ ...details, id: 'p1' })
    granted = false
    const operations = Object.getOwnPropertyNames(ProductServiceCore.prototype).filter(
      (name) => name !== 'constructor'
    )
    expect(operations).toHaveLength(17)
    for (const name of operations) {
      await expect(held[name as 'get']('p1'), name).rejects.toThrow('scope_denied')
    }
  })
})
