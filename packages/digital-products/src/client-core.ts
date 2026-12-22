/** Client contracts for digital-products. The caller supplies the transport and endpoint. */

// ==================== Types ====================

interface ProductData {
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

interface FeatureData {
  id: string
  name: string
  description: string
  status: 'draft' | 'beta' | 'ga' | 'deprecated'
  productId: string
  metadata?: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

interface VersionData {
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

interface BundleData {
  id: string
  name: string
  description: string
  productIds: string[]
  pricing?: PricingData
  metadata?: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

interface PricingData {
  model: 'free' | 'one-time' | 'subscription' | 'usage-based'
  amount?: number
  currency?: string
  interval?: 'month' | 'year'
}

interface ListOptions {
  limit?: number
  offset?: number
  status?: string
  type?: string
  orderBy?: string
  order?: 'asc' | 'desc'
}

// ==================== API Type ====================

/**
 * DigitalProductsAPI - Type-safe interface matching ProductServiceCore RPC methods
 *
 * This interface mirrors all public methods on ProductServiceCore so that
 * the RPC client provides full type safety when calling remote methods.
 */
export interface DigitalProductsAPI {
  // Product CRUD
  create(data: Partial<ProductData>): Promise<ProductData>
  get(id: string): Promise<ProductData | null>
  update(id: string, data: Partial<ProductData>): Promise<ProductData>
  delete(id: string): Promise<boolean>
  list(options?: ListOptions): Promise<ProductData[]>

  // Feature Operations
  addFeature(productId: string, featureData: Partial<FeatureData>): Promise<FeatureData>
  updateFeature(featureId: string, data: Partial<FeatureData>): Promise<FeatureData>
  removeFeature(featureId: string): Promise<boolean>
  listFeatures(productId: string): Promise<FeatureData[]>

  // Version Operations
  publish(productId: string, versionStr: string, changelog?: string): Promise<VersionData>
  listVersions(productId: string): Promise<VersionData[]>
  getVersion(productId: string, versionStr: string): Promise<VersionData | null>
  deprecateVersion(productId: string, versionStr: string): Promise<VersionData>

  // Bundle Operations
  compose(name: string, productIds: string[], options?: Partial<BundleData>): Promise<BundleData>
  getBundle(bundleId: string): Promise<BundleData | null>
  updateBundle(bundleId: string, data: Partial<BundleData>): Promise<BundleData>
  listBundles(): Promise<BundleData[]>
}

// ==================== Client Options ====================

/**
 * Options for creating a digital products RPC client
 */
export interface DigitalProductsClientOptions {
  /** Authentication token or API key */
  token?: string
  /** Request timeout in milliseconds */
  timeout?: number
  /** Custom headers to include in requests */
  headers?: Record<string, string>
}

/** Port through which the client reaches a worker. */
export interface DigitalProductsTransport<Client extends DigitalProductsAPI = DigitalProductsAPI> {
  connect(url: string, options?: DigitalProductsClientOptions): Client
}

/** Connect using the caller's transport, preserving its additional client features. */
export function createDigitalProductsClient<Client extends DigitalProductsAPI>(
  transport: DigitalProductsTransport<Client>,
  url: string,
  options?: DigitalProductsClientOptions
): Client {
  return transport.connect(url, options)
}
