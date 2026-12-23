/**
 * The one extensible `$`: money members, workflow members and extensions on one object.
 */

import type { WorkflowContext } from 'ai-workflows'
import { createBusinessOperations } from './business-operations.js'
import {
  bindHandler,
  bindRegistrar,
  callRemote,
  createPath,
  isObject,
  isPathSegment,
  readRemote,
} from './dollar-proxy.js'
import type {
  Dollar,
  DollarExtension,
  DollarOptions,
  RemoteActions,
  WorkflowDollar,
} from './dollar-types.js'
import type { BusinessContext } from './types.js'

// The factory's overloads carry the precise types. Composition only needs the shape.
type AnyExtension = DollarExtension<object, never>

interface Bindings {
  readonly context: BusinessContext
  readonly workflow?: WorkflowContext | undefined
  readonly remote?: object | undefined
}

const FORWARDED = ['track', 'send', 'do', 'try', 'getState', 'set', 'get', 'log'] as const
const LIVE = ['state', 'db'] as const

// `install` registers handlers on the workflow. Extending two `$`s over the same
// workflow must not register them twice, or every event would be handled twice.
const installed = new WeakMap<object, WeakSet<object>>()

/**
 * Create a `$`.
 *
 * - No bindings: the money members and `extend`.
 * - `workflow`: adds `.do/.try/.send/.track/.on/.every` and state. Handlers receive
 *   this `$`, extensions included. Unknown paths run as actions, so
 *   `$.Order.ship(order)` is `$.do('Order.ship', order)`.
 * - `remote`: any client object, such as an `rpc.do` proxy. Unknown members come
 *   from it unchanged, so its pipelining and tagged templates keep working.
 *
 * With both, `$.do` and `$.try` use the workflow and unknown paths use the remote.
 *
 * @example
 * ```ts
 * import { Workflow } from 'ai-workflows'
 * import { createDollar } from 'business-as-code'
 * import { workers } from 'digital-workers'
 *
 * Workflow((workflow) => {
 *   const $ = createDollar({ workflow }).extend(workers)
 *
 *   $.on.Order.placed<{ total: number; cost: number }>(async (order, $) => {
 *     // `finance` is a Worker with contacts. An ID alone cannot be reached.
 *     await $.notify(finance, `Margin: ${$.margin(order.total, order.cost)}%`)
 *   })
 * })
 * ```
 */
export function createDollar(options?: DollarOptions): Dollar
export function createDollar<Paths extends object = object>(
  options: DollarOptions & { workflow: WorkflowContext; remote?: Paths }
): WorkflowDollar<Paths>
export function createDollar<Remote extends object>(
  options: DollarOptions & { remote: Remote }
): Dollar<Remote & RemoteActions>
export function createDollar(
  options: DollarOptions & { workflow?: WorkflowContext; remote?: object } = {}
): object {
  const { context = {}, workflow, remote } = options
  return compose({ context, workflow, remote }, [])
}

function compose(bindings: Bindings, extensions: readonly AnyExtension[]): object {
  const { context, workflow, remote } = bindings
  const members: object = createBusinessOperations(context)

  const $: object = new Proxy(members, {
    get(target, key, receiver) {
      if (key in target || !isPathSegment(key)) return Reflect.get(target, key, receiver)
      if (remote) return readRemote(remote, key)
      if (workflow) return createPath([key], (path, args) => runAction(workflow, path, args))
      return undefined
    },
  })

  if (workflow) {
    bindWorkflow(members, workflow, contextResolver($, bindings, extensions))
  } else if (remote) {
    const call = (name: string, data: unknown) => callRemote(remote, name, data)
    Object.assign(members, { do: call, try: call })
  }

  // Not enumerable, so spreading or listing `$` still yields only its operations.
  Object.defineProperty(members, 'extend', {
    value: (extension: AnyExtension) => {
      if (extensions.some(({ name }) => name === extension.name)) {
        throw new TypeError(`Extension already added: ${extension.name}`)
      }
      const next = compose({ ...bindings, context: { ...context } }, [...extensions, extension])
      install(extension, next, workflow)
      return next
    },
  })

  for (const extension of extensions) addMembers(members, extension, $)
  return $
}

/** Handlers get the `$` they were registered on, rebound if delivered another context. */
function contextResolver(
  $: object,
  bindings: Bindings,
  extensions: readonly AnyExtension[]
): (delivered: unknown) => object {
  const rebound = new WeakMap<object, object>()
  return (delivered) => {
    if (!isObject(delivered) || delivered === bindings.workflow) return $
    let next = rebound.get(delivered)
    if (!next) {
      next = compose({ ...bindings, workflow: delivered as WorkflowContext }, extensions)
      rebound.set(delivered, next)
    }
    return next
  }
}

function bindWorkflow(
  members: object,
  workflow: WorkflowContext,
  contextFor: (delivered: unknown) => object
): void {
  for (const key of FORWARDED) {
    if (!(key in workflow)) continue
    define(members, key, {
      value: (...args: unknown[]) =>
        Reflect.apply(workflow[key] as (...args: unknown[]) => unknown, workflow, args),
      writable: true,
    })
  }
  for (const key of LIVE) {
    if (key in workflow) define(members, key, { get: () => workflow[key] })
  }
  // Event handlers are (data, $). Schedule handlers are ($).
  for (const [key, position] of [['on', 1] as const, ['every', 0] as const]) {
    if (!(key in workflow)) continue
    const bind = (handler: (...args: unknown[]) => unknown) =>
      bindHandler(handler, position, contextFor)
    define(members, key, { value: bindRegistrar(workflow[key], bind, workflow), writable: true })
  }
}

function runAction(
  workflow: WorkflowContext,
  path: readonly string[],
  args: unknown[]
): Promise<unknown> {
  const name = path.join('.')
  if (args.length > 1) {
    return Promise.reject(new TypeError(`$.${name} takes one input, received ${args.length}`))
  }
  return workflow.do(name, args[0])
}

function install(extension: AnyExtension, $: object, workflow: WorkflowContext | undefined): void {
  if (!extension.install) return
  if (workflow) {
    const seen = installed.get(workflow) ?? new WeakSet()
    if (seen.has(extension)) return
    installed.set(workflow, seen.add(extension))
  }
  extension.install($ as never)
}

function addMembers(target: object, extension: AnyExtension, $: object): void {
  const added = extension.members($ as never)
  const prototype: unknown = isObject(added) ? Object.getPrototypeOf(added) : undefined
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`Extension ${extension.name} must return a plain object of members`)
  }
  for (const key of Object.keys(added)) {
    if (key in target || !isPathSegment(key)) {
      throw new TypeError(`Extension ${extension.name} cannot redefine $.${key}`)
    }
    // Copy the descriptor, so a getter stays lazy instead of running here.
    define(target, key, Object.getOwnPropertyDescriptor(added, key) ?? {})
  }
}

function define(target: object, key: string, descriptor: PropertyDescriptor): void {
  Object.defineProperty(target, key, { ...descriptor, enumerable: true, configurable: true })
}
