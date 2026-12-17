import type { DBProvider } from 'digital-objects'
import {
  createDatabaseContext,
  type DatabaseContextOptions,
  type EventSourcingContext,
} from './database-context.js'
import type { ActionData, ArtifactData, DatabaseContext } from './types.js'

type Options = Pick<DatabaseContextOptions, 'workflowId' | 'source'>

/** The subset of ai-database's provider port used by workflows. */
interface WorkflowProvider
  extends Pick<DBProvider, 'get' | 'list' | 'create' | 'update' | 'delete'> {
  emit?(event: string, data: unknown): Promise<unknown>
  on?(pattern: string, handler: (event: unknown) => void): () => void
  createAction?(options: {
    actor: string
    object: string
    action: string
    type: string
    meta?: Record<string, unknown>
  }): Promise<{ id: string }>
  updateAction?(
    id: string,
    updates: {
      status: NonNullable<ActionData['status']>
      result?: Record<string, unknown>
    }
  ): Promise<unknown>
  setArtifact?(key: string, type: string, data: Omit<ArtifactData, 'key' | 'type'>): Promise<void>
  getArtifact?(key: string, type: string): Promise<{ content: unknown } | null>
  beginTransaction?(): Promise<{ commit(): Promise<void>; rollback(): Promise<void> }>
}

/** Adapt DBProvider's (type, id, data) call order to the shared workflow storage format. */
export class DBProviderAdapter<P extends WorkflowProvider> implements DatabaseContext {
  private readonly context: EventSourcingContext

  constructor(readonly provider: P, options: Options = {}) {
    if (!provider) throw Error('DBProvider is required')
    this.context = createDatabaseContext({
      ...options,
      db: {
        create: (type, data, id) => provider.create(type, id, data),
        get: (type, id) => provider.get(type, id),
        list: (type, query) => provider.list(type, query),
        update: (type, id, data) => provider.update(type, id, data),
        delete: (type, id) => provider.delete(type, id),
      },
    })
  }

  async recordEvent(event: string, data: unknown) {
    await this.context.recordEvent(event, data ?? null)
    await this.provider.emit?.(event, data ?? null)
  }

  subscribe(pattern: string, handler: (event: unknown) => void) {
    if (!this.provider.on) throw Error('DBProvider does not support subscriptions')
    return this.provider.on(pattern, handler)
  }

  replay(handler: (event: string, data: unknown) => Promise<void>) {
    // Replay only the workflow log, not unrelated events on the provider-wide bus.
    return this.context.replay(handler)
  }

  async createAction(input: ActionData): Promise<void> {
    const { provider } = this
    if (!provider.createAction || !provider.updateAction) {
      await this.context.createAction(input)
      return
    }
    const { actor, object, action, metadata, status } = input
    const { id } = await provider.createAction({
      actor,
      object,
      action,
      type: action,
      ...(metadata && { meta: metadata }),
    })
    if (status && status !== 'pending') await provider.updateAction(id, { status })
  }

  async completeAction(id: string, result: unknown) {
    const { provider } = this
    if (!provider.createAction || !provider.updateAction)
      return this.context.completeAction(id, result)
    const data =
      result && typeof result === 'object' && !Array.isArray(result)
        ? (result as Record<string, unknown>)
        : { value: result }
    await provider.updateAction(id, { status: 'completed', result: data })
  }

  storeArtifact(artifact: ArtifactData) {
    const { provider } = this
    if (!provider.setArtifact || !provider.getArtifact) return this.context.storeArtifact(artifact)
    // DatabaseContext addresses artifacts by key alone. Keep one durable slot per key
    // even if a later build changes the source format.
    const { key, type, sourceHash, content, metadata } = artifact
    return provider.setArtifact(key, 'workflow', {
      content,
      sourceHash,
      metadata: { ...metadata, artifactType: type },
    })
  }

  async getArtifact(key: string) {
    const { provider } = this
    if (!provider.setArtifact || !provider.getArtifact) return this.context.getArtifact(key)
    return (await provider.getArtifact(key, 'workflow'))?.content ?? null
  }

  async beginTransaction() {
    if (!this.provider.beginTransaction) throw Error('DBProvider does not support transactions')
    return this.provider.beginTransaction()
  }
}

export function createDBProviderAdapter<P extends WorkflowProvider>(
  provider: P,
  options?: Options
) {
  return new DBProviderAdapter(provider, options)
}
