/**
 * Notion Knowledge Provider
 *
 * Concrete implementation of KnowledgeProvider using Notion API v1.
 *
 * @packageDocumentation
 */

import type {
  KnowledgeProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  CreatePageOptions,
  PageData,
  PageListOptions,
  PaginatedResult,
  PaginationOptions,
  SpaceData,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'

const NOTION_API_URL = 'https://api.notion.com/v1'
/**
 * The latest version. Since 2025-09-03 a database can have several data sources, which hold its
 * pages, since 2026-03-11 `in_trash` replaces `archived`, and since 2026-12-01 lists have only the
 * title of each page, which is all that this provider reads.
 * @see https://developers.notion.com/reference/versioning
 */
const NOTION_VERSION = '2026-12-01'

// =============================================================================
// Notion API Types
// =============================================================================

/**
 * Notion rich text object
 */
interface NotionRichText {
  type: 'text' | 'mention' | 'equation'
  text?: {
    content: string
    link?: { url: string } | null
  }
  plain_text: string
  annotations?: {
    bold: boolean
    italic: boolean
    strikethrough: boolean
    underline: boolean
    code: boolean
    color: string
  }
  href?: string | null
}

/**
 * Notion user reference
 */
interface NotionUserReference {
  id: string
  object?: 'user'
}

/**
 * Notion icon object
 */
interface NotionIcon {
  type: 'emoji' | 'external' | 'file'
  emoji?: string
  external?: { url: string }
  file?: { url: string; expiry_time?: string }
}

/**
 * Notion cover object
 */
interface NotionCover {
  type: 'external' | 'file'
  external?: { url: string }
  file?: { url: string; expiry_time?: string }
}

/**
 * Notion parent object. A data source as the parent also has the ID of its database.
 * @see https://developers.notion.com/reference/parent-object
 */
interface NotionParent {
  type: 'page_id' | 'database_id' | 'data_source_id' | 'workspace' | 'block_id' | 'agent_id'
  page_id?: string
  database_id?: string
  data_source_id?: string
  workspace?: boolean
  block_id?: string
}

interface NotionProperty {
  type: string
  id: string
  title?: NotionRichText[]
  rich_text?: NotionRichText[]
  [key: string]: unknown
}

/**
 * Notion page object from API
 */
interface NotionPage {
  object: 'page'
  id: string
  created_time: string
  last_edited_time: string
  created_by: NotionUserReference
  last_edited_by: NotionUserReference
  cover: NotionCover | null
  icon: NotionIcon | null
  parent: NotionParent
  in_trash: boolean
  properties: Record<string, NotionProperty>
  url: string
  public_url?: string | null
  child_page?: { title: string }
}

/** What a database and a data source have in common */
interface NotionContainer {
  id: string
  created_time: string
  last_edited_time: string
  created_by: NotionUserReference
  last_edited_by: NotionUserReference
  title: NotionRichText[]
  description: NotionRichText[]
  icon: NotionIcon | null
  cover: NotionCover | null
  parent: NotionParent
  url: string
  public_url?: string | null
  in_trash: boolean
  is_inline: boolean
}

/**
 * Notion database object from API
 * @see https://developers.notion.com/reference/retrieve-database
 */
interface NotionDatabase extends NotionContainer {
  object: 'database'
  data_sources: Array<{ id: string; name: string }>
}

/**
 * Notion data source object from API: the table with the pages of a database
 * @see https://developers.notion.com/reference/data-source
 */
interface NotionDataSource extends NotionContainer {
  object: 'data_source'
  properties: Record<string, NotionProperty>
}

/**
 * Notion API error response
 */
interface NotionErrorResponse {
  object: 'error'
  status: number
  code: string
  message: string
}

/** An answer with an error */
class NotionError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

/** Several messages of Notion as one text, each once. Some end with a period and some do not. */
function joinMessages(messages: string[]): string {
  return [...new Set(messages.map((message) => message.replace(/\.$/, '')))].join('; ')
}

/**
 * Notion paginated response
 */
interface NotionPaginatedResponse<T> {
  object: 'list'
  results: T[]
  next_cursor: string | null
  has_more: boolean
  type?: string
}

/** The parent of a new page */
type NotionNewParent = { page_id: string } | { type: 'data_source_id'; data_source_id: string }

/**
 * The title of a page. The key is the ID of the property, as its name differs. It is `title` in a
 * data source that was made in Notion. A synced one has another ID.
 * @see https://developers.notion.com/reference/page-property-values
 */
interface NotionTitleProperty {
  title: { title: Array<{ text: { content: string } }> }
}

/**
 * Request body for creating a page
 * @see https://developers.notion.com/reference/post-page
 */
interface NotionCreatePageBody {
  parent: NotionNewParent
  properties: NotionTitleProperty
  icon?: { emoji: string }
  cover?: { external: { url: string } }
  children?: NotionBlock[]
}

/**
 * Notion block object
 */
interface NotionBlock {
  object: 'block'
  type: string
  paragraph?: {
    rich_text: Array<{
      type: 'text'
      text: { content: string }
    }>
  }
  [key: string]: unknown
}

/**
 * Request body for the query of a data source
 * @see https://developers.notion.com/reference/query-a-data-source
 */
interface NotionQueryBody {
  page_size?: number
  start_cursor?: string
  filter?: Record<string, unknown>
  sorts?: Array<Record<string, unknown>>
}

/**
 * Request body for search
 * @see https://developers.notion.com/reference/post-search
 */
interface NotionSearchBody {
  query?: string
  page_size?: number
  start_cursor?: string
  filter?: {
    property: 'object'
    value: 'page' | 'data_source'
  }
  sort?: {
    direction: 'ascending' | 'descending'
    timestamp: 'last_edited_time'
  }
}

/**
 * Request body for updating a page
 * @see https://developers.notion.com/reference/patch-page
 */
interface NotionUpdatePageBody {
  properties: Partial<NotionTitleProperty>
  icon?: { emoji: string } | null
  cover?: { external: { url: string } } | null
}

/**
 * Notion provider info
 */
export const notionInfo: ProviderInfo = {
  id: 'knowledge.notion',
  name: 'Notion',
  description: 'Notion workspace and knowledge management platform',
  category: 'knowledge',
  website: 'https://notion.so',
  docsUrl: 'https://developers.notion.com',
  requiredConfig: ['integrationToken'],
  optionalConfig: ['defaultParentId', 'defaultDatabaseId'],
}

/**
 * Create Notion knowledge provider
 */
export function createNotionProvider(config: ProviderConfig): KnowledgeProvider {
  let integrationToken: string
  let defaultParentId: string | undefined
  let defaultDatabaseId: string | undefined
  /** IDs that are known to be of a data source. That of a database can get a second one, so it is not kept. */
  const knownDataSources = new Set<string>()

  /**
   * Make authenticated request to Notion API
   */
  async function notionRequest(endpoint: string, options: RequestInit = {}): Promise<Response> {
    return fetch(`${NOTION_API_URL}${endpoint}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${integrationToken}`,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    })
  }

  /**
   * Convert Notion page to PageData
   */
  function convertNotionPage(notionPage: NotionPage): PageData {
    const title = extractTitle(notionPage)
    const parentId =
      notionPage.parent?.page_id ||
      notionPage.parent?.database_id ||
      notionPage.parent?.data_source_id ||
      undefined
    const icon = notionPage.icon?.emoji || notionPage.icon?.external?.url
    const cover = notionPage.cover?.external?.url || notionPage.cover?.file?.url

    return {
      id: notionPage.id,
      title,
      ...(parentId != null && { parentId }),
      ...(notionPage.parent?.workspace
        ? { spaceId: 'workspace' }
        : parentId !== undefined
        ? { spaceId: parentId }
        : {}),
      url: notionPage.url,
      ...(icon != null && { icon }),
      ...(cover != null && { cover }),
      createdAt: new Date(notionPage.created_time),
      updatedAt: new Date(notionPage.last_edited_time),
      createdBy: notionPage.created_by?.id,
      updatedBy: notionPage.last_edited_by?.id,
    }
  }

  /**
   * Extract title from Notion page properties
   */
  function extractTitle(notionPage: NotionPage | NotionDatabase | NotionDataSource): string {
    // For databases and data sources, title is a top-level property
    if ('title' in notionPage && Array.isArray(notionPage.title)) {
      const dbPage = notionPage as NotionContainer
      if (dbPage.title.length > 0) {
        return dbPage.title.map((t) => t.plain_text).join('')
      }
    }

    // Check for title property in page properties
    const properties = ('properties' in notionPage && notionPage.properties) || {}

    // Look for title or Name property
    for (const [_key, value] of Object.entries(properties)) {
      const prop = value as NotionProperty
      if (prop.type === 'title' && prop.title && prop.title.length > 0) {
        return prop.title.map((t) => t.plain_text).join('')
      }
    }

    // Fallback to page title in child_page parent
    if ('child_page' in notionPage && notionPage.child_page?.title) {
      return notionPage.child_page.title
    }

    return 'Untitled'
  }

  /**
   * Build page properties for creation/update
   */
  function buildPageProperties(title: string): NotionTitleProperty {
    return { title: { title: [{ text: { content: title } }] } }
  }

  /** The error of an answer, with the message of Notion */
  async function errorOf(response: Response, action: string): Promise<NotionError> {
    return new NotionError(`${action}: ${await messageOf(response)}`, response.status)
  }

  async function messageOf(response: Response): Promise<string> {
    const errorData = (await response.json().catch(() => ({}))) as Partial<NotionErrorResponse>
    return errorData?.message || response.statusText
  }

  /**
   * Reads a database or a data source, whichever has the ID. If neither has it, this gives the
   * error of Notion, with the status 404 only if Notion says of both that they do not exist. Any
   * other error, such as a rate limit, is thrown.
   * @see https://developers.notion.com/reference/retrieve-database
   * @see https://developers.notion.com/reference/retrieve-a-data-source
   */
  async function findContainer(
    id: string
  ): Promise<{ found: NotionDatabase | NotionDataSource } | { refusal: NotionError }> {
    const messages: string[] = []
    let status = 404
    for (const kind of ['databases', 'data_sources']) {
      const response = await notionRequest(`/${kind}/${id}`)
      if (response.ok)
        return { found: (await response.json()) as NotionDatabase | NotionDataSource }
      if (!isNotOfKind(response)) throw await errorOf(response, 'Failed to find the database')
      if (response.status !== 404) status = response.status
      messages.push(await messageOf(response))
    }
    const message = `Neither a database nor a data source: ${joinMessages(messages)}`
    return { refusal: new NotionError(message, status) }
  }

  /** Whether an ID can be of another kind of object: Notion does not find it or does not accept it */
  function isNotOfKind(response: Response): boolean {
    return response.status === 404 || response.status === 400
  }

  /** The ID of the data source itself, or of the only one of a database. Never the first of several. */
  function onlyDataSource(found: NotionDatabase | NotionDataSource): string {
    if (found.object === 'data_source') return found.id
    const sources = found.data_sources ?? []
    if (sources.length === 1) return sources[0]!.id
    if (sources.length === 0) {
      throw new Error(`The database ${found.id} has no data source that the integration can read`)
    }
    const names = sources.map(({ id, name }) => `"${name}" (${id})`).join(', ')
    throw new Error(
      `The database ${found.id} has ${sources.length} data sources: ${names}. Pass the ID of one of them instead of the ID of the database.`
    )
  }

  /** The data source for the ID of a database or data source */
  async function dataSourceOf(id: string): Promise<string> {
    if (knownDataSources.has(id)) return id
    const result = await findContainer(id)
    if ('refusal' in result) throw result.refusal
    if (result.found.object === 'data_source') knownDataSources.add(id)
    return onlyDataSource(result.found)
  }

  /**
   * Creates a page under a page, or in a data source. The caller can give the ID of a page, a
   * database or a data source.
   */
  async function postPage(
    body: Omit<NotionCreatePageBody, 'parent'>,
    { parentId, spaceId }: CreatePageOptions
  ): Promise<Response> {
    const pageOrDatabase = parentId || (spaceId ? undefined : defaultParentId)
    const id = pageOrDatabase || spaceId || defaultDatabaseId
    if (!id) {
      throw new Error('Parent ID, space ID, or default parent/database must be provided')
    }

    const post = (parent: NotionNewParent) =>
      notionRequest('/pages', { method: 'POST', body: JSON.stringify({ parent, ...body }) })
    const inDataSource = (data_source_id: string) =>
      post({ type: 'data_source_id', data_source_id })
    if (knownDataSources.has(id)) return inDataSource(id)

    // A parent with dashes is mostly a page, so this asks for a database only if Notion refuses it
    const asPage = pageOrDatabase?.includes('-') ? await post({ page_id: id }) : undefined
    if (asPage && !isNotOfKind(asPage)) return asPage

    let result: Awaited<ReturnType<typeof findContainer>>
    try {
      result = await findContainer(id)
    } catch (error) {
      if (error instanceof NotionError && error.status === 403) return postUnread()
      if (!asPage || !(error instanceof Error)) throw error
      throw new Error(joinMessages([await messageOf(asPage), error.message]))
    }
    if ('refusal' in result) return asPage ?? post({ page_id: id })
    if (result.found.object === 'data_source') knownDataSources.add(id)
    return inDataSource(onlyDataSource(result.found))

    /**
     * For an integration that may insert content, but not read it. It cannot find the data source of
     * a database, so this tries the ID as that of a data source and as that of a page. Notion creates
     * nothing for an ID of another kind.
     * @see https://developers.notion.com/reference/capabilities
     */
    async function postUnread(): Promise<Response> {
      const response = await inDataSource(id!)
      if (response.ok) knownDataSources.add(id!)
      if (!isNotOfKind(response)) return response
      const page = asPage ?? (await post({ page_id: id! }))
      if (!isNotOfKind(page)) return page
      const messages = joinMessages([await messageOf(page), await messageOf(response)])
      throw new Error(
        `${messages}; if this is the ID of a database: The integration cannot read this database. Give it the capability Read content, or pass the ID of the data source.`
      )
    }
  }

  /** A database or data source as a space */
  function convertSpace(container: NotionDatabase | NotionDataSource, id: string): SpaceData {
    const description = container.description?.[0]?.plain_text
    const icon = container.icon?.emoji || container.icon?.external?.url
    return {
      id,
      name: extractTitle(container),
      ...(description != null && { description }),
      ...(icon != null && { icon }),
      url: container.url,
    }
  }

  return {
    info: notionInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      integrationToken = cfg['integrationToken'] as string
      defaultParentId = cfg['defaultParentId'] as string | undefined
      defaultDatabaseId = cfg['defaultDatabaseId'] as string | undefined

      if (!integrationToken) {
        throw new Error('Notion integration token is required')
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        const response = await notionRequest('/users/me')

        return {
          healthy: response.ok,
          latencyMs: Date.now() - start,
          message: response.ok ? 'Connected' : `HTTP ${response.status}`,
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

    async createPage(page: CreatePageOptions): Promise<PageData> {
      const body: Omit<NotionCreatePageBody, 'parent'> = {
        properties: buildPageProperties(page.title),
      }

      if (page.icon) {
        body.icon = { emoji: page.icon }
      }

      if (page.cover) {
        body.cover = { external: { url: page.cover } }
      }

      if (page.content) {
        // Convert simple content to Notion blocks
        body.children = [
          {
            object: 'block',
            type: 'paragraph',
            paragraph: {
              rich_text: [
                {
                  type: 'text',
                  text: { content: page.content },
                },
              ],
            },
          },
        ]
      }

      try {
        const response = await postPage(body, page)

        if (!response.ok) {
          const errorData = (await response
            .json()
            .catch(() => ({}))) as Partial<NotionErrorResponse>
          throw new Error(`Failed to create page: ${errorData?.message || response.statusText}`)
        }

        const notionPage = (await response.json()) as NotionPage
        return convertNotionPage(notionPage)
      } catch (error) {
        throw new Error(
          `Failed to create Notion page: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`
        )
      }
    },

    async getPage(pageId: string): Promise<PageData | null> {
      try {
        const response = await notionRequest(`/pages/${pageId}`)

        if (response.status === 404) {
          return null
        }

        if (!response.ok) {
          const errorData = (await response
            .json()
            .catch(() => ({}))) as Partial<NotionErrorResponse>
          throw new Error(`Failed to get page: ${errorData?.message || response.statusText}`)
        }

        const notionPage = (await response.json()) as NotionPage
        return convertNotionPage(notionPage)
      } catch (error) {
        throw new Error(
          `Failed to get Notion page: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async updatePage(pageId: string, updates: Partial<CreatePageOptions>): Promise<PageData> {
      refuseOptions('notion.updatePage', updates, ['content', 'parentId', 'spaceId'])
      const body: NotionUpdatePageBody = {
        properties: {},
      }

      if (updates.title) {
        body.properties = buildPageProperties(updates.title)
      }

      if (updates.icon !== undefined) {
        body.icon = updates.icon ? { emoji: updates.icon } : null
      }

      if (updates.cover !== undefined) {
        body.cover = updates.cover ? { external: { url: updates.cover } } : null
      }

      try {
        const response = await notionRequest(`/pages/${pageId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        })

        if (!response.ok) {
          const errorData = (await response
            .json()
            .catch(() => ({}))) as Partial<NotionErrorResponse>
          throw new Error(`Failed to update page: ${errorData?.message || response.statusText}`)
        }

        const notionPage = (await response.json()) as NotionPage
        return convertNotionPage(notionPage)
      } catch (error) {
        throw new Error(
          `Failed to update Notion page: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`
        )
      }
    },

    async deletePage(pageId: string): Promise<boolean> {
      try {
        const response = await notionRequest(`/pages/${pageId}`, {
          method: 'PATCH',
          // https://developers.notion.com/reference/trash-page
          body: JSON.stringify({ in_trash: true }),
        })

        if (response.status === 404) return false
        if (!response.ok) {
          const errorData = (await response
            .json()
            .catch(() => ({}))) as Partial<NotionErrorResponse>
          throw new Error(`Failed to delete page: ${errorData?.message || response.statusText}`)
        }

        return true
      } catch (error) {
        throw new Error(
          `Failed to delete Notion page: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`
        )
      }
    },

    async listPages(options?: PageListOptions): Promise<PaginatedResult<PageData>> {
      refuseOptions('notion.listPages', options, ['offset'])
      // If parentId or spaceId is provided, use it; otherwise use defaults
      const parentId = options?.parentId || options?.spaceId || defaultDatabaseId

      if (!parentId) {
        throw new Error(
          'Parent ID, space ID, or default database must be provided for listing pages'
        )
      }

      try {
        const dataSourceId = await dataSourceOf(parentId)
        const body: NotionQueryBody = {
          page_size: options?.limit || 100,
        }

        if (options?.cursor) {
          body.start_cursor = options.cursor
        }

        const response = await notionRequest(`/data_sources/${dataSourceId}/query`, {
          method: 'POST',
          body: JSON.stringify(body),
        })

        if (!response.ok) {
          const errorData = (await response
            .json()
            .catch(() => ({}))) as Partial<NotionErrorResponse>
          throw new Error(`Failed to list pages: ${errorData?.message || response.statusText}`)
        }

        const data = (await response.json()) as NotionPaginatedResponse<NotionPage>
        const pages = data.results.map(convertNotionPage)

        return {
          items: pages,
          hasMore: data.has_more,
          ...(data.next_cursor != null && { nextCursor: data.next_cursor }),
        }
      } catch (error) {
        throw new Error(
          `Failed to list Notion pages: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async searchPages(
      query: string,
      options?: PaginationOptions
    ): Promise<PaginatedResult<PageData>> {
      refuseOptions('notion.searchPages', options, ['offset'])
      try {
        const body: NotionSearchBody = {
          query,
          page_size: options?.limit || 100,
          filter: {
            property: 'object',
            value: 'page',
          },
        }

        if (options?.cursor) {
          body.start_cursor = options.cursor
        }

        const response = await notionRequest('/search', {
          method: 'POST',
          body: JSON.stringify(body),
        })

        if (!response.ok) {
          const errorData = (await response
            .json()
            .catch(() => ({}))) as Partial<NotionErrorResponse>
          throw new Error(`Failed to search pages: ${errorData?.message || response.statusText}`)
        }

        const data = (await response.json()) as NotionPaginatedResponse<NotionPage>
        const pages = data.results.map(convertNotionPage)

        return {
          items: pages,
          hasMore: data.has_more,
          ...(data.next_cursor != null && { nextCursor: data.next_cursor }),
        }
      } catch (error) {
        throw new Error(
          `Failed to search Notion pages: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`
        )
      }
    },

    async listSpaces(): Promise<SpaceData[]> {
      try {
        // Search gives data sources, and no databases
        const sources: NotionDataSource[] = []
        let cursor: string | null = null
        const seen = new Set<string | null>([null])
        do {
          const body: NotionSearchBody = {
            filter: {
              property: 'object',
              value: 'data_source',
            },
            page_size: 100,
            ...(cursor && { start_cursor: cursor }),
          }
          const response = await notionRequest('/search', {
            method: 'POST',
            body: JSON.stringify(body),
          })
          if (!response.ok) throw await errorOf(response, 'Failed to list spaces')

          const data = (await response.json()) as NotionPaginatedResponse<NotionDataSource>
          sources.push(...data.results)
          if (data.has_more && seen.has(data.next_cursor)) {
            throw new Error('Failed to list spaces: Notion gave no new cursor')
          }
          cursor = data.has_more ? data.next_cursor : null
          seen.add(cursor)
        } while (cursor)

        // The ID of the database, as long as it is enough to find the data source
        const databaseOf = ({ parent }: NotionDataSource) =>
          parent?.type === 'database_id' ? parent.database_id : undefined
        const counts = new Map<string | undefined, number>()
        for (const source of sources) {
          counts.set(databaseOf(source), (counts.get(databaseOf(source)) ?? 0) + 1)
        }
        return sources.map((source) => {
          const database = databaseOf(source)
          return convertSpace(source, database && counts.get(database) === 1 ? database : source.id)
        })
      } catch (error) {
        throw new Error(
          `Failed to list Notion spaces: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`
        )
      }
    },

    async getSpace(spaceId: string): Promise<SpaceData | null> {
      try {
        const result = await findContainer(spaceId)
        if ('found' in result) return convertSpace(result.found, result.found.id)
        if (result.refusal.status === 404) return null
        throw result.refusal
      } catch (error) {
        throw new Error(
          `Failed to get Notion space: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },
  }
}

/**
 * Notion provider definition
 */
export const notionProvider = defineProvider(notionInfo, async (config) =>
  createNotionProvider(config)
)
