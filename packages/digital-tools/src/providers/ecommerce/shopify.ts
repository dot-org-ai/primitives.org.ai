/**
 * Shopify E-commerce Provider
 *
 * Concrete implementation of EcommerceProvider using the GraphQL Admin API of Shopify, and its REST
 * Admin API for createProduct().
 *
 * @packageDocumentation
 */

import type {
  AddressData,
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
import { createdInPart } from '../created-in-part.js'
import { ifFound, NotFoundError, orNull } from '../not-found.js'
import { refuseOptions } from '../refuse-options.js'
import { urlAt } from '../key-hosts.js'
import {
  API_VERSION,
  createShopifyClient,
  fromGid,
  filterValue,
  NESTED_PAGE,
  page,
  ShopifyUserError,
  ShopMovedError,
  toGid,
} from './shopify-client.js'
import type { Connection, ShopifyClient } from './shopify-client.js'

const MAX_REDIRECTS = 5

// =============================================================================
// Shopify API Response Types
// =============================================================================

/** Shopify made no change */
class RefusedError extends Error {}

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

/** A product from GraphQL */
interface ProductNode {
  id: string
  title: string
  vendor?: string
  descriptionHtml: string
  tags: string[]
  status: string
  createdAt: string
  updatedAt: string
  variants: Connection<VariantNode>
  media: Connection<ImageNode>
}

interface VariantNode {
  id: string
  title: string
  price?: string | null
  compareAtPrice?: string | null
  sku?: string | null
  inventoryQuantity?: number | null
}

interface ImageNode {
  id: string
  /** Missing until Shopify has loaded the image */
  image?: { url: string } | null
}

/** An image, or another file of a product, which has no `status` here */
interface MediaNode extends ImageNode {
  status?: string
}

const MEDIA = 'id ... on MediaImage { status image { url } }'

/** Shopify loads a new image, and puts images in order, after its answer */
const CHECKS = 30
const CHECK_EVERY_MS = 1000

async function waitUntil(isDone: () => Promise<boolean>, text: string): Promise<void> {
  for (let check = 1; !(await isDone()); check++) {
    if (check === CHECKS) throw new Error(text)
    await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS))
  }
}

/** The moves, one after the other, that bring a list into another order. Both have the same IDs. */
function movesFor(from: string[], to: string[]): { id: string; newPosition: string }[] {
  const list = [...from]
  return to.flatMap((id, index) => {
    if (list[index] === id) return []
    list.splice(list.indexOf(id), 1)
    list.splice(index, 0, id)
    return [{ id, newPosition: String(index) }]
  })
}

/** Shopify can also find a part of the name of a vendor. REST gave only the vendor itself. */
function keepVendor(query: string): (node: ProductNode) => boolean {
  const vendor = /(?:^|\s)vendor:("(?:[^"\\]|\\.)*")/.exec(query)?.[1]
  if (!vendor) return () => true
  const name = (JSON.parse(vendor) as string).toLowerCase()
  return (node) => node.vendor?.toLowerCase() === name
}

const VARIANT = 'id title price compareAtPrice sku inventoryQuantity'
const IMAGE = '... on MediaImage { id image { url } }'
const ONLY_IMAGES = ', query: "media_type:IMAGE"'

/** The fields of a product, with this many of its variants and images */
const productFields = (nested: number) =>
  `id title vendor descriptionHtml tags status createdAt updatedAt variants(first: ${nested}) ${page(
    VARIANT
  )} media(first: ${nested}${ONLY_IMAGES}) ${page(IMAGE)}`

/** So many products with 10 variants and 10 images cost less than the 1000 points of a query */
const PRODUCTS_PER_QUERY = 25

interface Money {
  shopMoney: { amount: string }
}

interface AddressNode {
  firstName?: string | null
  lastName?: string | null
  address1?: string | null
  address2?: string | null
  city?: string | null
  province?: string | null
  zip?: string | null
  country?: string | null
  phone?: string | null
}

interface LineNode {
  title: string
  quantity: number
  currentQuantity: number
  unfulfilledQuantity: number
  originalUnitPriceSet?: Money | null
  product?: { id: string } | null
  variant?: { id: string } | null
}

/** An order from GraphQL */
interface OrderNode {
  id: string
  name: string
  cancelledAt?: string | null
  closedAt?: string | null
  displayFinancialStatus?: string | null
  displayFulfillmentStatus: string
  customer?: { id: string; defaultEmailAddress?: { emailAddress?: string | null } | null } | null
  email?: string | null
  lineItems: Connection<LineNode>
  subtotalPriceSet?: Money | null
  totalTaxSet?: Money | null
  totalShippingPriceSet?: Money | null
  totalPriceSet?: Money | null
  currencyCode?: string | null
  shippingAddress?: AddressNode | null
  billingAddress?: AddressNode | null
  createdAt: string
  updatedAt: string
}

const MONEY = '{ shopMoney { amount } }'
const ADDRESS = '{ firstName lastName address1 address2 city province zip country phone }'
const LINE = `title quantity currentQuantity unfulfilledQuantity originalUnitPriceSet ${MONEY} product { id } variant { id }`

/** The fields of an order, with this many of its lines */
const orderFields = (nested: number) =>
  `id name cancelledAt closedAt displayFinancialStatus displayFulfillmentStatus email currencyCode createdAt updatedAt customer { id defaultEmailAddress { emailAddress } } subtotalPriceSet ${MONEY} totalTaxSet ${MONEY} totalShippingPriceSet ${MONEY} totalPriceSet ${MONEY} shippingAddress ${ADDRESS} billingAddress ${ADDRESS} lineItems(first: ${nested}) ${page(
    LINE
  )}`

/** So many orders with 5 lines cost less than the 1000 points of a query */
const ORDERS_PER_QUERY = 20

/** A filter for one of several values */
function eitherOf(name: string, values: string[]): string {
  const filters = values.map((value) => `${name}:${filterValue(value.trim())}`)
  return filters.length === 1 ? filters[0]! : `(${filters.join(' OR ')})`
}

/** A customer from GraphQL */
interface CustomerNode {
  id: string
  firstName?: string | null
  lastName?: string | null
  defaultEmailAddress?: { emailAddress?: string | null } | null
  defaultPhoneNumber?: { phoneNumber?: string | null } | null
  /** A number that can be too large for JSON */
  numberOfOrders?: string | number | null
  amountSpent?: { amount: string } | null
  createdAt: string
}

const CUSTOMER =
  'id firstName lastName defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber } numberOfOrders amountSpent { amount } createdAt'

/** So many customers cost less than the 1000 points of a query */
const CUSTOMERS_PER_QUERY = 200

/**
 * Shopify provider info
 */
export const shopifyInfo: ProviderInfo = {
  id: 'ecommerce.shopify',
  name: 'Shopify',
  description: 'Shopify e-commerce platform',
  category: 'ecommerce',
  website: 'https://www.shopify.com',
  docsUrl: 'https://shopify.dev/docs/api/admin-graphql',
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
  let client: ShopifyClient

  function getHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': accessToken,
    }
  }

  /** Make a product with REST. Nobody knows whether it exists if there is no clear answer. */
  async function postProduct(body: { product: object }): Promise<ShopifyProduct> {
    const unclear = (text: string, cause?: unknown) =>
      new Error(`${text} (The product may exist all the same. Look before you try it again.)`, {
        cause,
      })
    let response: Response
    try {
      response = await send('/products.json', 'POST', body)
    } catch (error) {
      if (error instanceof ShopMovedError || error instanceof RefusedError) throw error
      throw unclear(error instanceof Error ? error.message : String(error), error)
    }
    const answer = (await response.json().catch(() => null)) as { product?: ShopifyProduct } | null
    if (!answer?.product) throw unclear('Shopify API error: the answer has no product')
    return answer.product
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
      const isRefused = response.status >= 400 && response.status < 500
      throw isRefused ? new RefusedError(message) : new Error(message)
    }

    return response
  }

  /** All files of a product, in their order */
  async function readMedia(id: string): Promise<MediaNode[]> {
    const { product } = await client.graphql<{ product: { media: Connection<MediaNode> } | null }>(
      `query ($id: ID!) { product(id: $id) { media(first: ${NESTED_PAGE}) ${page(MEDIA)} } }`,
      { id }
    )
    if (!product) throw new NotFoundError(`Shopify has no product ${fromGid(id)}`)
    return client.all(id, 'media', MEDIA, product.media)
  }

  /**
   * After the new images were added: wait for them, put all in the order of `wanted`, and only then
   * delete the images `gone`, which nobody can undo.
   *
   * @param wanted - The image that is already there, or `undefined` for a new one
   */
  async function finishImages(
    id: string,
    before: MediaNode[],
    wanted: (MediaNode | undefined)[],
    gone: MediaNode[]
  ): Promise<void> {
    const known = new Set(before.map((entry) => entry.id))
    const count = wanted.filter((entry) => !entry).length
    let media: MediaNode[] = []
    let added: MediaNode[] = []
    await waitUntil(async () => {
      media = await readMedia(id)
      added = media.filter((entry) => entry.status && !known.has(entry.id))
      if (added.some(({ status }) => status === 'FAILED')) {
        throw new Error('Shopify could not load a new image')
      }
      return added.length >= count && added.every(({ status }) => status === 'READY')
    }, 'Shopify has not loaded the new images yet')

    // Other files, such as videos, keep their places
    const present = new Set(media.map((entry) => entry.id))
    const isNext = [...added]
    const first = wanted
      .map((entry) => (entry ?? isNext.shift()!).id)
      .filter((it) => present.has(it))
    const rest = media.flatMap((entry) =>
      entry.status && !first.includes(entry.id) ? [entry.id] : []
    )
    const images = [...first, ...rest]
    const from = media.map((entry) => entry.id)
    const moves = movesFor(
      from,
      media.map((entry) => (entry.status ? images.shift()! : entry.id))
    )
    if (moves.length > 0) {
      const { productReorderMedia } = await client.graphql<{
        productReorderMedia: { job?: { id: string; done: boolean } | null }
      }>(
        'mutation ($id: ID!, $moves: [MoveInput!]!) { productReorderMedia(id: $id, moves: $moves) { job { id done } mediaUserErrors { field message } } }',
        { id, moves }
      )
      const { job } = productReorderMedia
      if (job && !job.done) {
        await waitUntil(async () => {
          const now = await client.graphql<{ job: { done: boolean } | null }>(
            'query ($id: ID!) { job(id: $id) { done } }',
            { id: job.id }
          )
          return !now.job || now.job.done
        }, 'Shopify has not put the images in order yet')
      }
    }

    if (gone.length > 0) {
      await client.graphql(
        'mutation ($id: ID!, $media: [ID!]!) { productDeleteMedia(productId: $id, mediaIds: $media) { deletedMediaIds mediaUserErrors { field message } } }',
        { id, media: gone.map((entry) => entry.id) }
      )
    }
  }

  /** Set the stock that can be sold, whatever it was before */
  async function setStock(
    stock: { inventoryItemId: string; locationId: string; quantity: number }[]
  ): Promise<void> {
    await client.graphql(
      'mutation ($input: InventorySetQuantitiesInput!, $key: String!) { inventorySetQuantities(input: $input) @idempotent(key: $key) { userErrors { field message } } }',
      {
        input: {
          name: 'available',
          reason: 'correction',
          quantities: stock.map((entry) => ({ ...entry, changeFromQuantity: null })),
        },
        key: crypto.randomUUID(),
      }
    )
  }

  /** A product with all of its variants and images */
  async function readProduct(node: ProductNode): Promise<EcommerceProductData> {
    const variants = await client.all(node.id, 'variants', VARIANT, node.variants)
    const images = await client.all(node.id, 'media', IMAGE, node.media, ONLY_IMAGES)
    return mapProductNode(node, variants, images)
  }

  /** An order with all of its lines */
  async function readOrder(node: OrderNode): Promise<OrderData> {
    return mapOrderNode(node, await client.all(node.id, 'lineItems', LINE, node.lineItems))
  }

  async function findProduct(id: string): Promise<ProductNode> {
    const { product } = await client.graphql<{ product: ProductNode | null }>(
      `query ($id: ID!) { product(id: $id) { ${productFields(NESTED_PAGE)} } }`,
      { id }
    )
    if (!product) throw new NotFoundError(`Shopify has no product ${fromGid(id)}`)
    return product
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
      client = createShopifyClient(baseUrl, accessToken)
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        await client.graphql('query { shop { id } }')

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
      // Still with REST, which also publishes the product to the online store. GraphQL does not, and
      // an app needs the scope write_publications to do it.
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
          option1?: string
          inventory_management?: 'shopify'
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
        // They are of a variant, and nothing says of which
        refuseOptions(
          'shopify.createProduct',
          product,
          ['compareAtPrice', 'inventory'],
          'together with variants'
        )
        shopifyProduct.variants = product.variants.map((v) => ({
          title: v.title,
          // Shopify makes the title from the options, and refuses two variants with the same ones
          option1: v.title,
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

      // Shopify ignores a stock in this request, so it is a second one. Find its place first.
      const stock = product.variants?.length
        ? product.variants.map((variant) => variant.inventory)
        : [product.inventory]
      let locationId = ''
      if (stock.some((count) => count != null)) {
        const { location } = await client.graphql<{ location: { id: string } | null }>(
          'query { location { id } }'
        )
        if (!location) throw new Error('Shopify gives no location for the inventory of the product')
        locationId = location.id
        shopifyProduct.variants.forEach((variant, index) => {
          if (stock[index] != null) variant.inventory_management = 'shopify'
        })
      }

      const made = await postProduct({ product: shopifyProduct })
      if (locationId) {
        const productId = made.id.toString()
        try {
          const counted = stock.flatMap((quantity, index) => {
            if (quantity == null) return []
            const variant = made.variants?.[index]
            if (!variant) throw new Error('Shopify gives fewer variants than it got')
            return [{ variant, quantity }]
          })
          await setStock(
            counted.map(({ variant, quantity }) => ({
              inventoryItemId: toGid('InventoryItem', String(variant.inventory_item_id)),
              locationId,
              quantity,
            }))
          )
          for (const { variant, quantity } of counted) variant.inventory_quantity = quantity
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          throw createdInPart(
            `Shopify created the product ${productId}, but did not set its stock: ${reason}`,
            { productId },
            error
          )
        }
      }

      return mapShopifyProduct(made)
    },

    async getProduct(productId: string): Promise<EcommerceProductData | null> {
      return orNull(async () => readProduct(await findProduct(toGid('Product', productId))))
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
      const id = toGid('Product', productId)
      const { title, description, tags, status, images } = updates
      const product = {
        id,
        ...(title && { title }),
        ...(description && { descriptionHtml: description }),
        ...(tags && { tags }),
        ...(status && { status: status.toUpperCase() }),
      }

      // The images are a new list, but Shopify only adds to the old one. A caller can also list the
      // URLs that getProduct() gave: those images stay.
      const before = images ? await readMedia(id) : []
      const gone = before.filter((entry) => entry.status)
      const wanted = (images ?? []).map((url) => {
        const index = gone.findIndex((entry) => entry.image?.url === url)
        return index < 0 ? undefined : gone.splice(index, 1)[0]
      })
      const added = (images ?? []).filter((_, index) => !wanted[index])

      // productSet() replaces images in one step, but its guide says that it removes left-out variants
      const { productUpdate } = await client.graphql<{ productUpdate: { product: ProductNode } }>(
        `mutation ($product: ProductUpdateInput!, $media: [CreateMediaInput!]) { productUpdate(product: $product, media: $media) { product { ${productFields(
          NESTED_PAGE
        )} } userErrors { field message } } }`,
        {
          product,
          ...(added.length > 0 && {
            media: added.map((originalSource) => ({ originalSource, mediaContentType: 'IMAGE' })),
          }),
        }
      )

      // Shopify puts the new ones at the end
      const places = wanted.map((entry) => (entry ? before.indexOf(entry) : before.length))
      const isInOrder = places.every((place, index) => index === 0 || place >= places[index - 1]!)
      let step = 'could not read all of it'
      try {
        if (gone.length === 0 && isInOrder) return await readProduct(productUpdate.product)
        step = 'did not finish its images, so old ones may still be there beside the new ones'
        await finishImages(id, before, wanted, gone)
        step = 'could not read it again'
        return await readProduct(await findProduct(id))
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        throw new Error(`Shopify updated the product ${productId}, but ${step}: ${reason}`, {
          cause: error,
        })
      }
    },

    async deleteProduct(productId: string): Promise<boolean> {
      return ifFound(async () => {
        const id = toGid('Product', productId)
        try {
          await client.graphql(
            'mutation ($input: ProductDeleteInput!) { productDelete(input: $input) { deletedProductId userErrors { field message } } }',
            { input: { id } }
          )
        } catch (error) {
          // The reference gives this text, and there is no code
          if (error instanceof ShopifyUserError && /does not exist/i.test(error.message)) {
            throw new NotFoundError(error.message)
          }
          throw error
        }
      })
    },

    async listProducts(
      options?: ProductListOptions
    ): Promise<PaginatedResult<EcommerceProductData>> {
      refuseOptions('shopify.listProducts', options, ['offset'])
      // The reference calls `active` the default, so ask for each status
      const statuses = options?.status?.split(',') ?? ['active', 'archived', 'draft', 'unlisted']
      const filters = [
        eitherOf('status', statuses),
        ...(options?.vendor ? [`vendor:${filterValue(options.vendor)}`] : []),
        ...(options?.collection ? [`collection_id:${filterValue(options.collection)}`] : []),
      ]
      const { items, ...next } = await client.list<ProductNode>(
        'products',
        productFields(10),
        filters,
        options,
        PRODUCTS_PER_QUERY,
        '',
        keepVendor
      )
      const products: EcommerceProductData[] = []
      for (const node of items) products.push(await readProduct(node))
      return { items: products, ...next }
    },

    async getOrder(orderId: string): Promise<OrderData | null> {
      return orNull(async () => {
        const { order } = await client.graphql<{ order: OrderNode | null }>(
          `query ($id: ID!) { order(id: $id) { ${orderFields(NESTED_PAGE)} } }`,
          { id: toGid('Order', orderId) }
        )
        if (!order) throw new NotFoundError(`Shopify has no order ${orderId}`)
        return readOrder(order)
      })
    },

    async listOrders(options?: OrderListOptions): Promise<PaginatedResult<OrderData>> {
      refuseOptions('shopify.listOrders', options, ['offset'])
      const { status = 'open', financialStatus = 'any', fulfillmentStatus = 'any' } = options ?? {}
      const { customerId, since, until } = options ?? {}
      // `any` and `unpaid` are words of the REST API, which this method took them from
      const financial = financialStatus === 'unpaid' ? 'authorized,partially_paid' : financialStatus
      const filters = [
        ...(status !== 'any' ? [eitherOf('status', status.split(','))] : []),
        ...(financial !== 'any' ? [eitherOf('financial_status', financial.split(','))] : []),
        ...(fulfillmentStatus !== 'any'
          ? [eitherOf('fulfillment_status', fulfillmentStatus.split(','))]
          : []),
        ...(customerId ? [`customer_id:${filterValue(customerId)}`] : []),
        ...(since ? [`created_at:>='${since.toISOString()}'`] : []),
        ...(until ? [`created_at:<='${until.toISOString()}'`] : []),
      ]
      const { items, ...next } = await client.list<OrderNode>(
        'orders',
        orderFields(5),
        filters,
        options,
        ORDERS_PER_QUERY,
        ', sortKey: PROCESSED_AT, reverse: true'
      )
      const orders: OrderData[] = []
      for (const node of items) orders.push(await readOrder(node))
      return { items: orders, ...next }
    },

    async updateOrderStatus(orderId: string, status: string): Promise<OrderData> {
      const tags = status.split(',').flatMap((tag) => tag.trim() || [])
      const { orderUpdate } = await client.graphql<{ orderUpdate: { order: OrderNode } }>(
        `mutation ($input: OrderInput!) { orderUpdate(input: $input) { order { ${orderFields(
          NESTED_PAGE
        )} } userErrors { field message } } }`,
        { input: { id: toGid('Order', orderId), tags } }
      )
      return readOrder(orderUpdate.order).catch((error: Error) => {
        const text = `Shopify set the tags of the order ${orderId}, but could not read all of it`
        throw new Error(`${text}: ${error.message}`, { cause: error })
      })
    },

    async getEcommerceCustomer(customerId: string): Promise<EcommerceCustomerData | null> {
      return orNull(async () => {
        const { customer } = await client.graphql<{ customer: CustomerNode | null }>(
          `query ($id: ID!) { customer(id: $id) { ${CUSTOMER} } }`,
          { id: toGid('Customer', customerId) }
        )
        if (!customer) throw new NotFoundError(`Shopify has no customer ${customerId}`)
        return mapCustomerNode(customer)
      })
    },

    async listEcommerceCustomers(
      options?: PaginationOptions
    ): Promise<PaginatedResult<EcommerceCustomerData>> {
      refuseOptions('shopify.listEcommerceCustomers', options, ['offset'])
      const { items, ...next } = await client.list<CustomerNode>(
        'customers',
        CUSTOMER,
        [],
        options,
        CUSTOMERS_PER_QUERY
      )
      return { items: items.map(mapCustomerNode), ...next }
    },

    async updateInventory(
      _productId: string,
      variantId: string,
      quantity: number
    ): Promise<boolean> {
      return ifFound(async () => {
        const { productVariant } = await client.graphql<{
          productVariant: {
            inventoryItem: {
              id: string
              tracked: boolean
              inventoryLevels: { nodes: { location: { id: string } }[] }
            }
          } | null
        }>(
          'query ($id: ID!) { productVariant(id: $id) { inventoryItem { id tracked inventoryLevels(first: 1) { nodes { location { id } } } } } }',
          { id: toGid('ProductVariant', variantId) }
        )
        if (!productVariant) throw new NotFoundError(`Shopify has no variant ${variantId}`)
        const { id, tracked, inventoryLevels } = productVariant.inventoryItem
        const [level] = inventoryLevels.nodes
        if (!level) throw new Error('No inventory levels found for this variant')
        if (!tracked) {
          throw new Error(
            `Shopify does not track the inventory of the variant ${variantId}. Turn that on in Shopify first.`
          )
        }
        await setStock([{ inventoryItemId: id, locationId: level.location.id, quantity }])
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

/** A product from GraphQL in our format */
function mapProductNode(
  node: ProductNode,
  variants: VariantNode[],
  images: ImageNode[]
): EcommerceProductData {
  const [first] = variants
  const common = ({ price, sku, inventoryQuantity }: VariantNode) => ({
    ...amount('price', price),
    ...(sku != null && { sku }),
    ...(inventoryQuantity != null && { inventory: inventoryQuantity }),
  })
  return {
    id: fromGid(node.id),
    title: node.title,
    ...(node.descriptionHtml && { description: node.descriptionHtml }),
    ...(first && common(first)),
    ...(first && amount('compareAtPrice', first.compareAtPrice)),
    images: images.flatMap(({ image }) => (image ? [image.url] : [])),
    variants: variants.map((variant) => ({
      id: fromGid(variant.id),
      title: variant.title,
      ...common(variant),
    })),
    tags: node.tags,
    status: node.status.toLowerCase(),
    url: node.id,
    createdAt: new Date(node.createdAt),
    updatedAt: new Date(node.updatedAt),
  }
}

/**
 * The words of the REST API. GraphQL has more of them, such as `ON_HOLD`, which do not say whether a
 * part is already sent.
 */
function fulfillmentStatusOf(status: string, lines: LineNode[]): string {
  if (status === 'FULFILLED' || status === 'RESTOCKED') return status.toLowerCase()
  if (status === 'PARTIALLY_FULFILLED') return 'partial'
  const isStarted = lines.some((line) => line.unfulfilledQuantity < line.currentQuantity)
  return isStarted && status !== 'FULFILLMENT_NOT_REQUIRED' ? 'partial' : 'unfulfilled'
}

function mapAddress(address: AddressNode): AddressData {
  return {
    firstName: address.firstName || '',
    lastName: address.lastName || '',
    address1: address.address1 || '',
    ...(address.address2 != null && { address2: address.address2 }),
    city: address.city || '',
    ...(address.province != null && { province: address.province }),
    postalCode: address.zip || '',
    country: address.country || '',
    ...(address.phone != null && { phone: address.phone }),
  }
}

/** An order from GraphQL in our format. The amounts are in the currency of the shop. */
function mapOrderNode(order: OrderNode, lines: LineNode[]): OrderData {
  return {
    id: fromGid(order.id),
    orderNumber: order.name,
    status: order.cancelledAt ? 'cancelled' : order.closedAt ? 'closed' : 'open',
    financialStatus: order.displayFinancialStatus?.toLowerCase() || 'pending',
    fulfillmentStatus: fulfillmentStatusOf(order.displayFulfillmentStatus, lines),
    ...(order.customer && { customerId: fromGid(order.customer.id) }),
    email: order.email || order.customer?.defaultEmailAddress?.emailAddress || '',
    lineItems: lines.map((line) => ({
      productId: line.product ? fromGid(line.product.id) : '',
      ...(line.variant && { variantId: fromGid(line.variant.id) }),
      title: line.title,
      quantity: line.quantity,
      ...amount('price', line.originalUnitPriceSet?.shopMoney.amount),
    })),
    ...amount('subtotal', order.subtotalPriceSet?.shopMoney.amount),
    ...amount('tax', order.totalTaxSet?.shopMoney.amount),
    ...amount('shipping', order.totalShippingPriceSet?.shopMoney.amount),
    ...amount('total', order.totalPriceSet?.shopMoney.amount),
    ...(order.currencyCode && { currency: order.currencyCode }),
    ...(order.shippingAddress && { shippingAddress: mapAddress(order.shippingAddress) }),
    ...(order.billingAddress && { billingAddress: mapAddress(order.billingAddress) }),
    createdAt: new Date(order.createdAt),
    updatedAt: new Date(order.updatedAt),
  }
}

/** A customer from GraphQL in our format */
function mapCustomerNode(customer: CustomerNode): EcommerceCustomerData {
  const phone = customer.defaultPhoneNumber?.phoneNumber
  return {
    id: fromGid(customer.id),
    email: customer.defaultEmailAddress?.emailAddress || '',
    ...(customer.firstName != null && { firstName: customer.firstName }),
    ...(customer.lastName != null && { lastName: customer.lastName }),
    ...(phone != null && { phone }),
    ...(customer.numberOfOrders != null && { ordersCount: Number(customer.numberOfOrders) }),
    ...amount('totalSpent', customer.amountSpent?.amount),
    createdAt: new Date(customer.createdAt),
  }
}

/**
 * Shopify provider definition
 */
export const shopifyProvider = defineProvider(shopifyInfo, async (config) =>
  createShopifyProvider(config)
)
