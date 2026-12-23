import { getLogger } from './logger.js'
import { thrownError } from '@org.ai/types'
import type { EventRegistration, ParsedEvent, WorkflowContext } from './types.js'

export type EventBinding = Pick<EventRegistration, 'noun' | 'event' | 'handler'>

export function parseEvent(event: string): ParsedEvent | null {
  const parts = event.split('.')
  const [noun, name] = parts
  return parts.length === 2 && noun && name ? { noun, event: name } : null
}

/** Broadcast to all listeners, or invoke the first one for a result. */
export function createEventDispatcher(
  registry: readonly EventBinding[],
  context: () => WorkflowContext,
  source: string,
  onFailure?: (event: string, error: unknown, retry: () => Promise<void>) => void
) {
  function matching(event: string) {
    const parsed = parseEvent(event)
    if (!parsed) return null
    return registry.filter((h) => h.noun === parsed.noun && h.event === parsed.event)
  }

  async function dispatch(event: string, data: unknown): Promise<void> {
    const listeners = matching(event)
    if (!listeners) {
      getLogger().warn(`Invalid event format: ${event}. Expected Noun.event`)
      return
    }
    const $ = context()
    await Promise.all(
      listeners.map(async ({ handler }) => {
        try {
          await handler(data, $)
        } catch (error) {
          getLogger().error(`Error in handler for ${event}:`, thrownError(error, 'The handler'))
          onFailure?.(event, error, async () => {
            await handler(data, $)
          })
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
      if (durable)
        getLogger().error(
          `[${source}] Durable action failed for ${event}:`,
          thrownError(error, 'The handler')
        )
      throw error
    }
  }

  return { dispatch, execute }
}
