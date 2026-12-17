/** Small, portable operation surface. Bind one instance per trusted scope.
 * The host authenticates the actor and resolves the scope and current grants.
 * Never derive those from the operation's input or the caller's manifest.
 */
export interface Operation {
  readonly id: string
  readonly version: string
}

export interface OperationBinding extends Operation {
  /** Bind trusted scope, credentials and input validation in this closure. */
  execute(input: unknown): Promise<unknown>
}

/**
 * The release selects a subset of the host's versioned operations. Bindings
 * may wrap a DO command, a tool, a read-only projection or an outside service.
 * Only id and version cross the discovery boundary.
 */
export function assemble(
  requested: readonly Operation[],
  available: readonly OperationBinding[],
  allows: (operation: Operation) => boolean | Promise<boolean>
) {
  const providers = new Map<string, OperationBinding>()
  for (const binding of available) {
    if (providers.has(binding.id) || typeof binding.execute !== 'function')
      throw Error('invalid_binding')
    providers.set(binding.id, binding)
  }

  const operations = new Map<string, { ref: Operation; run: OperationBinding['execute'] }>()
  for (const { id, version } of requested) {
    if (
      typeof id !== 'string' ||
      !/^[a-zA-Z][\w.-]*$/.test(id) ||
      typeof version !== 'string' ||
      !version.trim() ||
      version.trim() !== version ||
      operations.has(id)
    )
      throw Error('invalid_operation')
    const binding = providers.get(id)
    if (!binding || binding.version !== version) throw Error('unresolved_operation')
    operations.set(id, { ref: Object.freeze({ id, version }), run: binding.execute.bind(binding) })
  }

  return Object.freeze({
    async list(): Promise<Operation[]> {
      const visible = []
      for (const { ref } of operations.values()) if ((await allows(ref)) === true) visible.push(ref)
      return visible
    },
    async invoke(id: string, input: unknown): Promise<unknown> {
      const operation = operations.get(id)
      if (!operation || (await allows(operation.ref)) !== true) throw Error('operation_unavailable')
      return operation.run(input)
    },
  })
}
