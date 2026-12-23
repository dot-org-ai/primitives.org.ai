/**
 * The workflows of one scope, and the connection through which clients reach them.
 *
 * WorkflowStateDO stores its workflows, so they outlive its memory. Listeners are not
 * stored. They last as long as the connection of their client and the memory of the object.
 */

import { DurableObject, RpcTarget } from 'cloudflare:workers'
import {
  accepted,
  bindOwner,
  type Answer,
  type ScopeGrant,
  type ScopeOwners,
} from 'digital-objects/scope'
import { WorkflowServiceCore } from '../worker.js'
import { HostedWorkflow, WorkflowStore } from './hosted-workflow.js'
import { retain, type WorkflowErrorListener, type WorkflowEventListener } from './workflow-entry.js'

/**
 * What a client can call. Left out are the methods that take or return handler functions,
 * which cannot run in another Worker, and those that need a database.
 */
const METHODS = [
  'hasStatePersistence',
  // Creation
  'create',
  'createFromDefinition',
  'clone',
  'export',
  'import',
  // Lifecycle
  'start',
  'stop',
  'pause',
  'resume',
  'restart',
  'getStatus',
  'destroy',
  // Events
  'emit',
  'emitBatch',
  'emitWithDelay',
  'cancelScheduledEvent',
  'getPendingEvents',
  'subscribeToEvents',
  'getEventHistory',
  'emitToAll',
  // State
  'getState',
  'setState',
  'getValue',
  'getStateSnapshot',
  'mergeState',
  'deleteValue',
  'hasValue',
  'getValues',
  'setValues',
  // Info
  'get',
  'list',
  'has',
  'listByName',
  'listByStatus',
  'count',
  'getAll',
  'find',
  // Batches
  'startBatch',
  'stopBatch',
  'destroyBatch',
  // Introspection
  'getDefinition',
  'getRegisteredEvents',
  'getRegisteredSchedules',
  'canHandle',
  // Errors
  'getErrors',
  'clearErrors',
  'retry',
  'setErrorHandler',
  // Metrics
  'getMetrics',
  'getAggregateMetrics',
  'resetMetrics',
  // Utilities
  'parseEvent',
  'toCron',
  'intervalToMs',
  'formatInterval',
  'toJSON',
  'describe',
  'clear',
] as const satisfies readonly (keyof WorkflowServiceCore)[]

type Method = (typeof METHODS)[number]

/** Methods after which there is nothing to store */
const READS: ReadonlySet<Method> = new Set<Method>([
  'hasStatePersistence',
  'export',
  'getStatus',
  'getPendingEvents',
  'subscribeToEvents',
  'getEventHistory',
  'getState',
  'getValue',
  'getStateSnapshot',
  'hasValue',
  'getValues',
  'get',
  'list',
  'has',
  'listByName',
  'listByStatus',
  'count',
  'getAll',
  'find',
  'getDefinition',
  'getRegisteredEvents',
  'getRegisteredSchedules',
  'canHandle',
  'getErrors',
  'setErrorHandler',
  'getMetrics',
  'getAggregateMetrics',
  'parseEvent',
  'toCron',
  'intervalToMs',
  'formatInterval',
  'toJSON',
  'describe',
])

/**
 * A result with no `unknown` in it, because `Service<WorkflowService>` makes a method `never` if its
 * result has one. This takes the same values.
 */
type Sent<T> = unknown extends T
  ? // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    {} | null | undefined
  : T extends Date | RpcTarget
  ? T
  : T extends object
  ? { [Key in keyof T]: Sent<T[Key]> }
  : T

type Remote<F> = F extends (...args: infer Args) => infer Result
  ? (...args: Args) => Promise<Sent<Awaited<Result>>>
  : never

type RemoteMethods = { [Name in Method]: Remote<WorkflowServiceCore[Name]> }

/** What WorkflowServiceSession needs from its host */
export interface WorkflowStateEnv {
  WORKFLOW_STATE: ScopeOwners<WorkflowStateDO>
}

/**
 * Durable Object that hosts the workflows of one scope.
 * The host selects the instance, so nothing here accepts or reports a scope.
 */
export class WorkflowStateDO extends DurableObject {
  readonly #workflows = new WorkflowStore(this.ctx.storage)
  readonly #service = new WorkflowServiceCore(undefined, {
    workflows: this.#workflows,
    Entry: HostedWorkflow,
  })

  /** Returns errors as data, because an exception would break the caller's stub. */
  async call(name: Method, args: unknown[]): Promise<Answer<unknown>> {
    const method = this.#service[name] as (...args: unknown[]) => unknown
    const run = () => method.apply(this.#service, args)
    try {
      await this.#workflows.rearm()
      return { value: await (READS.has(name) ? run() : this.#workflows.change(run)) }
    } catch (error) {
      return { denied: error instanceof Error ? error.message : String(error) }
    }
  }

  /** Sends the delayed events and runs the schedules that are due */
  override alarm(): Promise<void> {
    return this.#workflows.runDue()
  }
}

/** Gives the methods defined in the static block below their types */
const Connection = RpcTarget as new () => RpcTarget & RemoteMethods

/**
 * A connection to the workflows of one scope, returned by `WorkflowService.open()`.
 *
 * It has the methods of WorkflowServiceCore that work over RPC. The grant fixes the scope
 * for as long as the connection lives. Access is checked before every operation, and
 * before a listener receives anything.
 */
export class WorkflowServiceSession extends Connection {
  readonly #owner: () => Promise<WorkflowStateDO>

  constructor(env: WorkflowStateEnv, grant: ScopeGrant) {
    super()
    this.#owner = bindOwner(env.WORKFLOW_STATE, grant, 'WORKFLOW_STATE to WorkflowStateDO')
  }

  static {
    const define = (name: Method, value: (...args: never[]) => Promise<unknown>) =>
      Object.defineProperty(this.prototype, name, { value, writable: true, configurable: true })

    for (const name of METHODS) {
      define(name, async function (this: WorkflowServiceSession, ...args: unknown[]) {
        return accepted(await (await this.#owner()).call(name, args))
      })
    }

    for (const name of ['subscribeToEvents', 'setErrorHandler'] as const) {
      define(
        name,
        async function (
          this: WorkflowServiceSession,
          workflowId: string,
          listener: WorkflowEventListener & WorkflowErrorListener
        ) {
          const owner = await this.#owner()
          const held = retain(listener) as (...args: unknown[]) => unknown
          const guarded = async (...args: unknown[]) => {
            await this.#owner()
            await held(...args)
          }
          return accepted(await owner.call(name, [workflowId, guarded]))
        }
      )
    }

    define('describe', async function (this: WorkflowServiceSession) {
      await this.#owner()
      const { version } = new WorkflowServiceCore().describe()
      return { version, methods: [...METHODS] }
    })
  }
}
