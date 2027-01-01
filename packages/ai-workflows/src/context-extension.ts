import { createContext, extendContext, type ContextHandle } from 'digital-objects/context'
import { withDelivery } from './event-dispatch.js'
import { createTypedOnProxy, type RegistrationProxy } from './on.js'
import type { WorkflowRuntime } from './runtime.js'
import type { DependencyConfig, WorkflowContext } from './types.js'

/** Trigger metadata is separate from the application payload. */
export interface WorkflowEvent {
  readonly $id: string
  readonly name: string
  readonly noun: string
  readonly event: string
}

type Handler<Base, Thing = unknown> = (
  thing: Thing,
  $: Base & { readonly event: WorkflowEvent }
) => unknown

type Registration<Base> = <Thing = unknown>(
  handler: Handler<Base, Thing>,
  dependencies?: DependencyConfig
) => void

type WorkflowsExtension<Base> = {
  readonly id: 'ai-workflows'
  readonly members: Readonly<Pick<WorkflowContext, 'every' | 'track' | 'send' | 'do' | 'try'>> & {
    readonly on: RegistrationProxy<Registration<Base>>
  }
}

/**
 * Register on the selected runtime. For each invocation select a context made
 * by createContext, then extend it with just that trigger. No runtime state or
 * persistence credentials are copied. Schedules keep their existing contract.
 *
 * @example
 * ```ts
 * const $ = createContext(workflowsContext(runtime, event =>
 *   createContext(agentContext('Alex', selectTag(event)))
 * ))
 * $.on.Order.shipped<{ customer: string }>((order, $) =>
 *   $.agent`Notify ${order.customer} about ${$.event}`
 * )
 * ```
 */
export function workflowsContext(runtime: WorkflowRuntime): WorkflowsExtension<ContextHandle>
export function workflowsContext<Base extends ContextHandle>(
  runtime: WorkflowRuntime,
  forEvent: (event: WorkflowEvent) => Base
): WorkflowsExtension<Base>
export function workflowsContext(
  runtime: WorkflowRuntime,
  forEvent?: (event: WorkflowEvent) => ContextHandle
) {
  const on = createTypedOnProxy<Handler<ContextHandle>>((noun, verb, handler, dependencies) => {
    const receive = withDelivery((thing, $id) => {
      const event = Object.freeze({ $id, name: `${noun}.${verb}`, noun, event: verb })
      const trigger = { id: 'ai-workflows/event', members: { event } } as const
      const $ = forEvent ? extendContext(forEvent(event), trigger) : createContext(trigger)
      return handler(thing, $)
    })
    runtime.register(noun, verb, receive, dependencies)
  })
  const { every, track, send, do: perform, try: attempt } = runtime.$
  return {
    id: 'ai-workflows',
    members: { on, every, track, send, do: perform, try: attempt },
  } as const
}
