/**
 * Worker Export - WorkerEntrypoint for RPC access to Digital Products
 *
 * Exposes ProductServiceCore methods via Cloudflare RPC. Each scope keeps its
 * products, features, versions and bundles in its own ProductCatalogDO.
 *
 * @example
 * ```typescript
 * // wrangler.jsonc
 * {
 *   "services": [
 *     { "binding": "PRODUCTS", "service": "digital-products" }
 *   ]
 * }
 *
 * // worker.ts - consuming service
 * export default {
 *   async fetch(request: Request, env: Env) {
 *     const service = env.PRODUCTS.open()
 *     const product = await service.create({ name: 'My Product', description: 'Test', version: '1.0.0' })
 *     return Response.json(product)
 *   }
 * }
 * ```
 *
 * @packageDocumentation
 */

/// <reference types="@cloudflare/workers-types" />

import { DurableObject, WorkerEntrypoint, RpcTarget } from 'cloudflare:workers'
import { ascendingDates } from 'digital-objects/creation-times'
import {
  accepted,
  bindOwner,
  type Answer,
  type Scope,
  type ScopeGrant,
  type ScopeOwners,
} from 'digital-objects/scope'

export type { Scope, ScopeGrant } from 'digital-objects/scope'

// =============================================================================
// Types
// =============================================================================

export interface ProductData {
  id: string
  name: string
  description: string
  version: string
  status: 'draft' | 'active' | 'deprecated' | 'archived'
  type?: string
  features?: FeatureData[]
  metadata?: Record<string, unknown>
  tags?: string[]
  createdAt: Date
  updatedAt: Date
}

export interface FeatureData {
  id: string
  name: string
  description: string
  status: 'draft' | 'beta' | 'ga' | 'deprecated'
  productId: string
  metadata?: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

export interface VersionData {
  id: string
  productId: string
  version: string
  changelog?: string
  status: 'draft' | 'published' | 'deprecated'
  features?: string[]
  metadata?: Record<string, unknown>
  createdAt: Date
  publishedAt?: Date
}

export interface BundleData {
  id: string
  name: string
  description: string
  productIds: string[]
  pricing?: PricingData
  metadata?: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

export interface PricingData {
  model: 'free' | 'one-time' | 'subscription' | 'usage-based'
  amount?: number
  currency?: string
  interval?: 'month' | 'year'
}

export interface ListOptions {
  limit?: number
  offset?: number
  status?: string
  type?: string
  orderBy?: string
  order?: 'asc' | 'desc'
}

// Cloudflare's generated RPC type narrows unknown payloads to never.
type ProductCatalogStub = Pick<
  ProductCatalogDO,
  Exclude<keyof ProductCatalogDO, keyof DurableObject>
>

/**
 * Environment bindings for the worker
 */
export interface Env {
  AI?: unknown
  PRODUCT_CATALOG: ScopeOwners<ProductCatalogStub>
  /** The scope that ProductService serves. It refuses connections when this is absent. */
  PRODUCT_SCOPE?: Scope
}

// =============================================================================
// ProductCatalogDO
// =============================================================================

const byCreation = (a: { createdAt: Date }, b: { createdAt: Date }) =>
  a.createdAt.getTime() - b.createdAt.getTime()

const missing = (kind: string, id: string) => ({ denied: `${kind} not found: ${id}` })

/** Encoded as JSON, so that no product ID can imitate the boundary before the version. */
const versionKey = (productId: string, version: string) =>
  `version:${JSON.stringify([productId, version])}`

/**
 * Durable Object that owns every product, feature, version and bundle in one scope.
 *
 * The host selects the instance, so nothing here accepts or reports a scope.
 * Everything is read from storage, whose operations hold the input gate, so each
 * check and its write happen in one owner turn.
 */
export class ProductCatalogDO extends DurableObject<Env> {
  /** Never repeats, so that createdAt also gives the order of creation */
  readonly #now = ascendingDates()

  async #all<T extends { createdAt: Date }>(prefix: string): Promise<T[]> {
    return [...(await this.ctx.storage.list<T>({ prefix })).values()].sort(byCreation)
  }

  #product(id: string): Promise<ProductData | undefined> {
    return this.ctx.storage.get(`product:${id}`)
  }

  async create(data: Partial<ProductData>): Promise<Answer<ProductData>> {
    if (!data.name || !data.description || !data.version) {
      return {
        denied: 'Missing required fields: name, description, and version are required',
      }
    }
    const now = this.#now()
    const product: ProductData = {
      id: data.id || crypto.randomUUID(),
      name: data.name,
      description: data.description,
      version: data.version,
      status: data.status || 'draft',
      createdAt: now,
      updatedAt: now,
      ...(data.type !== undefined && { type: data.type }),
      ...(data.metadata !== undefined && { metadata: data.metadata }),
      ...(data.tags !== undefined && { tags: data.tags }),
    }
    await this.ctx.storage.put(`product:${product.id}`, product)
    return { value: product }
  }

  async get(id: string): Promise<ProductData | null> {
    return (await this.#product(id)) ?? null
  }

  async update(id: string, data: Partial<ProductData>): Promise<Answer<ProductData>> {
    const existing = await this.#product(id)
    if (!existing) return missing('Product', id)
    const updated: ProductData = {
      ...existing,
      ...data,
      id: existing.id, // ID cannot be changed
      createdAt: existing.createdAt, // createdAt cannot be changed
      updatedAt: this.#now(),
      // Merge metadata if provided
      ...(data.metadata && { metadata: { ...existing.metadata, ...data.metadata } }),
    }
    await this.ctx.storage.put(`product:${id}`, updated)
    return { value: updated }
  }

  async delete(id: string): Promise<boolean> {
    if (!(await this.#product(id))) return false
    const features = (await this.#all<FeatureData>('feature:')).filter((f) => f.productId === id)
    const versions = await this.listVersions(id)
    const keys = [
      `product:${id}`,
      ...features.map((feature) => `feature:${feature.id}`),
      ...versions.map(({ version }) => versionKey(id, version)),
    ]
    // One call accepts 128 keys. Writes started without waiting in between commit together.
    const deletions: Promise<number>[] = []
    for (let i = 0; i < keys.length; i += 128) {
      deletions.push(this.ctx.storage.delete(keys.slice(i, i + 128)))
    }
    await Promise.all(deletions)
    return true
  }

  async list(options?: ListOptions): Promise<ProductData[]> {
    let result = await this.#all<ProductData>('product:')

    if (options?.status) result = result.filter((p) => p.status === options.status)
    if (options?.type) result = result.filter((p) => p.type === options.type)

    const orderBy = options?.orderBy
    if (orderBy) {
      const direction = options.order === 'desc' ? -1 : 1
      result.sort((a, b) => {
        const aVal = (a as unknown as Record<string, unknown>)[orderBy]
        const bVal = (b as unknown as Record<string, unknown>)[orderBy]
        if (typeof aVal === 'string' && typeof bVal === 'string')
          return direction * aVal.localeCompare(bVal)
        if (aVal instanceof Date && bVal instanceof Date)
          return direction * (aVal.getTime() - bVal.getTime())
        return 0
      })
    }

    const offset = options?.offset || 0
    return result.slice(offset, offset + (options?.limit || result.length))
  }

  async addFeature(productId: string, data: Partial<FeatureData>): Promise<Answer<FeatureData>> {
    if (!(await this.#product(productId))) return missing('Product', productId)
    if (!data.name || !data.description) {
      return { denied: 'Missing required fields: name and description are required' }
    }
    const now = this.#now()
    const feature: FeatureData = {
      id: data.id || crypto.randomUUID(),
      name: data.name,
      description: data.description,
      status: data.status || 'draft',
      productId,
      createdAt: now,
      updatedAt: now,
      ...(data.metadata !== undefined && { metadata: data.metadata }),
    }
    await this.ctx.storage.put(`feature:${feature.id}`, feature)
    return { value: feature }
  }

  async updateFeature(featureId: string, data: Partial<FeatureData>): Promise<Answer<FeatureData>> {
    const existing = await this.ctx.storage.get<FeatureData>(`feature:${featureId}`)
    if (!existing) return missing('Feature', featureId)
    const { id, productId, createdAt } = existing
    const updated = { ...existing, ...data, id, productId, createdAt, updatedAt: this.#now() }
    await this.ctx.storage.put(`feature:${id}`, updated)
    return { value: updated }
  }

  async removeFeature(featureId: string): Promise<boolean> {
    return this.ctx.storage.delete(`feature:${featureId}`)
  }

  async listFeatures(productId: string): Promise<FeatureData[]> {
    return (await this.#all<FeatureData>('feature:')).filter((f) => f.productId === productId)
  }

  async publish(
    productId: string,
    version: string,
    changelog?: string
  ): Promise<Answer<VersionData>> {
    if (!(await this.#product(productId))) return missing('Product', productId)
    if (await this.getVersion(productId, version)) {
      return { denied: `Version ${version} already exists for product ${productId}` }
    }
    const now = this.#now()
    const published: VersionData = {
      id: crypto.randomUUID(),
      productId,
      version,
      status: 'published',
      createdAt: now,
      publishedAt: now,
      ...(changelog !== undefined && { changelog }),
    }
    await this.ctx.storage.put(versionKey(productId, version), published)
    return { value: published }
  }

  async listVersions(productId: string): Promise<VersionData[]> {
    // The key without its version: `version:["id",`
    return this.#all(versionKey(productId, '').slice(0, -3))
  }

  async getVersion(productId: string, version: string): Promise<VersionData | null> {
    return (await this.ctx.storage.get<VersionData>(versionKey(productId, version))) ?? null
  }

  async deprecateVersion(productId: string, version: string): Promise<Answer<VersionData>> {
    const existing = await this.getVersion(productId, version)
    if (!existing) return { denied: `Version ${version} not found for product ${productId}` }
    const deprecated: VersionData = { ...existing, status: 'deprecated' }
    await this.ctx.storage.put(versionKey(productId, version), deprecated)
    return { value: deprecated }
  }

  async compose(
    name: string,
    productIds: string[],
    options?: Partial<BundleData>
  ): Promise<Answer<BundleData>> {
    if (!productIds || productIds.length === 0) {
      return { denied: 'Bundle must contain at least one product' }
    }
    for (const productId of productIds) {
      if (!(await this.#product(productId))) return missing('Product', productId)
    }
    const now = this.#now()
    const bundle: BundleData = {
      id: crypto.randomUUID(),
      name,
      description: options?.description || '',
      productIds,
      createdAt: now,
      updatedAt: now,
      ...(options?.pricing !== undefined && { pricing: options.pricing }),
      ...(options?.metadata !== undefined && { metadata: options.metadata }),
    }
    await this.ctx.storage.put(`bundle:${bundle.id}`, bundle)
    return { value: bundle }
  }

  async getBundle(bundleId: string): Promise<BundleData | null> {
    return (await this.ctx.storage.get<BundleData>(`bundle:${bundleId}`)) ?? null
  }

  async updateBundle(bundleId: string, data: Partial<BundleData>): Promise<Answer<BundleData>> {
    const existing = await this.getBundle(bundleId)
    if (!existing) return missing('Bundle', bundleId)
    const { id, createdAt } = existing
    const updated = { ...existing, ...data, id, createdAt, updatedAt: this.#now() }
    await this.ctx.storage.put(`bundle:${id}`, updated)
    return { value: updated }
  }

  async listBundles(): Promise<BundleData[]> {
    return this.#all('bundle:')
  }
}

// =============================================================================
// ProductServiceCore
// =============================================================================

/**
 * ProductServiceCore - RpcTarget with all product operations
 *
 * Provides CRUD for products, features, versions, and bundles.
 *
 * The host supplies a grant from configuration or an authenticated session.
 * The scope stays fixed for the connection and access is checked on every call.
 */
export class ProductServiceCore extends RpcTarget {
  readonly #owner: () => Promise<ProductCatalogStub>

  constructor(env: Env, grant: ScopeGrant) {
    super()
    this.#owner = bindOwner(env.PRODUCT_CATALOG, grant, 'PRODUCT_CATALOG to ProductCatalogDO')
  }

  /** Create a new product */
  async create(data: Partial<ProductData>): Promise<ProductData> {
    return accepted(await (await this.#owner()).create(data))
  }

  /** Get a product by ID */
  async get(id: string): Promise<ProductData | null> {
    return (await this.#owner()).get(id)
  }

  /** Update a product */
  async update(id: string, data: Partial<ProductData>): Promise<ProductData> {
    return accepted(await (await this.#owner()).update(id, data))
  }

  /** Delete a product with its features and versions */
  async delete(id: string): Promise<boolean> {
    return (await this.#owner()).delete(id)
  }

  /** List products with optional filtering */
  async list(options?: ListOptions): Promise<ProductData[]> {
    return (await this.#owner()).list(options)
  }

  /** Add a feature to a product */
  async addFeature(productId: string, featureData: Partial<FeatureData>): Promise<FeatureData> {
    return accepted(await (await this.#owner()).addFeature(productId, featureData))
  }

  /** Update a feature */
  async updateFeature(featureId: string, data: Partial<FeatureData>): Promise<FeatureData> {
    return accepted(await (await this.#owner()).updateFeature(featureId, data))
  }

  /** Remove a feature */
  async removeFeature(featureId: string): Promise<boolean> {
    return (await this.#owner()).removeFeature(featureId)
  }

  /** List features for a product */
  async listFeatures(productId: string): Promise<FeatureData[]> {
    return (await this.#owner()).listFeatures(productId)
  }

  /** Publish a new version */
  async publish(productId: string, versionStr: string, changelog?: string): Promise<VersionData> {
    return accepted(await (await this.#owner()).publish(productId, versionStr, changelog))
  }

  /** List versions for a product */
  async listVersions(productId: string): Promise<VersionData[]> {
    return (await this.#owner()).listVersions(productId)
  }

  /** Get a specific version */
  async getVersion(productId: string, versionStr: string): Promise<VersionData | null> {
    return (await this.#owner()).getVersion(productId, versionStr)
  }

  /** Deprecate a version */
  async deprecateVersion(productId: string, versionStr: string): Promise<VersionData> {
    return accepted(await (await this.#owner()).deprecateVersion(productId, versionStr))
  }

  /** Compose a bundle from multiple products */
  async compose(
    name: string,
    productIds: string[],
    options?: Partial<BundleData>
  ): Promise<BundleData> {
    return accepted(await (await this.#owner()).compose(name, productIds, options))
  }

  /** Get a bundle by ID */
  async getBundle(bundleId: string): Promise<BundleData | null> {
    return (await this.#owner()).getBundle(bundleId)
  }

  /** Update a bundle */
  async updateBundle(bundleId: string, data: Partial<BundleData>): Promise<BundleData> {
    return accepted(await (await this.#owner()).updateBundle(bundleId, data))
  }

  /** List all bundles */
  async listBundles(): Promise<BundleData[]> {
    return (await this.#owner()).listBundles()
  }
}

// =============================================================================
// ProductService (WorkerEntrypoint)
// =============================================================================

/**
 * ProductService - WorkerEntrypoint for RPC access
 *
 * Provides `open()` method that returns a ProductServiceCore instance
 * with all product management operations. It serves the single scope in the
 * PRODUCT_SCOPE variable. A host with several tenants authenticates each caller and
 * constructs ProductServiceCore with that caller's grant.
 */
export class ProductService extends WorkerEntrypoint<Env> {
  /**
   * Open the service and get an RPC-enabled service.
   * Takes no arguments. A caller must not be able to choose a scope.
   *
   * @returns ProductServiceCore instance for RPC calls
   */
  open(): ProductServiceCore {
    const scope = this.env.PRODUCT_SCOPE
    if (!scope) throw new Error('missing_scope: set the PRODUCT_SCOPE variable')
    return new ProductServiceCore(this.env, { scope })
  }

  /**
   * Alias of {@link open} for code that holds a direct instance of this class.
   *
   * @deprecated Use `open()`. This works only on a direct instance: on a service
   * binding `connect` is the built-in method that opens a TCP socket, so the call
   * never reaches this class.
   */
  connect(): ProductServiceCore {
    return this.open()
  }
}

/**
 * Default export for Cloudflare Workers
 */
export default ProductService
