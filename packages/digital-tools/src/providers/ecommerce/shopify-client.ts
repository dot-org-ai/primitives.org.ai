/**
 * Requests to the GraphQL Admin API of Shopify
 *
 * @see https://shopify.dev/docs/api/admin-graphql/2026-10
 */
import { NotFoundError } from '../not-found.js'
import type { PaginatedResult, PaginationOptions } from '../types.js'

/** Shopify serves a version for about a year, and then answers with its oldest one: this until October 2027 */
export const API_VERSION = '2026-10'

const MAX_REDIRECTS = 5

/** How often a request is sent that Shopify did not start, because too many came before it */
const MAX_ATTEMPTS = 3
const MAX_WAIT_MS = 10_000

/** Shopify's limit for a page, and what its REST API took without a limit */
const MAX_PAGE = 250
const DEFAULT_PAGE = 50

/** The page of a list in one record. A query may cost 1000 points, and a line of an order costs 5. */
export const NESTED_PAGE = 150

/** The shop answers from another address, which must not get the token. The caller must know. */
export class ShopMovedError extends Error {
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

/** Shopify understood a change and refused it. It answers with status 200. */
export class ShopifyUserError extends Error {}

/** A page of a list */
export interface Connection<T> {
  nodes: T[]
  pageInfo: { hasNextPage: boolean; endCursor?: string | null }
}

/** A page of a list with only one of `nodes` and `edges` */
interface ListPage<T> {
  nodes?: T[]
  edges?: { cursor: string; node: T }[]
  pageInfo: Connection<T>['pageInfo']
}

/** The part of a query that asks for a page */
export const page = (selection: string) =>
  `{ nodes { ${selection} } pageInfo { hasNextPage endCursor } }`

interface GraphQLError {
  message: string
  path?: (string | number)[]
  extensions?: { code?: string }
}

interface UserError {
  field?: string[] | null
  message: string
}

interface Answer {
  data?: Record<string, unknown> | null
  errors?: GraphQLError[] | string
  extensions?: {
    cost?: {
      requestedQueryCost?: number
      throttleStatus?: { currentlyAvailable?: number; restoreRate?: number }
    }
    search?: { warnings?: { field?: string; message: string }[] }[]
  }
}

/** The ID of Shopify for a number, which is all that callers see */
export function toGid(type: string, id: string): string {
  if (!/^\d+$/.test(id)) {
    throw new NotFoundError(`Shopify has no ${type} "${id}": its IDs are numbers.`)
  }
  return `gid://shopify/${type}/${id}`
}

/** The number in an ID of Shopify */
export const fromGid = (gid: string) => gid.slice(gid.lastIndexOf('/') + 1)

/** A value of a filter. Without quotes, words such as `OR` and `NOT` have a meaning. */
export const filterValue = (value: string) => JSON.stringify(value)

/** An app without the approval for a personal field gets the record without it, as from REST */
const isRedacted = ({ message, path }: GraphQLError) =>
  !!path && /not approved to use the \w+ field/.test(message)

/** The time until Shopify has room for a request again. It recommends a second if it does not say. */
function waitFor({ extensions }: Answer): number {
  const { requestedQueryCost: cost, throttleStatus } = extensions?.cost ?? {}
  const { currentlyAvailable: available, restoreRate: rate } = throttleStatus ?? {}
  if (cost === undefined || available === undefined || !rate) return 1000
  return Math.max(0, Math.ceil(((cost - available) / rate) * 1000))
}

/**
 * Whether Shopify made no change, by the status. It may have made it before a timeout (408), and a
 * redirect can also be the answer to a change that was made.
 */
export const isRefusal = (status: number) => status >= 400 && status < 500 && status !== 408

/** For a change of which nobody knows whether Shopify made it */
const perhapsDone = (text: string, cause?: unknown) =>
  new Error(
    `${text} (Shopify may have made the change all the same. Look before you try it again.)`,
    { cause }
  )

const textOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export type ShopifyClient = ReturnType<typeof createShopifyClient>

export function createShopifyClient(baseUrl: string, accessToken: string) {
  const endpoint = `${baseUrl}/graphql.json`

  async function post(body: string): Promise<Response> {
    let url = endpoint
    for (let count = 0; ; count++) {
      const response = await fetch(url, {
        method: 'POST',
        // fetch() would send the token on to another host
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
        body,
      })
      const { status } = response
      const location =
        [301, 302, 303, 307, 308].includes(status) && response.headers.get('location')
      if (!location || count === MAX_REDIRECTS) return response
      const from = new URL(url)
      const to = new URL(location, url)
      if (to.origin !== from.origin) throw new ShopMovedError(from, to)
      // The others ask for a GET, which has no query
      if (status !== 307 && status !== 308) return response
      url = to.href
    }
  }

  async function messageOf(response: Response): Promise<string> {
    const { errors } = ((await response.json().catch(() => null)) ?? {}) as Answer
    const text =
      typeof errors === 'string' ? errors : errors ? JSON.stringify(errors) : response.statusText
    return `Shopify API error: ${response.status} - ${text}`
  }

  /**
   * Send a query or a mutation. Throws for each error, also those that Shopify gives with status 200.
   * A mutation is sent again only if Shopify says that it did not start it.
   */
  async function graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const isMutation = query.startsWith('mutation')
    const failed = isMutation
      ? perhapsDone
      : (text: string, cause?: unknown) => new Error(text, { cause })
    const body = JSON.stringify({ query, variables })

    for (let attempt = 1; ; attempt++) {
      const response = await post(body).catch((error: unknown) => {
        throw error instanceof ShopMovedError ? error : failed(textOf(error), error)
      })
      if (!response.ok) {
        const message = await messageOf(response)
        throw isRefusal(response.status) ? new Error(message) : failed(message)
      }
      const answer = (await response.json().catch(() => null)) as Answer | null
      if (typeof answer !== 'object' || !answer) {
        throw failed('Shopify API error: the answer is not JSON')
      }

      const { data, extensions } = answer
      const errors =
        typeof answer.errors === 'string' ? [{ message: answer.errors }] : answer.errors ?? []
      const codes = errors.map((error) => (error as GraphQLError).extensions?.code)
      if (codes.includes('THROTTLED') && !data) {
        // Shopify looks for room before it starts a request
        const wait = waitFor(answer)
        if (attempt < MAX_ATTEMPTS && wait <= MAX_WAIT_MS) {
          await new Promise((resolve) => setTimeout(resolve, wait))
          continue
        }
      }
      const real = errors.filter((error) => !data || !isRedacted(error))
      if (real.length > 0) {
        const message = `Shopify API error: ${real.map((error) => error.message).join('; ')}`
        const isStarted =
          codes.includes('INTERNAL_SERVER_ERROR') || Object.values(data ?? {}).some(Boolean)
        throw isStarted ? failed(message) : new Error(message)
      }
      if (!data) throw failed('Shopify API error: the answer has no data')

      // Shopify leaves out a filter that it does not know, and gives all records
      const warnings = extensions?.search?.flatMap(({ warnings }) => warnings ?? []) ?? []
      if (warnings.length > 0) {
        const texts = warnings.map(({ field, message }) =>
          [field, message].filter(Boolean).join(': ')
        )
        throw new Error(`Shopify API error: ${texts.join('; ')}`)
      }

      if (isMutation) refuseUserErrors(data)
      return data as T
    }
  }

  function refuseUserErrors(data: Record<string, unknown>) {
    for (const [name, result] of Object.entries(data)) {
      if (!result) throw perhapsDone(`Shopify API error: no answer for ${name}`)
      const { userErrors = [], mediaUserErrors = [] } = result as Record<string, UserError[]>
      const errors = [...userErrors, ...mediaUserErrors]
      if (errors.length === 0) continue
      const texts = errors.map(({ field, message }) =>
        field?.length ? `${field.join('.')}: ${message}` : message
      )
      throw new ShopifyUserError(`Shopify API error: ${texts.join('; ')}`)
    }
  }

  /**
   * All entries of a list in one record, of which `first` is the first page
   *
   * @param args - More arguments of the list, such as its filter
   */
  async function all<T>(
    id: string,
    field: string,
    selection: string,
    first: Connection<T>,
    args = ''
  ): Promise<T[]> {
    const type = id.split('/').at(-2)
    const entries = [...first.nodes]
    const seen = new Set<string>()
    let { pageInfo } = first
    while (pageInfo.hasNextPage) {
      const after = pageInfo.endCursor
      if (!after || seen.has(after)) throw new Error('Shopify API error: no new cursor')
      seen.add(after)
      const { node } = await graphql<{ node: Record<string, Connection<T>> | null }>(
        `query ($id: ID!, $after: String) { node(id: $id) { ... on ${type} { ${field}(first: ${NESTED_PAGE}, after: $after${args}) ${page(
          selection
        )} } } }`,
        { id, after }
      )
      const next = node?.[field]
      if (!next) throw new Error(`Shopify no longer has the ${type} ${fromGid(id)}`)
      entries.push(...next.nodes)
      pageInfo = next.pageInfo
    }
    return entries
  }

  /**
   * A page of the list `field`, from as many requests as its cost needs.
   *
   * The cursor for the caller has the filters in it. Shopify wants them again with its own cursor,
   * and without them it would go on with other records.
   *
   * @param chunk - How many records one query may ask for
   * @param args - More arguments of the list, such as its order
   * @param keep - Makes a check for records that a filter should not have found, if it is needed.
   *   Then a page can end within an answer of Shopify, so each record needs its cursor.
   */
  async function list<T>(
    field: string,
    selection: string,
    filters: string[],
    options: PaginationOptions = {},
    chunk: number = MAX_PAGE,
    args = '',
    keep: (query: string) => ((node: T) => boolean) | undefined = () => undefined
  ): Promise<PaginatedResult<T>> {
    if ((options.limit ?? 0) !== 0 && !(Number.isInteger(options.limit) && options.limit! > 0)) {
      throw new Error(`The limit is ${options.limit}, but must be a whole number above 0.`)
    }
    let after: string | null = null
    let query = filters.join(' ')
    if (options.cursor) {
      const end = options.cursor.indexOf(':')
      if (end < 1) {
        throw new Error('This cursor is not of this list. Start the list again without a cursor.')
      }
      after = options.cursor.slice(0, end)
      query = options.cursor.slice(end + 1)
    }
    const items: T[] = []
    const limit = Math.min(options.limit || DEFAULT_PAGE, MAX_PAGE)
    const isKept = keep(query)
    const fields = isKept
      ? `{ edges { cursor node { ${selection} } } pageInfo { hasNextPage endCursor } }`
      : page(selection)
    const seen = new Set([after])
    for (;;) {
      // Few records of an answer may count, so asking for the missing ones could take a request for each
      const first = isKept ? chunk : Math.min(limit - items.length, chunk)
      const data: Record<string, ListPage<T>> = await graphql(
        `query ($first: Int!, $after: String, $query: String) { ${field}(first: $first, after: $after, query: $query${args}) ${fields} }`,
        { first, after, query: query || null }
      )
      const { nodes = [], edges = [], pageInfo } = data[field]!
      items.push(...nodes)
      const kept = isKept ? edges.filter(({ node }) => isKept(node)) : []
      const taken = kept.slice(0, limit - items.length)
      items.push(...taken.map(({ node }) => node))
      if (taken.length > 0 && items.length === limit) {
        if (kept.length === taken.length && !pageInfo.hasNextPage) return { items, hasMore: false }
        return { items, hasMore: true, nextCursor: `${taken.at(-1)!.cursor}:${query}` }
      }
      if (!pageInfo.hasNextPage) return { items, hasMore: false }
      if (!pageInfo.endCursor || seen.has(pageInfo.endCursor)) {
        throw new Error('Shopify API error: no new cursor')
      }
      after = pageInfo.endCursor
      seen.add(after)
      if (items.length >= limit) return { items, hasMore: true, nextCursor: `${after}:${query}` }
    }
  }

  return { graphql, all, list }
}
