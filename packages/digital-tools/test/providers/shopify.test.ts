/** Shopify, by the reference of its GraphQL Admin API 2026-10. Nothing here is a real answer or key. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createShopifyProvider } from '../../src/providers/ecommerce/shopify.js'

interface Sent {
  query: string
  variables: Record<string, any>
}
const at = '2026-01-02T03:00:00Z'
const gid = (type: string, id: number | string) => `gid://shopify/${type}/${id}`
const page = (nodes: unknown[], endCursor?: string) => ({
  nodes,
  pageInfo: { hasNextPage: !!endCursor, endCursor: endCursor ?? null },
})
const failure = (message: string, code?: string, more: object = {}) => ({
  errors: [{ message, ...(code && { extensions: { code } }) }],
  ...more,
})

const realFetch = globalThis.fetch
let sent: Sent[]
/** The answers by turn, or one for each request */
let answer: (request: Sent, count: number) => unknown
const base = 'https://acme.myshopify.com/admin/api/2026-10'
/** The answer to the REST request that makes a product */
let created: (body: any) => Response
const fetch = vi.fn(async (url: URL | string, init: RequestInit = {}) => {
  if (String(url) === `${base}/products.json`) return created(JSON.parse(String(init.body)))
  expect(String(url)).toBe(`${base}/graphql.json`)
  expect(init).toMatchObject({ method: 'POST', redirect: 'manual' })
  expect(new Headers(init.headers).get('x-shopify-access-token')).toBe('made-up')
  expect(new Headers(init.headers).get('content-type')).toBe('application/json')
  const request = JSON.parse(String(init.body)) as Sent
  sent.push(request)
  const result = await answer(request, sent.length)
  return result instanceof Response ? result : Response.json(result)
})
beforeEach(() => {
  sent = []
  fetch.mockClear()
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch
})
afterEach(() => {
  vi.useRealTimers()
  globalThis.fetch = realFetch
})

async function shop() {
  const provider = createShopifyProvider({})
  await provider.initialize({ shopDomain: 'acme', accessToken: 'made-up' })
  return provider
}
const errorOf = async (call: Promise<unknown>): Promise<Error & Record<string, unknown>> =>
  call.then(
    () => expect.fail('It did not throw'),
    (error) => error
  )

const variant = (id: number, more: object = {}) => ({
  ...{ id: gid('ProductVariant', id), title: `V${id}`, price: '5.10', compareAtPrice: null },
  ...{ sku: null, inventoryQuantity: 3, ...more },
})
const image = (id: number, url: string | null = `https://cdn.test/${id}.png`) => ({
  id: gid('MediaImage', id),
  image: url && { url },
})
const product = (id: number, more: object = {}) => ({
  ...{ id: gid('Product', id), title: 'Saw', descriptionHtml: '<p>Cuts</p>', tags: ['a', 'b'] },
  ...{ status: 'ACTIVE', createdAt: at, updatedAt: at },
  ...{
    variants: page([variant(2, { sku: 'S', compareAtPrice: '9.00' })]),
    media: page([image(3)]),
  },
  ...more,
})
const saw = {
  ...{ id: '1', title: 'Saw', description: '<p>Cuts</p>', price: 5.1, compareAtPrice: 9 },
  ...{ sku: 'S', inventory: 3, images: ['https://cdn.test/3.png'], tags: ['a', 'b'] },
  variants: [{ id: '2', title: 'V2', price: 5.1, sku: 'S', inventory: 3 }],
  ...{ status: 'active', url: gid('Product', 1), createdAt: new Date(at), updatedAt: new Date(at) },
}

describe('a request', () => {
  const read = async () => (await shop()).getProduct('1')
  const change = async () => (await shop()).deleteProduct!('1')
  const perhaps = 'may have made the change'

  it.each([
    ['a status', () => Response.json({ errors: 'Invalid API key' }, { status: 401 }), '401 - Inv'],
    ['a missing shop', () => Response.json({ errors: 'Not Found' }, { status: 404 }), '404 - Not'],
    ['an error with status 200', () => failure('Access denied', 'ACCESS_DENIED'), 'Access denied'],
    ['an error beside data', () => failure('No', undefined, { data: { product: null } }), 'No'],
    ['no JSON', () => new Response('<html>'), 'not JSON'],
    ['no data', () => ({}), 'no data'],
  ])('throws for %s, and no answer is null', async (_, result, text) => {
    answer = result
    await expect(read()).rejects.toThrow(text)
    expect(sent).toHaveLength(1)
  })

  it.each<[string, () => unknown, boolean]>([
    ['the network fails', () => Promise.reject(new Error('No network')), true],
    ['status 502', () => new Response('', { status: 502 }), true],
    ['status 408', () => new Response('', { status: 408 }), true],
    ['no JSON', () => new Response('<html>'), true],
    ['an internal error', () => failure('Oops', 'INTERNAL_SERVER_ERROR'), true],
    [
      'an error while reading the result',
      () => failure('No', 'ACCESS_DENIED', { data: { productDelete: { deletedProductId: 'x' } } }),
      true,
    ],
    ['an error of the query', () => failure('Bad', 'argumentLiteralsIncompatible'), false],
    ['status 401', () => Response.json({ errors: 'No' }, { status: 401 }), false],
  ])('sends a change once for %s', async (_, result, isUnknown) => {
    answer = result
    const { message } = await errorOf(change())
    expect(message.includes(perhaps)).toBe(isUnknown)
    expect(sent).toHaveLength(1)
  })

  it.each([
    [303, 1],
    [307, 2],
  ])('follows a redirect with status %i only if it keeps the query', async (status, times) => {
    answer = (_, count) =>
      count === 1
        ? new Response(null, { status, headers: { location: `${base}/graphql.json` } })
        : { data: { productDelete: { deletedProductId: gid('Product', 1), userErrors: [] } } }
    if (times === 2) expect(await change()).toBe(true)
    else await expect(change()).rejects.toThrow(/303.*may have made the change/)
    expect(sent).toHaveLength(times)
  })

  it('waits until Shopify has room for it', async () => {
    vi.useFakeTimers()
    const throttleStatus = { maximumAvailable: 2000, currentlyAvailable: 100, restoreRate: 100 }
    const extensions = { cost: { requestedQueryCost: 400, throttleStatus } }
    answer = (_, count) =>
      count < 3
        ? failure('Throttled', 'THROTTLED', { extensions })
        : { data: { productDelete: { deletedProductId: gid('Product', 1), userErrors: [] } } }
    const done = change()
    await vi.advanceTimersByTimeAsync(2999)
    expect(sent).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(3001)
    expect(await done).toBe(true)
    expect(sent).toHaveLength(3)

    answer = () => failure('Throttled', 'THROTTLED')
    const failed = errorOf(change())
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await failed).message).toBe('Shopify API error: Throttled')
    expect(sent).toHaveLength(6)
  })

  it('throws for what Shopify refuses with status 200', async () => {
    const userErrors = [{ field: ['id'], message: 'is locked' }, { message: 'Try later' }]
    answer = () => ({ data: { productDelete: { deletedProductId: null, userErrors } } })
    const { message } = await errorOf(change())
    expect(message).toBe('Shopify API error: id: is locked; Try later')
  })

  it('throws if Shopify leaves out a filter', async () => {
    const warnings = [{ field: 'vendor', message: 'Invalid search field' }]
    answer = () => ({ data: { products: page([]) }, extensions: { search: [{ warnings }] } })
    const list = (await shop()).listProducts({ vendor: 'x' })
    await expect(list).rejects.toThrow('vendor: Invalid search field')
  })

  it('makes the shop unhealthy if it fails', async () => {
    const provider = await shop()
    answer = () => ({ data: { shop: { id: gid('Shop', 1) } } })
    expect(await provider.healthCheck()).toMatchObject({ healthy: true })
    answer = () => failure('Access denied', 'ACCESS_DENIED')
    expect(await provider.healthCheck()).toMatchObject({ healthy: false })
  })
})

describe('a product', () => {
  it('has numbers as IDs', async () => {
    const provider = await shop()
    answer = () => ({ data: { product: product(1) } })
    expect(await provider.getProduct('1')).toEqual(saw)
    expect(sent[0]!.variables).toEqual({ id: gid('Product', 1) })
    expect(sent[0]!.query).toMatch(/^query \(\$id: ID!\) \{ product\(id: \$id\)/)
    answer = () => ({ data: { product: null } })
    expect(await provider.getProduct('1')).toBeNull()
    expect(await provider.getProduct('saw')).toBeNull()
    expect(sent).toHaveLength(2)
  })

  it('leaves out what it does not have', async () => {
    const empty = variant(2, { inventoryQuantity: null })
    const media = page([image(3, null)])
    answer = () => ({
      data: { product: product(1, { descriptionHtml: '', variants: page([empty]), media }) },
    })
    const found = await (await shop()).getProduct('1')
    for (const name of ['description', 'compareAtPrice', 'sku', 'inventory']) {
      expect(found).not.toHaveProperty(name)
    }
    expect(found).toMatchObject({ images: [], variants: [{ id: '2', title: 'V2', price: 5.1 }] })
  })

  it('has all of its variants and images', async () => {
    answer = ({ query, variables }) => {
      if (query.includes('product(id')) {
        const media = page([image(1)], 'm1')
        return { data: { product: product(1, { variants: page([variant(1)], 'v1'), media }) } }
      }
      expect(variables['id']).toBe(gid('Product', 1))
      if (query.includes('media(first')) {
        expect(query).toContain('query: "media_type:IMAGE"')
        return { data: { node: { media: page([image(2)]) } } }
      }
      const { after } = variables
      return {
        data: {
          node: {
            variants: page([variant(after === 'v1' ? 2 : 3)], after === 'v1' ? 'v2' : undefined),
          },
        },
      }
    }
    const found = await (await shop()).getProduct('1')
    expect(found!.variants!.map(({ id }) => id)).toEqual(['1', '2', '3'])
    expect(found!.images).toHaveLength(2)
    expect(sent).toHaveLength(4)
  })

  it('throws if the cursors of its variants go in turn', async () => {
    answer = ({ query, variables }) => {
      if (sent.length > 6) throw new Error('It does not end')
      const variants = page([variant(1)], variables['after'] === 'v1' ? 'v2' : 'v1')
      return query.includes('product(id')
        ? { data: { product: product(1, { variants }) } }
        : { data: { node: { variants } } }
    }
    await expect((await shop()).getProduct('1')).rejects.toThrow('no new cursor')
    expect(sent).toHaveLength(3)
  })

  it('gets only the updates', async () => {
    answer = () => ({ data: { productUpdate: { product: product(1), userErrors: [] } } })
    const provider = await shop()
    const updates = { title: 'Saw', description: '<p>Cuts</p>', tags: [], status: 'draft' as const }
    expect(await provider.updateProduct('1', updates)).toEqual(saw)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.query).toMatch(
      /^mutation .*productUpdate\(product: \$product, media: \$media\)/
    )
    expect(sent[0]!.variables).toEqual({
      product: {
        ...{ id: gid('Product', 1), title: 'Saw', descriptionHtml: '<p>Cuts</p>' },
        ...{ tags: [], status: 'DRAFT' },
      },
    })
  })

  describe('that gets new images', () => {
    type Media = { id: string; status?: string; image?: { url: string } | null }
    const url = (id: number) => `https://cdn.test/${id}.png`
    const ready = (id: number): Media => ({ ...image(id), status: 'READY' })
    const loading = (id: number, status = 'PROCESSING'): Media => ({ ...image(id, null), status })
    const video: Media = { id: gid('Video', 1) }
    const isImage = ({ status }: Media) => !!status
    const media = (...ids: number[]) => ids.map((id) => gid('MediaImage', id))
    /** What Shopify has, which the fake changes as Shopify does */
    let has: Media[]
    let checks: number
    /** Called before each look at the images after the update */
    let onCheck: () => void
    let refuse: Record<string, () => unknown>
    const names = () => sent.map(({ query }) => /(product\w*|job)\(/.exec(query)![1])
    const deleted = () =>
      sent
        .filter(({ query }) => query.includes('MediaIds'))
        .map(({ variables }) => variables['media'])

    beforeEach(() => {
      vi.useFakeTimers()
      ;[has, checks, onCheck, refuse] = [[ready(3), ready(4)], 0, () => {}, {}]
      let next = 9
      let isUpdated = false
      const whole = () => product(1, { media: page(has.filter(isImage)) })
      answer = ({ query, variables }) => {
        const [, name = ''] = /(product\w*|job)\(/.exec(query)!
        if (refuse[name]) return refuse[name]()
        if (name === 'productUpdate') {
          isUpdated = true
          for (const _ of variables['media'] ?? []) has.push(loading(next++))
          return { data: { productUpdate: { product: whole(), userErrors: [] } } }
        }
        if (name === 'productReorderMedia') {
          for (const { id, newPosition } of variables['moves']) {
            const [moved] = has.splice(
              has.findIndex((entry) => entry.id === id),
              1
            )
            has.splice(Number(newPosition), 0, moved!)
          }
          const job = { id: gid('Job', 'a'), done: false }
          return { data: { productReorderMedia: { job, mediaUserErrors: [] } } }
        }
        if (name === 'job') return { data: { job: { done: true } } }
        if (name === 'productDeleteMedia') {
          has = has.filter(({ id }) => !variables['media'].includes(id))
          return { data: { productDeleteMedia: { deletedMediaIds: [], mediaUserErrors: [] } } }
        }
        if (query.includes('title')) return { data: { product: whole() } }
        if (isUpdated) {
          checks++
          onCheck()
        }
        return { data: { product: { media: page(has) } } }
      }
    })
    const load = () => {
      has = has.map((entry) =>
        entry.status === 'PROCESSING' ? ready(Number(entry.id.split('/').pop())) : entry
      )
    }
    const update = async (images: string[]) => {
      const done = (await shop()).updateProduct('1', { images })
      done.catch(() => {})
      await vi.advanceTimersByTimeAsync(60_000)
      return done
    }

    it('loses the old ones when the new ones are loaded', async () => {
      onCheck = () => {
        expect(deleted()).toEqual([])
        if (checks === 3) load()
      }
      expect((await update(['https://a.test/9.png'])).images).toEqual([url(9)])
      expect(checks).toBe(3)
      expect(sent[1]!.variables).toEqual({
        product: { id: gid('Product', 1) },
        media: [{ originalSource: 'https://a.test/9.png', mediaContentType: 'IMAGE' }],
      })
      expect(sent.at(-2)!.variables).toEqual({ id: gid('Product', 1), media: media(3, 4) })
    })

    it('keeps the old ones if a new one cannot be loaded', async () => {
      onCheck = () => {
        if (checks === 2) has = has.map((entry) => (entry.image ? entry : loading(9, 'FAILED')))
      }
      const error = await errorOf(update(['https://a.test/dead.png']))
      expect(error.message).toMatch(
        /updated the product 1, but .*old.*may still be there.*Shopify could not load a new image/
      )
      expect(checks).toBe(2)
      expect(deleted()).toEqual([])
    })

    it('keeps the old ones if a new one is not loaded in time', async () => {
      const error = await errorOf(update(['https://a.test/slow.png']))
      expect(error.message).toContain('Shopify has not loaded the new images yet')
      expect(checks).toBe(30)
      expect(deleted()).toEqual([])
    })

    it('keeps the listed ones, and puts all in the order of the list', async () => {
      has.unshift(video)
      onCheck = load
      const found = await update(['https://a.test/9.png', url(4)])
      expect(found.images).toEqual([url(9), url(4)])
      expect(sent[1]!.variables['media']).toHaveLength(1)
      expect(deleted()).toEqual([media(3)])
      // The video keeps its place
      expect(has[0]).toEqual(video)
      expect(names()).toEqual([
        ...['product', 'productUpdate', 'product', 'productReorderMedia', 'job'],
        ...['productDeleteMedia', 'product'],
      ])
      expect(sent[3]!.variables['moves'][0]).toEqual({ id: media(9)[0], newPosition: '1' })
    })

    it('does not wait if no old one goes', async () => {
      expect((await update([url(3), url(4), 'https://a.test/9.png'])).images).toEqual([
        url(3),
        url(4),
      ])
      expect(names()).toEqual(['product', 'productUpdate'])
      expect((await update([url(3), url(4)])).images).toEqual([url(3), url(4)])
      expect(deleted()).toEqual([[gid('MediaImage', 9)]])
    })

    it('loses all of them for an empty list', async () => {
      has.push(video)
      expect((await update([])).images).toEqual([])
      expect(sent[1]!.variables).toEqual({ product: { id: gid('Product', 1) } })
      expect(deleted()).toEqual([media(3, 4)])
      expect(has).toEqual([video])
    })

    it.each<[string, () => unknown]>([
      [
        'productReorderMedia',
        () => ({ data: { productReorderMedia: { mediaUserErrors: [{ message: 'Busy' }] } } }),
      ],
      ['job', () => ({ data: { job: { done: false } } })],
      ['productDeleteMedia', () => new Response('', { status: 502 })],
    ])('says that old ones may be left if %s fails', async (name, result) => {
      onCheck = load
      refuse[name] = result
      const { message } = await errorOf(update(['https://a.test/9.png', url(4)]))
      expect(message).toMatch(/updated the product 1, but .*may still be there/)
      expect(deleted()).toHaveLength(name === 'productDeleteMedia' ? 1 : 0)
    })

    it('keeps the old ones if the update fails', async () => {
      refuse['productUpdate'] = () => ({
        data: { productUpdate: { userErrors: [{ message: 'No' }] } },
      })
      await errorOf(update([]))
      expect(sent).toHaveLength(2)
    })
  })

  it('is deleted, or was not there', async () => {
    const provider = await shop()
    const deletedProductId = gid('Product', 1)
    answer = () => ({ data: { productDelete: { deletedProductId, userErrors: [] } } })
    expect(await provider.deleteProduct!('1')).toBe(true)
    expect(sent[0]!.variables).toEqual({ input: { id: gid('Product', 1) } })
    const userErrors = [{ field: ['id'], message: 'Product does not exist' }]
    answer = () => ({ data: { productDelete: { deletedProductId: null, userErrors } } })
    expect(await provider.deleteProduct!('1')).toBe(false)
  })
})

describe('a new product', () => {
  it.each<[string, () => Response, boolean]>([
    [
      'the network',
      () => {
        throw new Error('No network')
      },
      true,
    ],
    ['status 503', () => new Response('', { status: 503 }), true],
    ['status 408', () => new Response('', { status: 408 }), true],
    ['no JSON', () => new Response('<html>'), true],
    ['another answer', () => Response.json({ products: [] }), true],
    [
      'status 422',
      () => Response.json({ errors: { title: ['is blank'] } }, { status: 422 }),
      false,
    ],
  ])('may exist after an error of %s', async (_, result, isUnknown) => {
    created = result
    const { message } = await errorOf((await shop()).createProduct({ title: 'Saw', price: 5 }))
    expect(/product may exist.*Look/.test(message)).toBe(isUnknown)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('the stock', () => {
  const location = gid('Location', 5)
  const done = { data: { inventorySetQuantities: { userErrors: [] } } }
  const quantity = (id: number, quantity: number, locationId = location) => ({
    ...{ inventoryItemId: gid('InventoryItem', id), locationId, quantity },
    changeFromQuantity: null,
  })
  let made: any[]
  beforeEach(() => {
    made = []
    created = ({ product: { variants, ...rest } }) => {
      made.push({ ...rest, variants })
      const record = (more: object, index: number) => ({
        ...{ id: 11 + index, inventory_item_id: 21 + index, inventory_quantity: 0, ...more },
      })
      const times = { created_at: at, updated_at: at }
      return Response.json({
        product: { id: 1, ...rest, ...times, variants: variants.map(record) },
      })
    }
    answer = ({ query }) =>
      query.includes('location') ? { data: { location: { id: location } } } : done
  })

  it('of a new product is set at the primary location', async () => {
    const provider = await shop()
    const product = await provider.createProduct({ title: 'Saw', price: 5, inventory: 4 })
    expect(product).toMatchObject({ id: '1', inventory: 4, variants: [{ id: '11', inventory: 4 }] })
    expect(made[0].variants[0]).toMatchObject({ inventory_management: 'shopify' })
    expect(sent.map(({ query }) => query)).toEqual([
      'query { location { id } }',
      expect.stringMatching(
        /^mutation .*inventorySetQuantities\(input: \$input\) @idempotent\(key: \$key\)/
      ),
    ])
    const { input, key } = sent[1]!.variables
    expect(input).toEqual({
      name: 'available',
      reason: 'correction',
      quantities: [quantity(21, 4)],
    })
    expect(key).toMatch(/^[\w-]{36}$/)
  })

  it('of new variants is set only where it is given', async () => {
    const variants = [
      { title: 'Small', price: 5, inventory: 0 },
      { title: 'Large', price: 6 },
      { title: 'Huge', price: 7, inventory: 2 },
    ]
    const product = await (await shop()).createProduct({ title: 'Saw', price: 5, variants })
    expect(product.variants!.map(({ inventory }) => inventory)).toEqual([0, 0, 2])
    // The names of variants are the values of an option
    expect(made[0].variants.map((variant: any) => variant.option1)).toEqual([
      'Small',
      'Large',
      'Huge',
    ])
    expect(made[0].variants[1]).not.toHaveProperty('inventory_management')
    expect(sent[1]!.variables['input'].quantities).toEqual([quantity(21, 0), quantity(23, 2)])
  })

  it('is not asked for if none is given', async () => {
    await (await shop()).createProduct({ title: 'Saw', price: 5 })
    expect(sent).toHaveLength(0)
  })

  it('stops a product that has no place for it', async () => {
    const provider = await shop()
    const product = { title: 'Saw', price: 5, inventory: 4 }
    answer = () => failure('Access denied for location field.', 'ACCESS_DENIED')
    await expect(provider.createProduct(product)).rejects.toThrow('Access denied for location')
    answer = () => ({ data: { location: null } })
    await expect(provider.createProduct(product)).rejects.toThrow('no location')
    expect(made).toHaveLength(0)
  })

  it('names the product that was made without it', async () => {
    const userErrors = [{ field: ['input'], message: 'Too many' }]
    answer = ({ query }) =>
      query.includes('location')
        ? { data: { location: { id: location } } }
        : { data: { inventorySetQuantities: { userErrors } } }
    const provider = await shop()
    const error = await errorOf(provider.createProduct({ title: 'Saw', price: 5, inventory: 4 }))
    expect(error.message).toMatch(/created the product 1, but .*stock.*Too many/)
    expect(error).toMatchObject({ productId: '1' })
    expect(made).toHaveLength(1)
  })

  const item = (more: object = {}) => ({
    data: {
      productVariant: {
        inventoryItem: {
          ...{ id: gid('InventoryItem', 21), tracked: true },
          inventoryLevels: { nodes: [{ location: { id: gid('Location', 6) } }] },
          ...more,
        },
      },
    },
  })

  it('of a variant is set where it already is', async () => {
    const provider = await shop()
    answer = ({ query }) => (query.startsWith('mutation') ? done : item())
    expect(await provider.updateInventory!('1', '2', 7)).toBe(true)
    expect(await provider.updateInventory!('1', '2', 7)).toBe(true)
    expect(sent[0]!.variables).toEqual({ id: gid('ProductVariant', 2) })
    expect(sent[1]!.variables['input'].quantities).toEqual([quantity(21, 7, gid('Location', 6))])
    // The same key would make the second change nothing
    expect(sent[3]!.variables['key']).not.toBe(sent[1]!.variables['key'])
  })

  it('is not changed without a variant, a location or a count', async () => {
    const provider = await shop()
    answer = () => ({ data: { productVariant: null } })
    expect(await provider.updateInventory!('1', '2', 7)).toBe(false)
    answer = () => item({ inventoryLevels: { nodes: [] } })
    await expect(provider.updateInventory!('1', '2', 7)).rejects.toThrow('No inventory levels')
    answer = () => item({ tracked: false })
    await expect(provider.updateInventory!('1', '2', 7)).rejects.toThrow('does not track')
    expect(sent).toHaveLength(3)
  })
})

const money = (amount: string) => ({ shopMoney: { amount } })
const line = (id: number, more: object = {}) => ({
  ...{ title: `Saw ${id}`, quantity: 2, currentQuantity: 2, unfulfilledQuantity: 2 },
  ...{ originalUnitPriceSet: money('19.99'), product: { id: gid('Product', id) } },
  variant: { id: gid('ProductVariant', id) },
  ...more,
})
const address = {
  ...{ firstName: 'Ann', lastName: null, address1: 'Main St 1', address2: null, city: 'Oslo' },
  ...{ province: null, zip: '0150', country: 'Norway', phone: '+47 1' },
}
const order = (id: number, more: object = {}) => ({
  ...{ id: gid('Order', id), name: '#1001', cancelledAt: null, closedAt: null },
  ...{ displayFinancialStatus: 'PARTIALLY_PAID', displayFulfillmentStatus: 'UNFULFILLED' },
  customer: { id: gid('Customer', 7), defaultEmailAddress: { emailAddress: 'ann@acme.test' } },
  ...{ email: null, currencyCode: 'NOK', createdAt: at, updatedAt: at, lineItems: page([line(3)]) },
  ...{ subtotalPriceSet: money('39.98'), totalTaxSet: money('0.0') },
  ...{ totalShippingPriceSet: money('5.0'), totalPriceSet: money('44.98') },
  ...{ shippingAddress: address, billingAddress: null, ...more },
})
const bought = {
  ...{ id: '1', orderNumber: '#1001', status: 'open', financialStatus: 'partially_paid' },
  ...{ fulfillmentStatus: 'unfulfilled', customerId: '7', email: 'ann@acme.test' },
  lineItems: [{ productId: '3', variantId: '3', title: 'Saw 3', quantity: 2, price: 19.99 }],
  ...{ subtotal: 39.98, tax: 0, shipping: 5, total: 44.98, currency: 'NOK' },
  shippingAddress: {
    ...{ firstName: 'Ann', lastName: '', address1: 'Main St 1', city: 'Oslo' },
    ...{ postalCode: '0150', country: 'Norway', phone: '+47 1' },
  },
  ...{ createdAt: new Date(at), updatedAt: new Date(at) },
}

describe('an order', () => {
  it('has numbers as IDs, and the amounts of the shop', async () => {
    const provider = await shop()
    answer = () => ({ data: { order: order(1) } })
    expect(await provider.getOrder('1')).toEqual(bought)
    expect(sent[0]!.variables).toEqual({ id: gid('Order', 1) })
    answer = () => ({ data: { order: null } })
    expect(await provider.getOrder('1')).toBeNull()
    expect(await provider.getOrder('#1001')).toBeNull()
  })

  it('of nobody for things that are gone', async () => {
    const lineItems = page([line(3, { product: null, variant: null })])
    const more = { customer: null, displayFinancialStatus: null, totalTaxSet: null, lineItems }
    answer = () => ({ data: { order: order(1, more) } })
    const found = await (await shop()).getOrder('1')
    expect(found).toMatchObject({ email: '', financialStatus: 'pending' })
    expect(found!.lineItems[0]).toEqual({
      productId: '',
      title: 'Saw 3',
      quantity: 2,
      price: 19.99,
    })
    for (const name of ['customerId', 'tax', 'billingAddress'])
      expect(found).not.toHaveProperty(name)
  })

  it.each([
    ['FULFILLED', 0, 'fulfilled'],
    ['PARTIALLY_FULFILLED', 1, 'partial'],
    ['RESTOCKED', 2, 'restocked'],
    ['ON_HOLD', 2, 'unfulfilled'],
    ['ON_HOLD', 1, 'partial'],
    ['FULFILLMENT_NOT_REQUIRED', 2, 'unfulfilled'],
  ])('with the status %s and %i of 2 to send is %s', async (status, unfulfilledQuantity, name) => {
    const lineItems = page([line(3, { unfulfilledQuantity })])
    answer = () => ({ data: { order: order(1, { displayFulfillmentStatus: status, lineItems }) } })
    expect(await (await shop()).getOrder('1')).toMatchObject({ fulfillmentStatus: name })
  })

  it('is closed or cancelled', async () => {
    const provider = await shop()
    answer = () => ({ data: { order: order(1, { closedAt: at }) } })
    expect(await provider.getOrder('1')).toMatchObject({ status: 'closed' })
    answer = () => ({ data: { order: order(1, { closedAt: at, cancelledAt: at }) } })
    expect(await provider.getOrder('1')).toMatchObject({ status: 'cancelled' })
  })

  it('has all of its lines', async () => {
    answer = ({ query }) =>
      query.includes('order(id')
        ? { data: { order: order(1, { lineItems: page([line(1)], 'l1') }) } }
        : { data: { node: { lineItems: page([line(2)]) } } }
    const found = await (await shop()).getOrder('1')
    expect(found!.lineItems.map(({ productId }) => productId)).toEqual(['1', '2'])
    expect(sent[1]!.variables).toEqual({ id: gid('Order', 1), after: 'l1' })
  })

  it('without the approval for personal fields leaves them out, and not a missing right', async () => {
    const provider = await shop()
    const message = 'This app is not approved to use the phone field. See the dashboard.'
    const path = ['order', 'shippingAddress', 'phone']
    const data = { order: order(1, { shippingAddress: { ...address, phone: null } }) }
    answer = () => ({ data, errors: [{ message, path }] })
    expect((await provider.getOrder('1'))!.shippingAddress).not.toHaveProperty('phone')
    const denied = 'Access denied for customer field. Required access: `read_customers`.'
    answer = () => ({
      data: { order: order(1, { customer: null }) },
      errors: [
        { message, path },
        { message: denied, path: ['order', 'customer'] },
      ],
    })
    const error = await errorOf(provider.getOrder('1'))
    expect(error.message).toBe(`Shopify API error: ${denied}`)
  })

  it('gets the status as tags', async () => {
    const provider = await shop()
    answer = () => ({ data: { orderUpdate: { order: order(1), userErrors: [] } } })
    expect(await provider.updateOrderStatus!('1', 'packed, urgent')).toEqual(bought)
    expect(sent[0]!.variables).toEqual({
      input: { id: gid('Order', 1), tags: ['packed', 'urgent'] },
    })
    const userErrors = [{ field: ['id'], message: 'Order does not exist' }]
    answer = () => ({ data: { orderUpdate: { order: null, userErrors } } })
    await expect(provider.updateOrderStatus!('1', 'x')).rejects.toThrow('Order does not exist')
  })
})

describe('a list of orders', () => {
  it('has the open ones, newest first, unless it is asked for others', async () => {
    const provider = await shop()
    answer = () => ({ data: { orders: page([order(1)]) } })
    expect(await provider.listOrders()).toEqual({ items: [bought], hasMore: false })
    expect(sent[0]!.query).toContain('sortKey: PROCESSED_AT, reverse: true')
    expect(sent[0]!.variables).toEqual({ first: 20, after: null, query: 'status:"open"' })
    const any = { status: 'any', financialStatus: 'any', fulfillmentStatus: 'any' }
    await provider.listOrders(any)
    await provider.listOrders({ status: 'closed', financialStatus: 'unpaid' })
    await provider.listOrders({
      ...{ financialStatus: 'paid,refunded', fulfillmentStatus: 'partial', customerId: '7' },
      ...{ since: new Date(at), until: new Date('2026-02-01') },
    })
    expect(sent.slice(1).map(({ variables }) => variables['query'])).toEqual([
      null,
      'status:"closed" (financial_status:"authorized" OR financial_status:"partially_paid")',
      `status:"open" (financial_status:"paid" OR financial_status:"refunded") fulfillment_status:"partial" customer_id:"7" created_at:>='2026-01-02T03:00:00.000Z' created_at:<='2026-02-01T00:00:00.000Z'`,
    ])
  })
})

describe('a customer', () => {
  const customer = (more: object = {}) => ({
    ...{ id: gid('Customer', 7), firstName: 'Ann', lastName: null, numberOfOrders: '2' },
    ...{ defaultEmailAddress: { emailAddress: 'ann@acme.test' }, defaultPhoneNumber: null },
    ...{ amountSpent: { amount: '89.96' }, createdAt: at, ...more },
  })
  const ann = {
    ...{ id: '7', email: 'ann@acme.test', firstName: 'Ann', ordersCount: 2, totalSpent: 89.96 },
    createdAt: new Date(at),
  }

  it('has a number as its ID', async () => {
    const provider = await shop()
    answer = () => ({ data: { customer: customer() } })
    expect(await provider.getEcommerceCustomer!('7')).toEqual(ann)
    expect(sent[0]!.variables).toEqual({ id: gid('Customer', 7) })
    const none = { defaultEmailAddress: null, defaultPhoneNumber: { phoneNumber: '+47 1' } }
    answer = () => ({
      data: {
        customer: customer({ ...none, numberOfOrders: '0', amountSpent: { amount: '0.0' } }),
      },
    })
    expect(await provider.getEcommerceCustomer!('7')).toMatchObject({
      ...{ email: '', phone: '+47 1', ordersCount: 0, totalSpent: 0 },
    })
    answer = () => ({ data: { customer: null } })
    expect(await provider.getEcommerceCustomer!('7')).toBeNull()
    expect(await provider.getEcommerceCustomer!('ann@acme.test')).toBeNull()
  })

  it('is in a list, of which a cursor gives the next page', async () => {
    const provider = await shop()
    answer = () => ({ data: { customers: page([customer()], 'c1') } })
    const first = await provider.listEcommerceCustomers!({ limit: 1 })
    expect(first).toMatchObject({ items: [ann], hasMore: true })
    answer = () => ({ data: { customers: page([customer()]) } })
    const last = await provider.listEcommerceCustomers!({ limit: 1, cursor: first.nextCursor! })
    expect(last).toEqual({ items: [ann], hasMore: false })
    expect(sent.map(({ variables }) => variables)).toEqual([
      { first: 1, after: null, query: null },
      { first: 1, after: 'c1', query: null },
    ])
  })
})

describe('a list of products', () => {
  it('asks for each status, and quotes what a filter could misread', async () => {
    const provider = await shop()
    answer = () => ({ data: { products: page([product(1)]) } })
    expect(await provider.listProducts()).toEqual({ items: [saw], hasMore: false })
    const vendor = 'A "B" OR status:draft'
    await provider.listProducts({ status: 'active,draft', vendor, collection: '7' })
    expect(sent.map(({ variables }) => variables['query'])).toEqual([
      '(status:"active" OR status:"archived" OR status:"draft" OR status:"unlisted")',
      '(status:"active" OR status:"draft") vendor:"A \\"B\\" OR status:draft" collection_id:"7"',
    ])
  })

  it('goes on from its cursor with the same filters', async () => {
    const provider = await shop()
    let id = 0
    answer = ({ variables: { first } }) => ({
      data: {
        products: page(
          Array.from({ length: first }, () => product(++id)),
          `c${id}`
        ),
      },
    })
    const list = await provider.listProducts({ limit: 60, status: 'draft' })
    expect(list.items.map((item) => Number(item.id))).toEqual(
      Array.from({ length: 60 }, (_, i) => i + 1)
    )
    // Each query costs less than Shopify's limit
    expect(sent.map(({ variables }) => variables['first'])).toEqual([25, 25, 10])
    expect(sent.map(({ variables }) => variables['after'])).toEqual([null, 'c25', 'c50'])
    expect(list.hasMore).toBe(true)

    sent = []
    answer = () => ({ data: { products: page([]) } })
    const last = await provider.listProducts({ limit: 5, cursor: list.nextCursor! })
    expect(last).toEqual({ items: [], hasMore: false })
    expect(sent[0]!.variables).toEqual({ first: 5, after: 'c60', query: 'status:"draft"' })
  })

  describe('of a vendor', () => {
    /** A shop with products of these vendors, whose cursors are the positions */
    const has = (vendors: string[]) => {
      const all = vendors.map((vendor, index) => product(index, { vendor }))
      answer = ({ query, variables: { first, after } }) => {
        expect(query).toContain('edges { cursor node {')
        const start = after === null ? 0 : Number(after) + 1
        const edges = all
          .slice(start, start + first)
          .map((node, index) => ({ cursor: `${start + index}`, node }))
        const hasNextPage = start + first < all.length
        const pageInfo = { hasNextPage, endCursor: edges.at(-1)?.cursor ?? null }
        return { data: { products: { edges, pageInfo } } }
      }
    }
    const ids = (list: { items: { id: string }[] }) => list.items.map(({ id }) => Number(id))

    it('has full pages from few requests, and each product once', async () => {
      const vendors = Array.from(
        { length: 130 },
        (_, id) => ['Acme Pro', 'Acme', 'ACME', 'X'][id % 4]!
      )
      has(vendors)
      const provider = await shop()
      const found: number[] = []
      const sizes: number[] = []
      let cursor: string | undefined
      do {
        const list = await provider.listProducts(
          cursor ? { limit: 20, cursor } : { limit: 20, vendor: 'Acme' }
        )
        found.push(...ids(list))
        sizes.push(list.items.length)
        cursor = list.nextCursor
      } while (cursor)
      expect(found).toEqual(vendors.flatMap((vendor, id) => (/^acme$/i.test(vendor) ? [id] : [])))
      expect(sizes).toEqual([20, 20, 20, 5])
      expect(new Set(sent.map(({ variables }) => variables['first']))).toEqual(new Set([25]))
      expect(sent).toHaveLength(7)
    })

    it('has no next page if only others are left', async () => {
      has(['Acme', 'Acme', 'Acme Pro'])
      const list = await (await shop()).listProducts({ vendor: 'Acme', limit: 2 })
      expect(ids(list)).toEqual([0, 1])
      expect(list).toMatchObject({ hasMore: false })
      expect(list).not.toHaveProperty('nextCursor')
    })

    it('goes on from a cursor that was stored before', async () => {
      has(['Acme', 'Acme Pro', 'Acme', 'Acme'])
      const cursor = '0:(status:"active") vendor:"Acme"'
      expect(ids(await (await shop()).listProducts({ cursor }))).toEqual([2, 3])
      expect(sent[0]!.variables).toEqual({ first: 25, after: '0', query: cursor.slice(2) })
    })

    it('ends if the cursors go in turn', async () => {
      answer = (_, count) => {
        const pageInfo = { hasNextPage: true, endCursor: count % 2 ? 'a' : 'b' }
        return { data: { products: { edges: [], pageInfo } } }
      }
      const list = (await shop()).listProducts({ vendor: 'x' })
      await expect(list).rejects.toThrow('no new cursor')
      expect(sent).toHaveLength(3)
    })
  })

  it('refuses a limit that is not a whole number above 0', async () => {
    const provider = await shop()
    for (const limit of [-1, 2.5, NaN, Infinity]) {
      for (const options of [{ limit }, { limit, vendor: 'Acme' }])
        await expect(provider.listProducts(options)).rejects.toThrow(`limit is ${limit}`)
      await expect(provider.listEcommerceCustomers!({ limit })).rejects.toThrow(`limit is ${limit}`)
    }
    expect(sent).toHaveLength(0)
    answer = ({ variables: { first } }, count) => {
      const nodes = Array.from({ length: first }, (_, id) => ({
        id: `gid://shopify/Customer/${id}`,
      }))
      return { data: { customers: page(nodes, `c${count}`) } }
    }
    const sizes = []
    for (const limit of [0, undefined, 250, 1000]) {
      const options = { limit } as { limit: number }
      sizes.push((await provider.listEcommerceCustomers!(options)).items.length)
    }
    expect(sizes).toEqual([50, 50, 250, 250])
  })

  it('refuses a cursor from before, and ends if Shopify gives no new one', async () => {
    const provider = await shop()
    answer = () => ({ data: { products: page([], 'same') } })
    await expect(provider.listProducts({ cursor: 'eyJsYXN0' })).rejects.toThrow('without a cursor')
    expect(sent).toHaveLength(0)
    await expect(provider.listProducts({ limit: 250 })).rejects.toThrow('no new cursor')
    expect(sent).toHaveLength(2)
  })
})
