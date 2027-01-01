import { assignedWorker, type WorkerMethods, type WorkerOperation } from 'digital-workers/context'

/**
 * Bind a human operation or template tag and optional named functions.
 * The caller controls which person and review channel receive each request.
 */
export function humanContext<
  const Id extends string,
  Invoke extends WorkerOperation,
  Methods extends WorkerMethods = Record<never, never>
>(id: Id, invoke: Invoke, methods?: Methods) {
  const human = assignedWorker(id, invoke, methods)
  return { id: 'human-in-the-loop', members: { human } } as const
}
