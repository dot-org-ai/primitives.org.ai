import { getLogger } from './logger.js'
import { thrownError } from '@org.ai/types'
import type { EventRegistration, ParsedEvent, WorkflowContext } from './types.js'

export type EventBinding = Pick<EventRegistration, 'noun' | 'event' | 'handler'>

const EMPTY_BINDINGS: readonly EventBinding[] = []

export function parseEvent(event: string): ParsedEvent | null {
  const dot = event.indexOf('.')
  if (dot <= 0 || dot === event.length - 1 || event.indexOf('.', dot + 1) !== -1) {
    return null
  }
  return { noun: event.slice(0, dot), event: event.slice(dot + 1) }
}

function isValidEventKey(event: string): boolean {
  const dot = event.indexOf('.')
  return dot > 0 && dot < event.length - 1 && event.indexOf('.', dot + 1) === -1
}

/** Broadcast to all listeners, or invoke the first one for a result. */
export function createEventDispatcher(
  registry: readonly EventBinding[],
  context: () => WorkflowContext,
  source: string,
  onFailure?: (event: string, error: unknown, retry: () => Promise<void>) => void
) {
  const byEvent = new Map<string, EventBinding[]>()
  let indexedLength = 0
  let indexedFirst: EventBinding | undefined

  function syncIndex(): void {
    const len = registry.length
    if (len === indexedLength && (len === 0 || registry[0] === indexedFirst)) {
      return
    }
    if (len < indexedLength || (indexedLength > 0 && registry[0] !== indexedFirst)) {
      byEvent.clear()
      indexedLength = 0
    }
    for (let i = indexedLength; i < len; i++) {
      const binding = registry[i]!
      const key = `${binding.noun}.${binding.event}`
      let list = byEvent.get(key)
      if (!list) {
        list = []
        byEvent.set(key, list)
      }
      list.push(binding)
    }
    indexedLength = len
    indexedFirst = registry[0]
  }

  function matching(event: string): readonly EventBinding[] | null {
    if (!isValidEventKey(event)) return null
    syncIndex()
    return byEvent.get(event) ?? EMPTY_BINDINGS
  }

  async function invokeListener(
    event: string,
    { handler }: EventBinding,
    data: unknown,
    $: WorkflowContext
  ): Promise<void> {
    try {
      await handler(data, $)
    } catch (error) {
      getLogger().error(`Error in handler for ${event}:`, thrownError(error, 'The handler'))
      onFailure?.(event, error, async () => {
        await handler(data, $)
      })
    }
  }

  async function dispatch(event: string, data: unknown): Promise<void> {
    const listeners = matching(event)
    if (!listeners) {
      getLogger().warn(`Invalid event format: ${event}. Expected Noun.event`)
      return
    }
    if (listeners.length === 0) return
    const $ = context()
    if (listeners.length === 1) {
      await invokeListener(event, listeners[0]!, data, $)
      return
    }
    await Promise.all(listeners.map((binding) => invokeListener(event, binding, data, $)))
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
