/**
 * Todoist Task Provider
 *
 * Concrete implementation of TaskProvider using Todoist API v1. It replaced the REST API v2, which
 * answers with 410 Gone.
 *
 * @packageDocumentation
 */

import type {
  TaskProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  ProjectData,
  CreateTaskOptions,
  TaskData,
  TaskListOptions,
  PaginatedResult,
  CommentData,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'
import { ifFound, NotFoundError, orNull } from '../not-found.js'

const TODOIST_API_URL = 'https://api.todoist.com/api/v1'

/**
 * Todoist provider info
 */
export const todoistInfo: ProviderInfo = {
  id: 'tasks.todoist',
  name: 'Todoist',
  description: 'Todoist task management service',
  category: 'tasks',
  website: 'https://todoist.com',
  docsUrl: 'https://developer.todoist.com/api/v1/',
  requiredConfig: ['apiKey'],
  optionalConfig: [],
}

/**
 * Todoist API response types
 */
interface TodoistProject {
  id: string
  name: string
  color: string
  parent_id: string | null
}

interface TodoistTask {
  id: string
  project_id: string
  content: string
  description: string
  checked: boolean
  labels: string[]
  parent_id: string | null
  priority: number
  /** The date can have a time */
  due: { date: string } | null
  added_at: string | null
  completed_at: string | null
}

interface TodoistComment {
  id: string
  content: string
  posted_uid: string | null
  posted_at: string | null
}

interface TodoistPage<T> {
  results: T[]
  next_cursor: string | null
}

/** The most that Todoist gives at once */
const MAX_PAGE = 200

/**
 * Create Todoist task provider
 */
export function createTodoistProvider(config: ProviderConfig): TaskProvider {
  let apiKey: string

  /**
   * Make authenticated request to Todoist API
   */
  async function todoistRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(`${TODOIST_API_URL}${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...options.headers,
      },
    })

    if (!response.ok) {
      const errorText = await response.text()
      const message = `Todoist API error (${response.status}): ${errorText}`
      throw response.status === 404 ? new NotFoundError(message) : new Error(message)
    }

    // Some answers have no content
    const text = await response.text()
    return (text ? JSON.parse(text) : undefined) as T
  }

  /**
   * Convert Todoist project to ProjectData
   */
  function toProjectData(project: TodoistProject): ProjectData {
    return {
      id: project.id,
      name: project.name,
      color: project.color,
      ...(project.parent_id && { parentId: project.parent_id }),
    }
  }

  /** Todoist takes the ID of an assignee as a number, although it gives the same ID as text */
  function userNumber(id: string): number {
    const number = Number(id)
    if (/^[1-9]\d*$/.test(id)) {
      if (Number.isSafeInteger(number)) return number
      throw new Error(
        `The assigneeId "${id}" is too large to send as a number, as Todoist asks for, so nothing was sent.`
      )
    }
    throw new Error(`The assigneeId "${id}" is not the ID of a Todoist user, such as "1234567".`)
  }

  /**
   * Convert Todoist task to TaskData
   */
  function toTaskData(task: TodoistTask): TaskData {
    return {
      id: task.id,
      content: task.content,
      description: task.description,
      projectId: task.project_id,
      ...(task.parent_id && { parentId: task.parent_id }),
      priority: task.priority,
      ...(task.due && { dueDate: new Date(task.due.date) }),
      completed: task.checked,
      labels: task.labels,
      ...(task.added_at && { createdAt: new Date(task.added_at) }),
      ...(task.completed_at && { completedAt: new Date(task.completed_at) }),
    }
  }

  /**
   * Convert Todoist comment to CommentData
   */
  function toCommentData(taskId: string, comment: TodoistComment): CommentData {
    return {
      id: comment.id,
      taskId,
      content: comment.content,
      ...(comment.posted_uid && { authorId: comment.posted_uid }),
      ...(comment.posted_at && { createdAt: new Date(comment.posted_at) }),
    }
  }

  return {
    info: todoistInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      apiKey = cfg.apiKey as string

      if (!apiKey) {
        throw new Error('Todoist API key is required')
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        // Try to fetch projects to verify connectivity
        await todoistRequest<TodoistPage<TodoistProject>>('/projects?limit=1')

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

    async listProjects(): Promise<ProjectData[]> {
      const projects: ProjectData[] = []
      let cursor: string | null = null
      do {
        const params = new URLSearchParams({ limit: String(MAX_PAGE), ...(cursor && { cursor }) })
        const page: TodoistPage<TodoistProject> = await todoistRequest(`/projects?${params}`)
        projects.push(...page.results.map(toProjectData))
        cursor = page.next_cursor
      } while (cursor)
      return projects
    },

    async createTask(task: CreateTaskOptions): Promise<TaskData> {
      const body: Record<string, unknown> = {
        content: task.content,
      }

      if (task.description) {
        body['description'] = task.description
      }

      if (task.projectId) {
        body['project_id'] = task.projectId
      }

      if (task.parentId) {
        body['parent_id'] = task.parentId
      }

      if (task.priority) {
        body['priority'] = task.priority
      }

      if (task.dueDate) {
        body['due_date'] = task.dueDate.toISOString().split('T')[0]
      } else if (task.dueString) {
        body['due_string'] = task.dueString
      }

      if (task.labels && task.labels.length > 0) {
        body['labels'] = task.labels
      }

      if (task.assigneeId) {
        body['assignee_id'] = userNumber(task.assigneeId)
      }

      const created = await todoistRequest<TodoistTask>('/tasks', {
        method: 'POST',
        body: JSON.stringify(body),
      })

      return toTaskData(created)
    },

    async getTask(taskId: string): Promise<TaskData | null> {
      return orNull(async () => toTaskData(await todoistRequest<TodoistTask>(`/tasks/${taskId}`)))
    },

    async updateTask(taskId: string, updates: Partial<CreateTaskOptions>): Promise<TaskData> {
      refuseOptions('todoist.updateTask', updates, ['projectId', 'parentId'])
      const body: Record<string, unknown> = {}

      if (updates.content !== undefined) {
        body['content'] = updates.content
      }

      if (updates.description !== undefined) {
        body['description'] = updates.description
      }

      if (updates.priority !== undefined) {
        body['priority'] = updates.priority
      }

      if (updates.dueDate) {
        body['due_date'] = updates.dueDate.toISOString().split('T')[0]
      } else if (updates.dueString) {
        body['due_string'] = updates.dueString
      }

      if (updates.labels !== undefined) {
        body['labels'] = updates.labels
      }

      if (updates.assigneeId !== undefined) {
        // Todoist takes the assignee away for null, although the type has no null
        const id = updates.assigneeId as string | null
        body['assignee_id'] = id === null ? null : userNumber(id)
      }

      await todoistRequest<void>(`/tasks/${taskId}`, {
        method: 'POST',
        body: JSON.stringify(body),
      })

      // Fetch and return the updated task
      const updated = await todoistRequest<TodoistTask>(`/tasks/${taskId}`)
      return toTaskData(updated)
    },

    async deleteTask(taskId: string): Promise<boolean> {
      return ifFound(async () => {
        await todoistRequest<void>(`/tasks/${taskId}`, {
          method: 'DELETE',
        })
      })
    },

    async completeTask(taskId: string): Promise<boolean> {
      return ifFound(async () => {
        await todoistRequest<void>(`/tasks/${taskId}/close`, {
          method: 'POST',
        })
      })
    },

    async reopenTask(taskId: string): Promise<boolean> {
      return ifFound(async () => {
        await todoistRequest<void>(`/tasks/${taskId}/reopen`, {
          method: 'POST',
        })
      })
    },

    async listTasks(options?: TaskListOptions): Promise<PaginatedResult<TaskData>> {
      refuseOptions('todoist.listTasks', options, ['offset'])
      if (options?.completed) {
        throw new Error('todoist.listTasks() gives open tasks only, so nothing was done.')
      }
      const params = new URLSearchParams()
      if (options?.projectId) params.set('project_id', options.projectId)
      if (options?.filter) params.set('query', options.filter)
      if (options?.cursor) params.set('cursor', options.cursor)
      if (options?.limit) params.set('limit', String(Math.min(options.limit, MAX_PAGE)))

      const page = await todoistRequest<TodoistPage<TodoistTask>>(
        `/tasks${options?.filter ? '/filter' : ''}?${params}`
      )

      return {
        items: page.results.map(toTaskData),
        hasMore: page.next_cursor !== null,
        ...(page.next_cursor && { nextCursor: page.next_cursor }),
      }
    },

    async addComment(taskId: string, content: string): Promise<CommentData> {
      const body = {
        task_id: taskId,
        content,
      }

      const comment = await todoistRequest<TodoistComment>('/comments', {
        method: 'POST',
        body: JSON.stringify(body),
      })

      return toCommentData(taskId, comment)
    },
  }
}

/**
 * Todoist provider definition
 */
export const todoistProvider = defineProvider(todoistInfo, async (config) =>
  createTodoistProvider(config)
)
