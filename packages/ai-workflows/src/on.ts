/**
 * Event handler registration using on.Noun.event syntax
 *
 * Usage:
 *   on.Customer.created(customer => { ... })
 *   on.Order.completed(order => { ... })
 *   on.Payment.failed(payment => { ... })
 *
 * With dependencies:
 *   on.Step2.complete(handler, { dependsOn: 'Step1.complete' })
 *   on.Step3.complete(handler, { dependsOn: ['Step1.complete', 'Step2.complete'] })
 */

import type { EventHandler, EventRegistration, DependencyConfig, OnProxy } from './types.js'

/**
 * Registry of event handlers
 */
const eventRegistry: EventRegistration[] = []

/**
 * Get all registered event handlers
 */
export function getEventHandlers(): EventRegistration[] {
  return [...eventRegistry]
}

/**
 * Clear all registered event handlers
 */
export function clearEventHandlers(): void {
  eventRegistry.length = 0
}

/**
 * Register an event handler directly
 */
export function registerEventHandler(
  noun: string,
  event: string,
  handler: EventHandler,
  dependencies?: DependencyConfig
): void {
  eventRegistry.push({
    noun,
    event,
    handler,
    source: Function.prototype.toString.call(handler),
    ...(dependencies !== undefined && { dependencies }),
  })
}

/**
 * Remove a previously-registered event handler from the global registry.
 *
 * This is the inverse of {@link registerEventHandler}: it removes a single
 * handler by identity, leaving every other registration intact. It exists so
 * subscriptions can be torn down individually — `clearEventHandlers()` is a
 * global reset and removes everyone's handlers, which is too blunt for callers
 * (such as the state-machine event bridge) that must unsubscribe just their
 * own listeners on dispose without leaking and without disturbing the rest of
 * the bus.
 *
 * Matches on `noun`, `event`, and handler reference identity. Returns `true`
 * if a registration was removed, `false` if no matching one was found.
 * Idempotent — removing an already-removed handler is a no-op.
 */
export function removeEventHandler(noun: string, event: string, handler: EventHandler): boolean {
  const index = eventRegistry.findIndex(
    (registration) =>
      registration.noun === noun && registration.event === event && registration.handler === handler
  )
  if (index === -1) return false
  eventRegistry.splice(index, 1)
  return true
}

/**
 * Handler registration callback type
 * Used by createTypedOnProxy to customize handler registration
 */
export type OnProxyRegistrationCallback<Handler = EventHandler> = (
  noun: string,
  event: string,
  handler: Handler,
  dependencies?: DependencyConfig
) => void

type Register<Handler> = (handler: Handler, dependencies?: DependencyConfig) => void

// Include common verbs for completion alongside dynamic event names.
type CommonVerb = 'created' | 'updated' | 'deleted' | 'completed' | 'failed' | 'shipped'

export type RegistrationProxy<Registration> = {
  [Noun in keyof OnProxy]: Record<CommonVerb, Registration> & Record<string, Registration>
}

/**
 * Create a typed OnProxy with proper TypeScript generics
 *
 * This factory function creates a two-level proxy that allows:
 *   proxy.Customer.created(handler)
 *   proxy.Order.shipped(handler)
 *
 * The first property access captures the noun (Customer, Order)
 * The second property access captures the event (created, shipped)
 * The function call invokes the registration callback
 *
 * @param registerCallback - Function called when a handler is registered
 * @returns A properly typed OnProxy
 *
 * @example
 * ```ts
 * // Create proxy with custom registration
 * const myOn = createTypedOnProxy((noun, event, handler, deps) => {
 *   myRegistry.push({ noun, event, handler, deps })
 * })
 *
 * myOn.Customer.created(handler) // Properly typed!
 * ```
 */
export function createTypedOnProxy<Handler = EventHandler>(
  registerCallback: OnProxyRegistrationCallback<Handler>
): RegistrationProxy<Register<Handler>> {
  return new Proxy({} as RegistrationProxy<Register<Handler>>, {
    get(_target, noun: string) {
      return new Proxy(
        {},
        {
          get(_events, event: string) {
            return (handler: Handler, dependencies?: DependencyConfig) => {
              registerCallback(noun, event, handler, dependencies)
            }
          },
        }
      )
    },
  })
}

/**
 * Create the `on` proxy using the global event registry
 *
 * This is the default implementation that uses registerEventHandler
 * for backward compatibility with the standalone `on` export.
 */
function createOnProxy(): OnProxy {
  return createTypedOnProxy(registerEventHandler)
}

/**
 * The `on` object for registering event handlers
 *
 * @example
 * ```ts
 * import { on } from 'ai-workflows'
 *
 * on.Customer.created(async (customer, $) => {
 *   $.log('Customer created:', customer.name)
 *   await $.send('Email.welcome', { to: customer.email })
 * })
 *
 * on.Order.completed(async (order, $) => {
 *   $.log('Order completed:', order.id)
 * })
 * ```
 */
export const on = createOnProxy()
