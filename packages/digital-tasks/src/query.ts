import type { TaskData } from './client-core.js'
import { priorityOrder } from './eligibility.js'
import type { AnyTask, TaskQuery } from './types.js'

type PageOptions = Pick<TaskQuery, 'sortBy' | 'sortOrder' | 'offset' | 'limit'>

function sortValue(task: AnyTask | TaskData, field: NonNullable<TaskQuery['sortBy']>) {
  switch (field) {
    case 'priority':
      return priorityOrder[task.priority]
    case 'createdAt':
      return task.createdAt.getTime()
    case 'deadline':
      return task.deadline?.getTime() ?? Infinity
    case 'status':
      return task.status
  }
}

/** Sort the filtered result array in place before selecting a page. */
export function pageTasks<T extends AnyTask | TaskData>(tasks: T[], options: PageOptions): T[] {
  const { sortBy, sortOrder } = options
  if (sortBy) {
    const direction = sortOrder === 'desc' ? -1 : 1
    tasks.sort((a, b) => {
      const left = sortValue(a, sortBy)
      const right = sortValue(b, sortBy)
      return left < right ? -direction : left > right ? direction : 0
    })
  }
  const offset = options.offset ?? 0
  const limit = options.limit ?? tasks.length
  return tasks.slice(offset, offset + limit)
}
