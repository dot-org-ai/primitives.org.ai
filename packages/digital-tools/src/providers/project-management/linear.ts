/**
 * Linear Project Management Provider
 *
 * Concrete implementation of ProjectManagementProvider using Linear GraphQL API.
 *
 * @packageDocumentation
 */

import type {
  ProjectManagementProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  PMProjectData,
  CreateIssueOptions,
  IssueData,
  IssueListOptions,
  IssueCommentData,
  PaginatedResult,
  PaginationOptions,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'

const LINEAR_API_URL = 'https://api.linear.app/graphql'

// =============================================================================
// Linear API Response Types
// =============================================================================

/** Linear GraphQL response wrapper */
interface LinearGraphQLResponse<T> {
  data?: T
  errors?: Array<{ message: string }>
}

/** Linear project from API */
interface LinearProject {
  id: string
  key: string
  name: string
  description?: string
  lead?: { id: string }
  url: string
}

/** Linear issue state from API */
interface LinearIssueState {
  name: string
}

/** Linear label from API */
interface LinearLabel {
  name: string
}

/** Linear user reference from API */
interface LinearUserRef {
  id: string
}

/** Linear issue from API */
interface LinearIssue {
  id: string
  identifier: string
  title: string
  description?: string
  state: LinearIssueState
  priority: number
  priorityLabel: string
  labels: { nodes: LinearLabel[] }
  assignee?: LinearUserRef
  creator?: LinearUserRef
  createdAt: string
  updatedAt: string
  url: string
}

/** Linear comment from API */
interface LinearComment {
  id: string
  body: string
  user: LinearUserRef
  createdAt: string
}

/** Linear page info from API */
interface LinearPageInfo {
  hasNextPage: boolean
  endCursor: string
}

/** Linear issue filter for GraphQL */
interface LinearIssueFilter {
  project?: { id: { eq: string } }
  state?: { name: { in: string[] } }
  assignee?: { id: { eq: string } }
  labels?: { name: { in: string[] } }
  cycle?: { id: { eq: string } }
}

/** Linear issue create input */
interface LinearIssueCreateInput {
  projectId: string
  title: string
  description?: string
  type?: string
  priority?: number
  assigneeId?: string
  parentId?: string
  estimate?: number
  labelIds?: string[]
  cycleId?: string
}

/**
 * Linear provider info
 */
export const linearInfo: ProviderInfo = {
  id: 'project-management.linear',
  name: 'Linear',
  description: 'Linear issue tracking and project management',
  category: 'project-management',
  website: 'https://linear.app',
  docsUrl: 'https://developers.linear.app',
  requiredConfig: ['apiKey'],
  optionalConfig: [],
}

/**
 * GraphQL query helper
 */
async function graphqlRequest<T>(
  apiKey: string,
  query: string,
  variables?: Record<string, unknown>
): Promise<T> {
  const response = await fetch(LINEAR_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: apiKey,
    },
    body: JSON.stringify({ query, variables }),
  })

  const result = (await response.json()) as LinearGraphQLResponse<T>

  if (result.errors) {
    throw new Error(result.errors[0]?.message || 'GraphQL query failed')
  }

  return result.data as T
}

/**
 * Create Linear project management provider
 */
export function createLinearProvider(config: ProviderConfig): ProjectManagementProvider {
  let apiKey: string

  return {
    info: linearInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      apiKey = cfg.apiKey as string

      if (!apiKey) {
        throw new Error('Linear API key is required')
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        await graphqlRequest(apiKey, `query { viewer { id name } }`)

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

    async listProjects(options?: PaginationOptions): Promise<PaginatedResult<PMProjectData>> {
      refuseOptions('linear.listProjects', options, ['offset'])
      const first = options?.limit || 50
      const after = options?.cursor

      const query = `
        query($first: Int!, $after: String) {
          projects(first: $first, after: $after) {
            nodes {
              id
              key
              name
              description
              lead {
                id
              }
              url
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      `

      const data = await graphqlRequest<{
        projects: {
          nodes: LinearProject[]
          pageInfo: LinearPageInfo
        }
      }>(apiKey, query, { first, after })

      return {
        items: data.projects.nodes.map((p) => ({
          id: p.id,
          key: p.key,
          name: p.name,
          url: p.url,
          ...(p.description !== undefined && { description: p.description }),
          ...(p.lead?.id !== undefined && { lead: p.lead.id }),
        })),
        hasMore: data.projects.pageInfo.hasNextPage,
        nextCursor: data.projects.pageInfo.endCursor,
      }
    },

    async getProject(projectId: string): Promise<PMProjectData | null> {
      const query = `
        query($id: String!) {
          project(id: $id) {
            id
            key
            name
            description
            lead {
              id
            }
            url
          }
        }
      `

      try {
        const data = await graphqlRequest<{ project: LinearProject | null }>(apiKey, query, {
          id: projectId,
        })

        if (!data.project) {
          return null
        }

        return {
          id: data.project.id,
          key: data.project.key,
          name: data.project.name,
          url: data.project.url,
          ...(data.project.description !== undefined && { description: data.project.description }),
          ...(data.project.lead?.id !== undefined && { lead: data.project.lead.id }),
        }
      } catch {
        return null
      }
    },

    async createIssue(projectId: string, issue: CreateIssueOptions): Promise<IssueData> {
      const query = `
        mutation($input: IssueCreateInput!) {
          issueCreate(input: $input) {
            success
            issue {
              id
              identifier
              title
              description
              state {
                name
              }
              priority
              priorityLabel
              labels {
                nodes {
                  name
                }
              }
              assignee {
                id
              }
              creator {
                id
              }
              createdAt
              updatedAt
              url
            }
          }
        }
      `

      const input: LinearIssueCreateInput = {
        projectId,
        title: issue.title,
        ...(issue.description !== undefined && { description: issue.description }),
        ...(issue.type !== undefined && { type: issue.type }),
        ...(issue.priority !== undefined && { priority: parsePriority(issue.priority) }),
        ...(issue.assigneeId !== undefined && { assigneeId: issue.assigneeId }),
        ...(issue.parentId !== undefined && { parentId: issue.parentId }),
        ...(issue.estimate !== undefined && { estimate: issue.estimate }),
        ...(issue.sprintId !== undefined && { cycleId: issue.sprintId }),
      }

      if (issue.labels?.length) {
        input.labelIds = issue.labels
      }

      const data = await graphqlRequest<{
        issueCreate: { success: boolean; issue: LinearIssue }
      }>(apiKey, query, { input })

      if (!data.issueCreate.success) {
        throw new Error('Failed to create issue')
      }

      const created = data.issueCreate.issue

      return {
        id: created.id,
        key: created.identifier,
        title: created.title,
        type: issue.type || 'Issue',
        status: created.state.name,
        priority: created.priorityLabel,
        labels: created.labels.nodes.map((l) => l.name),
        createdAt: new Date(created.createdAt),
        updatedAt: new Date(created.updatedAt),
        url: created.url,
        ...(created.description !== undefined && { description: created.description }),
        ...(created.assignee?.id !== undefined && { assigneeId: created.assignee.id }),
        ...(created.creator?.id !== undefined && { reporterId: created.creator.id }),
      }
    },

    async getIssue(issueId: string): Promise<IssueData | null> {
      const query = `
        query($id: String!) {
          issue(id: $id) {
            id
            identifier
            title
            description
            state {
              name
            }
            priority
            priorityLabel
            labels {
              nodes {
                name
              }
            }
            assignee {
              id
            }
            creator {
              id
            }
            createdAt
            updatedAt
            url
          }
        }
      `

      try {
        const data = await graphqlRequest<{ issue: LinearIssue | null }>(apiKey, query, {
          id: issueId,
        })

        if (!data.issue) {
          return null
        }

        const issue = data.issue

        return {
          id: issue.id,
          key: issue.identifier,
          title: issue.title,
          type: 'Issue',
          status: issue.state.name,
          priority: issue.priorityLabel,
          labels: issue.labels.nodes.map((l) => l.name),
          createdAt: new Date(issue.createdAt),
          updatedAt: new Date(issue.updatedAt),
          url: issue.url,
          ...(issue.description !== undefined && { description: issue.description }),
          ...(issue.assignee?.id !== undefined && { assigneeId: issue.assignee.id }),
          ...(issue.creator?.id !== undefined && { reporterId: issue.creator.id }),
        }
      } catch {
        return null
      }
    },

    async updateIssue(issueId: string, updates: Partial<CreateIssueOptions>): Promise<IssueData> {
      refuseOptions('linear.updateIssue', updates, ['type'])
      const query = `
        mutation($id: String!, $input: IssueUpdateInput!) {
          issueUpdate(id: $id, input: $input) {
            success
            issue {
              id
              identifier
              title
              description
              state {
                name
              }
              priority
              priorityLabel
              labels {
                nodes {
                  name
                }
              }
              assignee {
                id
              }
              creator {
                id
              }
              createdAt
              updatedAt
              url
            }
          }
        }
      `

      const input: Partial<LinearIssueCreateInput> = {}

      if (updates.title) input.title = updates.title
      if (updates.description !== undefined) input.description = updates.description
      if (updates.priority) input.priority = parsePriority(updates.priority)
      if (updates.assigneeId) input.assigneeId = updates.assigneeId
      if (updates.estimate !== undefined) input.estimate = updates.estimate
      if (updates.labels) input.labelIds = updates.labels
      if (updates.parentId) input.parentId = updates.parentId
      if (updates.sprintId) input.cycleId = updates.sprintId

      const data = await graphqlRequest<{
        issueUpdate: { success: boolean; issue: LinearIssue }
      }>(apiKey, query, { id: issueId, input })

      if (!data.issueUpdate.success) {
        throw new Error('Failed to update issue')
      }

      const updated = data.issueUpdate.issue

      return {
        id: updated.id,
        key: updated.identifier,
        title: updated.title,
        type: 'Issue',
        status: updated.state.name,
        priority: updated.priorityLabel,
        labels: updated.labels.nodes.map((l) => l.name),
        createdAt: new Date(updated.createdAt),
        updatedAt: new Date(updated.updatedAt),
        url: updated.url,
        ...(updated.description !== undefined && { description: updated.description }),
        ...(updated.assignee?.id !== undefined && { assigneeId: updated.assignee.id }),
        ...(updated.creator?.id !== undefined && { reporterId: updated.creator.id }),
      }
    },

    async deleteIssue(issueId: string): Promise<boolean> {
      const query = `
        mutation($id: String!) {
          issueDelete(id: $id) {
            success
          }
        }
      `

      try {
        const data = await graphqlRequest<{
          issueDelete: { success: boolean }
        }>(apiKey, query, { id: issueId })

        return data.issueDelete.success
      } catch {
        return false
      }
    },

    async listIssues(
      projectId: string,
      options?: IssueListOptions
    ): Promise<PaginatedResult<IssueData>> {
      refuseOptions('linear.listIssues', options, ['type', 'offset'])
      const first = options?.limit || 50
      const after = options?.cursor

      // Build filter
      const filter: LinearIssueFilter = { project: { id: { eq: projectId } } }

      if (options?.status?.length) {
        filter.state = { name: { in: options.status } }
      }

      if (options?.assignee) {
        filter.assignee = { id: { eq: options.assignee } }
      }

      if (options?.sprintId) {
        filter.cycle = { id: { eq: options.sprintId } }
      }

      if (options?.labels?.length) {
        filter.labels = { name: { in: options.labels } }
      }

      const query = `
        query($first: Int!, $after: String, $filter: IssueFilter) {
          issues(first: $first, after: $after, filter: $filter) {
            nodes {
              id
              identifier
              title
              description
              state {
                name
              }
              priority
              priorityLabel
              labels {
                nodes {
                  name
                }
              }
              assignee {
                id
              }
              creator {
                id
              }
              createdAt
              updatedAt
              url
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      `

      const data = await graphqlRequest<{
        issues: {
          nodes: LinearIssue[]
          pageInfo: LinearPageInfo
        }
      }>(apiKey, query, { first, after, filter })

      return {
        items: data.issues.nodes.map((issue) => ({
          id: issue.id,
          key: issue.identifier,
          title: issue.title,
          type: 'Issue',
          status: issue.state.name,
          priority: issue.priorityLabel,
          labels: issue.labels.nodes.map((l) => l.name),
          createdAt: new Date(issue.createdAt),
          updatedAt: new Date(issue.updatedAt),
          url: issue.url,
          ...(issue.description !== undefined && { description: issue.description }),
          ...(issue.assignee?.id !== undefined && { assigneeId: issue.assignee.id }),
          ...(issue.creator?.id !== undefined && { reporterId: issue.creator.id }),
        })),
        hasMore: data.issues.pageInfo.hasNextPage,
        nextCursor: data.issues.pageInfo.endCursor,
      }
    },

    async searchIssues(
      query: string,
      options?: IssueListOptions
    ): Promise<PaginatedResult<IssueData>> {
      refuseOptions('linear.searchIssues', options, ['type', 'sprintId', 'offset'])
      const first = options?.limit || 50
      const after = options?.cursor

      const graphqlQuery = `
        query($first: Int!, $after: String, $filter: IssueFilter) {
          issueSearch(first: $first, after: $after, query: $query, filter: $filter) {
            nodes {
              id
              identifier
              title
              description
              state {
                name
              }
              priority
              priorityLabel
              labels {
                nodes {
                  name
                }
              }
              assignee {
                id
              }
              creator {
                id
              }
              createdAt
              updatedAt
              url
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      `

      // Build filter
      const filter: LinearIssueFilter = {}

      if (options?.status?.length) {
        filter.state = { name: { in: options.status } }
      }

      if (options?.assignee) {
        filter.assignee = { id: { eq: options.assignee } }
      }

      if (options?.labels?.length) {
        filter.labels = { name: { in: options.labels } }
      }

      const data = await graphqlRequest<{
        issueSearch: {
          nodes: LinearIssue[]
          pageInfo: LinearPageInfo
        }
      }>(apiKey, graphqlQuery, { first, after, query, filter })

      return {
        items: data.issueSearch.nodes.map((issue) => ({
          id: issue.id,
          key: issue.identifier,
          title: issue.title,
          type: 'Issue',
          status: issue.state.name,
          priority: issue.priorityLabel,
          labels: issue.labels.nodes.map((l) => l.name),
          createdAt: new Date(issue.createdAt),
          updatedAt: new Date(issue.updatedAt),
          url: issue.url,
          ...(issue.description !== undefined && { description: issue.description }),
          ...(issue.assignee?.id !== undefined && { assigneeId: issue.assignee.id }),
          ...(issue.creator?.id !== undefined && { reporterId: issue.creator.id }),
        })),
        hasMore: data.issueSearch.pageInfo.hasNextPage,
        nextCursor: data.issueSearch.pageInfo.endCursor,
      }
    },

    async addComment(issueId: string, body: string): Promise<IssueCommentData> {
      const query = `
        mutation($input: CommentCreateInput!) {
          commentCreate(input: $input) {
            success
            comment {
              id
              body
              user {
                id
              }
              createdAt
            }
          }
        }
      `

      const data = await graphqlRequest<{
        commentCreate: { success: boolean; comment: LinearComment }
      }>(apiKey, query, {
        input: {
          issueId,
          body,
        },
      })

      if (!data.commentCreate.success) {
        throw new Error('Failed to create comment')
      }

      const comment = data.commentCreate.comment

      return {
        id: comment.id,
        issueId,
        body: comment.body,
        authorId: comment.user.id,
        createdAt: new Date(comment.createdAt),
      }
    },

    async transition(issueId: string, statusId: string): Promise<boolean> {
      const query = `
        mutation($id: String!, $stateId: String!) {
          issueUpdate(id: $id, input: { stateId: $stateId }) {
            success
          }
        }
      `

      try {
        const data = await graphqlRequest<{
          issueUpdate: { success: boolean }
        }>(apiKey, query, { id: issueId, stateId: statusId })

        return data.issueUpdate.success
      } catch {
        return false
      }
    },

    async assign(issueId: string, userId: string): Promise<boolean> {
      const query = `
        mutation($id: String!, $assigneeId: String!) {
          issueUpdate(id: $id, input: { assigneeId: $assigneeId }) {
            success
          }
        }
      `

      try {
        const data = await graphqlRequest<{
          issueUpdate: { success: boolean }
        }>(apiKey, query, { id: issueId, assigneeId: userId })

        return data.issueUpdate.success
      } catch {
        return false
      }
    },
  }
}

/**
 * Parse priority string to Linear priority number
 */
function parsePriority(priority: string): number {
  const map: Record<string, number> = {
    urgent: 1,
    high: 2,
    medium: 3,
    low: 4,
    none: 0,
  }

  return map[priority.toLowerCase()] ?? 0
}

/**
 * Linear provider definition
 */
export const linearProvider = defineProvider(linearInfo, async (config) =>
  createLinearProvider(config)
)
