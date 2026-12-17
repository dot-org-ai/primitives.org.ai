import type { AnyTask, TaskDependency, TaskPriority } from './types.js'

export const priorityOrder: Record<TaskPriority, number> = {
  critical: 5,
  urgent: 4,
  high: 3,
  normal: 2,
  low: 1,
}

export function isBlocking(dependency: TaskDependency): boolean {
  return dependency.type === 'blocked_by' && !dependency.satisfied
}

export function isDue(task: Pick<AnyTask, 'scheduledFor'>, now: Date): boolean {
  return task.scheduledFor === undefined || task.scheduledFor <= now
}

// Both queues retain unrelated links and release a blocked task only once.
export function satisfy<D extends TaskDependency>(dependencies: D[] | undefined, id: string) {
  const matches = (d: D) => d.taskId === id && isBlocking(d)
  if (!dependencies?.some(matches)) return
  return dependencies.map((d) => (matches(d) ? { ...d, satisfied: true } : d))
}
