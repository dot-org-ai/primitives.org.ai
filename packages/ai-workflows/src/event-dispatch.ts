import { getLogger } from './logger.js'
import type { EventHandler, EventRegistration, ParsedEvent, WorkflowContext } from './types.js'

type Delivery = { id: string; data: unknown }
type DeliveryHandler = (data: unknown, id: string) => unknown

// RPC handlers can interpret any property read as a remote path.
const deliveries = new WeakMap<EventHandler, DeliveryHandler>()

export type EventBinding = Pick<EventRegistration, 'noun' | 'event' | 'handler'>

/**
 * Single-result calls and direct registry invocation are each one delivery.
 * Broadcasts use the alternate entry to share an ID across subscribers while
 * keeping the existing two-argument handler contract and send payload intact.
 */
export function withDelivery(handler: DeliveryHandler): EventHandler {
  const receive: EventHandler = (data) => handler(data, crypto.randomUUID())
  deliveries.set(receive, handler)
  return receive
}

export function parseEvent(event: string): ParsedEvent | null {
  const parts = event.split('.')
  const [noun, name] = parts
  return parts.length === 2 && noun && name ? { noun, event: name } : null
}

/** Broadcast to all listeners, or invoke the first one for a result. */
export function createEventDispatcher(
  registry: readonly EventBinding[],
  context: () => WorkflowContext,
  source: string
) {
  function matching(event: string) {
    const parsed = parseEvent(event)
    if (!parsed) return null
    return registry.filter((h) => h.noun === parsed.noun && h.event === parsed.event)
  }

  async function dispatch(event: string, data: unknown, original?: Delivery): Promise<void> {
    const listeners = matching(event)
    if (!listeners) {
      getLogger().warn(`Invalid event format: ${event}. Expected Noun.event`)
      return
    }
    const $ = context()
    await Promise.all(
      listeners.map(async ({ handler }) => {
        try {
          const deliver = deliveries.get(handler)
          if (deliver) {
            original ??= { id: crypto.randomUUID(), data }
            await deliver(original.data, original.id)
          } else {
            await handler(data, $)
          }
        } catch (error) {
          getLogger().error(`Error in handler for ${event}:`, error)
        }
      })
    )
  }

  async function execute<TResult = unknown>(
    event: string,
    data: unknown,
    durable: boolean
  ): Promise<TResult> {
    const listeners = matching(event)
    if (!listeners) throw new Error(`Invalid event format: ${event}. Expected Noun.event`)
    const handler = listeners[0]?.handler
    if (!handler) throw new Error(`No handler registered for ${event}`)

    const $ = context()
    const db = durable ? $.db : undefined
    const id =
      db &&
      (await db.createAction({
        actor: 'workflow',
        object: event,
        action: 'execute',
        metadata: { data },
      }))
    try {
      const result = await handler(data, $)
      if (db && typeof id === 'string') await db.completeAction(id, result)
      return result as TResult
    } catch (error) {
      if (durable) getLogger().error(`[${source}] Durable action failed for ${event}:`, error)
      throw error
    }
  }

  return { dispatch, execute }
}
