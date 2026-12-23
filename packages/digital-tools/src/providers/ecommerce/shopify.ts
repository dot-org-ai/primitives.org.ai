/**
 * Shopify E-commerce Provider
 *
 * Concrete implementation of EcommerceProvider using Shopify Admin REST API.
 *
 * @packageDocumentation
 */

import type {
  EcommerceProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  EcommerceProductData,
  CreateProductOptions,
  ProductListOptions,
  PaginatedResult,
  OrderData,
  OrderListOptions,
  EcommerceCustomerData,
  PaginationOptions,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { ifFound, NotFoundError, orNull } from '../not-found.js'
import { refuseOptions } from '../refuse-options.js'
import { urlAt } from '../key-hosts.js'

/** Shopify serves a version for about a year, and then answers with its oldest one: this until October 2027 */
const API_VERSION = '2026-10'

const MAX_REDIRECTS = 5

/** The shop answers from another address, which must not get the token. The caller must know. */
class ShopMovedError extends Error {
  constructor(from: URL, to: URL) {
    super(
      from.hostname === to.hostname
        ? `Shopify redirects from ${from.origin} to ${to.origin}, which must not get the access token. The shopDomain is right, so look for a proxy in between.`
        : `The Shopify shopDomain ${from.host} redirects to ${
            to.host
          }, which must not get the access token. ${
            to.host.endsWith('.myshopify.com')
              ? `If ${to.host} is your shop, set shopDomain to it.`
              : 'Set shopDomain to the permanent myshopify.com name of the shop.'
          }`
    )
    this.name = 'ShopMovedError'
  }
}

// =============================================================================
// Shopify API Response Types
// =============================================================================

/** Shopify API error response */
interface ShopifyErrorResponse {
  errors?: string | Record<string, string[]>
}

/** Shopify product image from API */
interface ShopifyImage {
  id: number
  src: string
}

/** Shopify product variant from API */
interface ShopifyVariant {
  id: number
  title: string
  price: string
  sku?: string
  inventory_quantity: number
  compare_at_price?: string | null
  inventory_item_id: number
}

/** Shopify product from API */
interface ShopifyProduct {
  id: number
  title: string
  body_html?: string
  vendor?: string
  product_type?: string
  tags?: string
  status?: string
  variants?: ShopifyVariant[]
  images?: ShopifyImage[]
  admin_graphql_api_id?: string
  created_at: string
  updated_at: string
}

/** Shopify address from API */
interface ShopifyAddress {
  first_name?: string
  last_name?: string
  address1?: string
  address2?: string
  city?: string
  province?: string
  zip?: string
  country?: string
  phone?: string
}

/** Shopify line item from API */
interface ShopifyLineItem {
  product_id?: number
  variant_id?: number
  title: string
  quantity: number
  price: string
}

/** Shopify customer reference from API */
interface ShopifyOrderCustomer {
  id?: number
  email?: string
}

/** Shopify order from API */
interface ShopifyOrder {
  id: number
  name?: string
  order_number?: number
  cancelled_at?: string | null
  closed_at?: string | null
  financial_status?: string
  fulfillment_status?: string | null
  customer?: ShopifyOrderCustomer
  email?: string
  line_items?: ShopifyLineItem[]
  subtotal_price?: string
  total_tax?: string
  total_shipping_price_set?: { shop_money?: { amount?: string } }
  total_price?: string
  currency?: string
  shipping_address?: ShopifyAddress
  billing_address?: ShopifyAddress
  created_at: string
  updated_at: string
}

/** Shopify customer from API */
interface ShopifyCustomer {
  id: number
  email?: string
  first_name?: string
  last_name?: string
  phone?: string
  orders_count?: number
  total_spent?: string
  created_at: string
}

/** Shopify inventory level from API */
interface ShopifyInventoryLevel {
  location_id: number
  inventory_item_id: number
  available: number
}

/**
 * Shopify provider info
 */
export const shopifyInfo: ProviderInfo = {
  id: 'ecommerce.shopify',
  name: 'Shopify',
  description: 'Shopify e-commerce platform',
  category: 'ecommerce',
  website: 'https://www.shopify.com',
  docsUrl: 'https://shopify.dev/docs/api/admin-rest',
  requiredConfig: ['shopDomain', 'accessToken'],
  optionalConfig: [],
}

/**
 * Create Shopify e-commerce provider
 */
export function createShopifyProvider(config: ProviderConfig): EcommerceProvider {
  let shopDomain: string
  let accessToken: string
  let baseUrl: string

  function getHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': accessToken,
    }
  }

  async function makeRequest<T>(
    endpoint: string,
    method: string = 'GET',
    body?: unknown
  ): Promise<T> {
    return (await send(endpoint, method, body)).json() as Promise<T>
  }

  /** Request a page of a list. Shopify names the next one in a header. */
  async function requestPage<T>(
    path: string,
    params: URLSearchParams,
    options: PaginationOptions = {}
  ): Promise<{ data: T; hasMore: boolean; nextCursor?: string }> {
    // The cursor has the filters of the first page, and Shopify refuses to get them again
    const query = options.cursor ? new URLSearchParams({ page_info: options.cursor }) : params
    if (options.limit) query.set('limit', String(options.limit))
    const text = query.toString()
    const response = await send(`${path}${text && `?${text}`}`, 'GET')
    const next = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get('link') ?? '')?.[1]
    const nextCursor = next && new URL(next).searchParams.get('page_info')
    const data = (await response.json()) as T
    return { data, hasMore: !!nextCursor, ...(nextCursor && { nextCursor }) }
  }

  async function send(endpoint: string, method: string, body?: unknown): Promise<Response> {
    let url = `${baseUrl}${endpoint}`
    const request = () =>
      fetch(url, {
        method,
        // fetch() would send the token on to another host
        redirect: 'manual',
        headers: getHeaders(),
        ...(body !== undefined && { body: JSON.stringify(body) }),
      })

    let response = await request()
    for (let count = 0; count < MAX_REDIRECTS; count++) {
      const { status } = response
      const location =
        [301, 302, 303, 307, 308].includes(status) && response.headers.get('location')
      if (!location) break
      const from = new URL(url)
      const to = new URL(location, url)
      if (to.origin !== from.origin) throw new ShopMovedError(from, to)
      url = to.href
      // As fetch() does
      if (status === 303 || (status < 307 && method === 'POST')) {
        method = 'GET'
        body = undefined
      }
      response = await request()
    }

    if (!response.ok) {
      const errorData = (await response.json().catch(() => ({}))) as ShopifyErrorResponse
      const errorMessage =
        typeof errorData.errors === 'string'
          ? errorData.errors
          : errorData.errors
          ? JSON.stringify(errorData.errors)
          : response.statusText
      const message = `Shopify API error: ${response.status} - ${errorMessage}`
      throw response.status === 404 ? new NotFoundError(message) : new Error(message)
    }

    return response
  }

  return {
    info: shopifyInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      shopDomain = cfg['shopDomain'] as string
      accessToken = cfg['accessToken'] as string

      if (!shopDomain) {
        throw new Error('Shopify shop domain is required')
      }
      if (!accessToken) {
        throw new Error('Shopify access token is required')
      }

      // Ensure domain has proper format
      const domain = shopDomain.includes('.myshopify.com')
        ? shopDomain
        : `${shopDomain}.myshopify.com`

      baseUrl = urlAt(
        '.myshopify.com',
        `https://${domain}/admin/api/${API_VERSION}`,
        'Shopify shopDomain'
      )
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        await makeRequest('/shop.json', 'GET')

        return {
          healthy: true,
          latencyMs: Date.now() - start,
          message: 'Connected',
          checkedAt: new Date(),
        }
      } catch (error) {
        return {
          healthy: false,
          latencyMs: Date.now() - start,
          message: error instanceof Error ? error.message : 'Unknown error',
          checkedAt: new Date(),
        }
      }
    },

    async dispose(): Promise<void> {
      // No cleanup needed
    },

    async createProduct(product: CreateProductOptions): Promise<EcommerceProductData> {
      // Shopify ignores `inventory_quantity`, which apps can only read. updateInventory() sets it.
      refuseOptions('shopify.createProduct', product, ['inventory'])
      for (const variant of product.variants ?? []) {
        refuseOptions('shopify.createProduct', variant, ['inventory'], 'in variants')
      }
      const shopifyProduct: {
        title: string
        body_html?: string
        product_type: string
        tags: string
        status: string
        variants: Array<{
          title: string
          price: string
          compare_at_price?: string
          sku?: string
        }>
        images?: Array<{ src: string }>
      } = {
        title: product.title,
        ...(product.description != null && { body_html: product.description }),
        product_type: '',
        tags: product.tags?.join(', ') || '',
        status: product.status || 'active',
        variants: [],
      }

      // Add variants
      if (product.variants && product.variants.length > 0) {
        // It is a price of a variant, and nothing says of which
        refuseOptions(
          'shopify.createProduct',
          product,
          ['compareAtPrice'],
          'together with variants'
        )
        shopifyProduct.variants = product.variants.map((v) => ({
          title: v.title,
          price: v.price.toString(),
          ...(v.sku != null && { sku: v.sku }),
        }))
      } else {
        // Single variant
        shopifyProduct.variants = [
          {
            title: 'Default Title',
            price: product.price.toString(),
            ...(product.compareAtPrice != null && {
              compare_at_price: product.compareAtPrice.toString(),
            }),
            ...(product.sku != null && { sku: product.sku }),
          },
        ]
      }

      // Add images
      if (product.images && product.images.length > 0) {
        shopifyProduct.images = product.images.map((url) => ({ src: url }))
      }

      const response = await makeRequest<{ product: ShopifyProduct }>('/products.json', 'POST', {
        product: shopifyProduct,
      })

      return mapShopifyProduct(response.product)
    },

    async getProduct(productId: string): Promise<EcommerceProductData | null> {
      return orNull(async () => {
        const response = await makeRequest<{ product: ShopifyProduct }>(
          `/products/${productId}.json`,
          'GET'
        )
        return mapShopifyProduct(response.product)
      })
    },

    async updateProduct(
      productId: string,
      updates: Partial<CreateProductOptions>
    ): Promise<EcommerceProductData> {
      refuseOptions('shopify.updateProduct', updates, [
        'price',
        'compareAtPrice',
        'sku',
        'inventory',
        'variants',
      ])
      const shopifyUpdates: {
        title?: string
        body_html?: string
        tags?: string
        status?: string
        images?: Array<{ src: string }>
      } = {}

      if (updates.title) shopifyUpdates.title = updates.title
      if (updates.description) shopifyUpdates.body_html = updates.description
      if (updates.tags) shopifyUpdates.tags = updates.tags.join(', ')
      if (updates.status) shopifyUpdates.status = updates.status

      // Handle images update
      if (updates.images) {
        shopifyUpdates.images = updates.images.map((url) => ({ src: url }))
      }

      const response = await makeRequest<{ product: ShopifyProduct }>(
        `/products/${productId}.json`,
        'PUT',
        {
          product: shopifyUpdates,
        }
      )

      return mapShopifyProduct(response.product)
    },

    async deleteProduct(productId: string): Promise<boolean> {
      return ifFound(() => makeRequest(`/products/${productId}.json`, 'DELETE'))
    },

    async listProducts(
      options?: ProductListOptions
    ): Promise<PaginatedResult<EcommerceProductData>> {
      refuseOptions('shopify.listProducts', options, ['offset'])
      const params = new URLSearchParams()

      if (options?.status) params.append('status', options.status)
      if (options?.vendor) params.append('vendor', options.vendor)
      if (options?.collection) params.append('collection_id', options.collection)

      const { data, ...next } = await requestPage<{ products: ShopifyProduct[] }>(
        '/products.json',
        params,
        options
      )
      return { items: data.products.map(mapShopifyProduct), ...next }
    },

    async getOrder(orderId: string): Promise<OrderData | null> {
      return orNull(async () => {
        const response = await makeRequest<{ order: ShopifyOrder }>(
          `/orders/${orderId}.json`,
          'GET'
        )
        return mapShopifyOrder(response.order)
      })
    },

    async listOrders(options?: OrderListOptions): Promise<PaginatedResult<OrderData>> {
      refuseOptions('shopify.listOrders', options, ['offset'])
      const params = new URLSearchParams()

      if (options?.status) params.append('status', options.status)
      if (options?.financialStatus) params.append('financial_status', options.financialStatus)
      if (options?.fulfillmentStatus) params.append('fulfillment_status', options.fulfillmentStatus)
      if (options?.customerId) params.append('customer_id', options.customerId)
      if (options?.since) params.append('created_at_min', options.since.toISOString())
      if (options?.until) params.append('created_at_max', options.until.toISOString())

      const { data, ...next } = await requestPage<{ orders: ShopifyOrder[] }>(
        '/orders.json',
        params,
        options
      )
      return { items: data.orders.map(mapShopifyOrder), ...next }
    },

    async updateOrderStatus(orderId: string, status: string): Promise<OrderData> {
      const response = await makeRequest<{ order: ShopifyOrder }>(
        `/orders/${orderId}.json`,
        'PUT',
        {
          order: {
            id: orderId,
            tags: status,
          },
        }
      )

      return mapShopifyOrder(response.order)
    },

    async getEcommerceCustomer(customerId: string): Promise<EcommerceCustomerData | null> {
      return orNull(async () => {
        const response = await makeRequest<{ customer: ShopifyCustomer }>(
          `/customers/${customerId}.json`,
          'GET'
        )
        return mapShopifyCustomer(response.customer)
      })
    },

    async listEcommerceCustomers(
      options?: PaginationOptions
    ): Promise<PaginatedResult<EcommerceCustomerData>> {
      refuseOptions('shopify.listEcommerceCustomers', options, ['offset'])
      const params = new URLSearchParams()

      const { data, ...next } = await requestPage<{ customers: ShopifyCustomer[] }>(
        '/customers.json',
        params,
        options
      )
      return { items: data.customers.map(mapShopifyCustomer), ...next }
    },

    async updateInventory(
      _productId: string,
      variantId: string,
      quantity: number
    ): Promise<boolean> {
      return ifFound(async () => {
        // First get the inventory item ID from the variant
        const variantResponse = await makeRequest<{ variant: ShopifyVariant }>(
          `/variants/${variantId}.json`,
          'GET'
        )
        const inventoryItemId = variantResponse.variant.inventory_item_id

        // Get inventory levels
        const levelsResponse = await makeRequest<{ inventory_levels: ShopifyInventoryLevel[] }>(
          `/inventory_levels.json?inventory_item_ids=${inventoryItemId}`,
          'GET'
        )

        if (levelsResponse.inventory_levels.length === 0) {
          throw new Error('No inventory levels found for this variant')
        }

        const firstLevel = levelsResponse.inventory_levels[0]
        if (!firstLevel) {
          throw new Error('No inventory levels found for this variant')
        }
        const locationId = firstLevel.location_id

        // Set the inventory level
        await makeRequest('/inventory_levels/set.json', 'POST', {
          location_id: locationId,
          inventory_item_id: inventoryItemId,
          available: quantity,
        })
      })
    },
  }
}

/** An amount of a record, if Shopify gives it. A missing one is not 0. */
function amount<Name extends string>(name: Name, value: string | null | undefined) {
  return (value ? { [name]: parseFloat(value) } : {}) as { [Key in Name]?: number }
}

/**
 * Map Shopify product to our format
 */
function mapShopifyProduct(product: ShopifyProduct): EcommerceProductData {
  const firstVariant = product.variants?.[0]

  return {
    id: product.id.toString(),
    title: product.title,
    ...(product.body_html != null && { description: product.body_html }),
    ...amount('price', firstVariant?.price),
    ...(firstVariant?.compare_at_price && {
      compareAtPrice: parseFloat(firstVariant.compare_at_price),
    }),
    ...(firstVariant?.sku != null && { sku: firstVariant.sku }),
    ...(firstVariant?.inventory_quantity != null && {
      inventory: firstVariant.inventory_quantity,
    }),
    images: product.images?.map((img) => img.src) || [],
    variants:
      product.variants?.map((v) => ({
        id: v.id.toString(),
        title: v.title,
        ...amount('price', v.price),
        ...(v.sku != null && { sku: v.sku }),
        ...(v.inventory_quantity != null && { inventory: v.inventory_quantity }),
      })) || [],
    tags: product.tags ? product.tags.split(', ') : [],
    status: product.status || 'active',
    ...(product.admin_graphql_api_id != null && { url: product.admin_graphql_api_id }),
    createdAt: new Date(product.created_at),
    updatedAt: new Date(product.updated_at),
  }
}

/**
 * Map Shopify order to our format
 */
function mapShopifyOrder(order: ShopifyOrder): OrderData {
  return {
    id: order.id.toString(),
    orderNumber: order.name || order.order_number?.toString() || '',
    status: order.cancelled_at ? 'cancelled' : order.closed_at ? 'closed' : 'open',
    financialStatus: order.financial_status || 'pending',
    fulfillmentStatus: order.fulfillment_status || 'unfulfilled',
    ...(order.customer?.id != null && { customerId: order.customer.id.toString() }),
    email: order.email || order.customer?.email || '',
    lineItems:
      order.line_items?.map((item) => ({
        productId: item.product_id?.toString() || '',
        ...(item.variant_id != null && { variantId: item.variant_id.toString() }),
        title: item.title,
        quantity: item.quantity,
        ...amount('price', item.price),
      })) || [],
    ...amount('subtotal', order.subtotal_price),
    ...amount('tax', order.total_tax),
    ...amount('shipping', order.total_shipping_price_set?.shop_money?.amount),
    ...amount('total', order.total_price),
    ...(order.currency && { currency: order.currency }),
    ...(order.shipping_address && {
      shippingAddress: {
        firstName: order.shipping_address.first_name || '',
        lastName: order.shipping_address.last_name || '',
        address1: order.shipping_address.address1 || '',
        ...(order.shipping_address.address2 != null && {
          address2: order.shipping_address.address2,
        }),
        city: order.shipping_address.city || '',
        ...(order.shipping_address.province != null && {
          province: order.shipping_address.province,
        }),
        postalCode: order.shipping_address.zip || '',
        country: order.shipping_address.country || '',
        ...(order.shipping_address.phone != null && { phone: order.shipping_address.phone }),
      },
    }),
    ...(order.billing_address && {
      billingAddress: {
        firstName: order.billing_address.first_name || '',
        lastName: order.billing_address.last_name || '',
        address1: order.billing_address.address1 || '',
        ...(order.billing_address.address2 != null && {
          address2: order.billing_address.address2,
        }),
        city: order.billing_address.city || '',
        ...(order.billing_address.province != null && {
          province: order.billing_address.province,
        }),
        postalCode: order.billing_address.zip || '',
        country: order.billing_address.country || '',
        ...(order.billing_address.phone != null && { phone: order.billing_address.phone }),
      },
    }),
    createdAt: new Date(order.created_at),
    updatedAt: new Date(order.updated_at),
  }
}

/**
 * Map Shopify customer to our format
 */
function mapShopifyCustomer(customer: ShopifyCustomer): EcommerceCustomerData {
  return {
    id: customer.id.toString(),
    email: customer.email || '',
    ...(customer.first_name != null && { firstName: customer.first_name }),
    ...(customer.last_name != null && { lastName: customer.last_name }),
    ...(customer.phone != null && { phone: customer.phone }),
    ...(customer.orders_count != null && { ordersCount: customer.orders_count }),
    ...amount('totalSpent', customer.total_spent),
    createdAt: new Date(customer.created_at),
  }
}

/**
 * Shopify provider definition
 */
export const shopifyProvider = defineProvider(shopifyInfo, async (config) =>
  createShopifyProvider(config)
)
