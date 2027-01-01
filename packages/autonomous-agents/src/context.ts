import { assignedWorker, type WorkerMethods, type WorkerOperation } from 'digital-workers/context'

/**
 * Bind an agent operation or template tag and optional named functions.
 * The caller supplies the assignment and controls the operation's authority.
 */
export function agentContext<
  const Id extends string,
  Invoke extends WorkerOperation,
  Methods extends WorkerMethods = Record<never, never>
>(id: Id, invoke: Invoke, methods?: Methods) {
  const agent = assignedWorker(id, invoke, methods)
  return { id: 'autonomous-agents', members: { agent } } as const
}
