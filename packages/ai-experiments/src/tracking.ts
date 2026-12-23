/**
 * Event tracking for experiments
 */

import { errorText } from './error-text.js'
import type { TrackingEvent, TrackingBackend, TrackingOptions } from './types.js'
import type * as fsModule from 'fs'

/**
 * Default tracking configuration
 */
let trackingConfig: Required<TrackingOptions> = {
  backend: createConsoleBackend(),
  enabled: true,
  metadata: {},
}

/**
 * Configure tracking
 *
 * @example
 * ```ts
 * import { configureTracking } from 'ai-experiments'
 *
 * // Use console backend (default)
 * configureTracking({
 *   enabled: true,
 *   metadata: { projectId: 'my-project' },
 * })
 *
 * // Use custom backend
 * configureTracking({
 *   backend: {
 *     track: async (event) => {
 *       await fetch('/api/analytics', {
 *         method: 'POST',
 *         body: JSON.stringify(event),
 *       })
 *     },
 *   },
 * })
 *
 * // Disable tracking
 * configureTracking({ enabled: false })
 * ```
 */
export function configureTracking(options: TrackingOptions): void {
  trackingConfig = {
    backend: options.backend ?? trackingConfig.backend,
    enabled: options.enabled ?? trackingConfig.enabled,
    metadata: options.metadata ?? trackingConfig.metadata,
  }
}

/**
 * Track an event
 *
 * @example
 * ```ts
 * import { track } from 'ai-experiments'
 *
 * track({
 *   type: 'experiment.start',
 *   timestamp: new Date(),
 *   data: {
 *     experimentId: 'my-experiment',
 *     variantCount: 3,
 *   },
 * })
 * ```
 */
export function track(event: TrackingEvent): void {
  if (!trackingConfig.enabled) {
    return
  }

  // Merge global metadata
  const enrichedEvent: TrackingEvent = {
    ...event,
    data: {
      ...event.data,
      ...trackingConfig.metadata,
    },
  }

  // Track via backend (handle both sync and async)
  const result = trackingConfig.backend.track(enrichedEvent)
  if (result instanceof Promise) {
    // Don't await - fire and forget
    result.catch((error) => {
      console.error(`Error tracking event: ${errorText(error)}`)
    })
  }
}

/**
 * Flush pending events
 *
 * Call this before the process exits to ensure all events are sent.
 *
 * @example
 * ```ts
 * import { flush } from 'ai-experiments'
 *
 * process.on('SIGINT', async () => {
 *   await flush()
 *   process.exit(0)
 * })
 * ```
 */
export async function flush(): Promise<void> {
  if (trackingConfig.backend.flush) {
    await trackingConfig.backend.flush()
  }
}

/**
 * Create a console-based tracking backend
 *
 * Logs events to console.log in a human-readable format.
 */
export function createConsoleBackend(options?: {
  /** Whether to include full event data (default: false) */
  verbose?: boolean
}): TrackingBackend {
  const { verbose = false } = options ?? {}

  return {
    track: (event: TrackingEvent) => {
      const timestamp = event.timestamp.toISOString()

      if (verbose) {
        console.log(`[${timestamp}] ${event.type}`, event.data)
      } else {
        // Condensed format
        const key = extractKey(event)
        console.log(`[${timestamp}] ${event.type} ${key}`)
      }
    },
  }
}

/**
 * Create an in-memory tracking backend that stores events
 *
 * Useful for testing or collecting events for batch processing.
 *
 * @example
 * ```ts
 * import { createMemoryBackend } from 'ai-experiments'
 *
 * const backend = createMemoryBackend()
 * configureTracking({ backend })
 *
 * // Run experiments...
 *
 * // Get all events
 * const events = backend.getEvents()
 * console.log(`Tracked ${events.length} events`)
 *
 * // Clear events
 * backend.clear()
 * ```
 */
export function createMemoryBackend(): TrackingBackend & {
  getEvents: () => TrackingEvent[]
  clear: () => void
} {
  const events: TrackingEvent[] = []

  return {
    track: (event: TrackingEvent) => {
      events.push(event)
    },
    getEvents: () => [...events],
    clear: () => {
      events.length = 0
    },
  }
}

/**
 * Create a batching tracking backend
 *
 * Batches events and sends them in groups to reduce network overhead.
 *
 * @example
 * ```ts
 * import { createBatchBackend } from 'ai-experiments'
 *
 * const backend = createBatchBackend({
 *   batchSize: 10,
 *   flushInterval: 5000, // 5 seconds
 *   send: async (events) => {
 *     await fetch('/api/analytics/batch', {
 *       method: 'POST',
 *       body: JSON.stringify({ events }),
 *     })
 *   },
 * })
 *
 * configureTracking({ backend })
 * ```
 *
 * If `send` rejects, the events wait and are sent again with a later event, after a wait that grows from
 * a second to a minute. With a `flushInterval`, they do not need a later event. `flush()` sends them at
 * once, and waits for the requests that are under way. It does not reject if one fails.
 */
export function createBatchBackend(options: {
  /** Maximum batch size before auto-flush */
  batchSize: number
  /** Interval in ms to auto-flush (default: no auto-flush) */
  flushInterval?: number
  /**
   * How many events can wait while sending fails (default: 10,000, and at least `batchSize`). With
   * more, the oldest ones are dropped. `Infinity` keeps all.
   */
  maxBacklog?: number
  /**
   * Function to send batched events. Give it a time limit of its own, such as
   * `fetch(url, { signal: AbortSignal.timeout(10_000) })`, because `flush()` waits for it.
   */
  send: (events: TrackingEvent[]) => Promise<void>
}): TrackingBackend {
  const { batchSize, flushInterval, maxBacklog = 10_000, send } = options
  const requestSize = batchSize >= 1 ? batchSize : 1
  const limit = Math.max(requestSize, maxBacklog)
  /** The oldest first, each with its place in the order of all events */
  let backlog: Array<{ place: number; event: TrackingEvent }> = []
  let nextPlace = 0
  let flushTimer: NodeJS.Timeout | null = null
  /** How often sending failed in a row, and when to try again without a call of `flush()` */
  let failures = 0
  let retryAt = 0
  let hasWarned = false

  const dropOldest = () => {
    if (backlog.length <= limit) return
    backlog.splice(0, backlog.length - limit)
    if (hasWarned) return
    hasWarned = true
    console.warn(`More than ${limit} tracking events wait to be sent: the oldest are dropped`)
  }

  /** The next try is after 1 second, 2, 4 and so on, up to a minute */
  const wait = () => {
    retryAt = Date.now() + Math.min(1_000 * 2 ** (failures - 1), 60_000)
  }

  /** Sends what waits now, in requests of at most `batchSize`, until one fails. False if one did. */
  const sendAll = async (): Promise<boolean> => {
    const failuresBefore = failures
    let left = backlog.length
    while (left > 0 && backlog.length > 0) {
      // No other event starts a second try meanwhile
      if (failures > 0) wait()
      const request = backlog.splice(0, requestSize)
      left -= request.length
      try {
        await send(request.map(({ event }) => event))
      } catch (error) {
        // Requests that ran at the same time count as one failure
        failures = Math.max(failures, failuresBefore + 1)
        wait()
        // Sorted, because requests that ran at the same time can fail in any order
        backlog = [...request, ...backlog].sort((a, b) => a.place - b.place)
        dropOldest()
        console.error(`Error sending batch: ${errorText(error)}`)
        // No later event may come
        if (!flushTimer) scheduleFlush(false)
        return false
      }
      hasWarned = false
    }
    failures = 0
    return true
  }

  const underWay = new Set<Promise<boolean>>()
  const flush = async (): Promise<boolean> => {
    const sending = sendAll()
    underWay.add(sending)
    try {
      return await sending
    } finally {
      underWay.delete(sending)
    }
  }

  /** Nobody waits for this one, and a rejection would end the process */
  const flushInBackground = () => {
    flush().catch((error) => console.error(`Error sending batch: ${errorText(error)}`))
  }

  const isWaiting = () => failures > 0 && Date.now() < retryAt

  /** @param keepsAlive - Whether a Node.js process waits for the timer before it exits */
  const scheduleFlush = (keepsAlive = true) => {
    if (flushTimer) {
      clearTimeout(flushTimer)
    }
    if (flushInterval) {
      const delay = isWaiting() ? Math.max(flushInterval, retryAt - Date.now()) : flushInterval
      flushTimer = setTimeout(() => {
        flushTimer = null
        flushInBackground()
      }, delay)
      // In a Worker, a timer is a number
      if (!keepsAlive) flushTimer.unref?.()
    }
  }

  return {
    track: (event: TrackingEvent) => {
      backlog.push({ place: nextPlace++, event })
      dropOldest()

      // Auto-flush if batch is full
      if (backlog.length >= batchSize && !isWaiting()) {
        flushInBackground()
      } else {
        scheduleFlush()
      }
    },
    flush: async () => {
      if (flushTimer) {
        clearTimeout(flushTimer)
        flushTimer = null
      }
      const others = [...underWay]
      const [isSent] = await Promise.all([flush(), Promise.allSettled(others)])
      // The events of another request that failed meanwhile wait again
      if (isSent && backlog.length > 0) await flush()
    },
  }
}

/**
 * Create a file-based tracking backend
 *
 * Writes events to a file (JSONL format).
 *
 * @example
 * ```ts
 * import { createFileBackend } from 'ai-experiments'
 *
 * const backend = createFileBackend({
 *   path: './experiments.jsonl',
 * })
 *
 * configureTracking({ backend })
 * ```
 */
export function createFileBackend(options: {
  /** Path to the file */
  path: string
}): TrackingBackend {
  // Note: This requires Node.js fs module
  // Import dynamically to avoid breaking in non-Node environments
  let fs: typeof fsModule | null = null
  let writeStream: ReturnType<typeof fsModule.createWriteStream> | null = null

  const ensureStream = async () => {
    if (!writeStream) {
      try {
        fs = await import('fs')
        writeStream = fs.createWriteStream(options.path, { flags: 'a' })
      } catch (error) {
        console.error(`Failed to create file stream: ${errorText(error)}`)
        throw error
      }
    }
    return writeStream
  }

  return {
    track: async (event: TrackingEvent) => {
      try {
        const stream = await ensureStream()
        const line = JSON.stringify(event) + '\n'
        stream.write(line)
      } catch (error) {
        console.error(`Failed to write event to file: ${errorText(error)}`)
      }
    },
    flush: async () => {
      if (writeStream) {
        return new Promise<void>((resolve, reject) => {
          writeStream!.end((error?: Error) => {
            if (error) reject(error)
            else resolve()
          })
        })
      }
    },
  }
}

/**
 * Extract a key identifier from event data for logging
 */
function extractKey(event: TrackingEvent): string {
  const data = event.data
  if ('experimentId' in data) return `exp=${data['experimentId']}`
  if ('variantId' in data) return `variant=${data['variantId']}`
  if ('runId' in data) return `run=${data['runId']}`
  return ''
}

/**
 * Get current tracking configuration
 */
export function getTrackingConfig(): Readonly<Required<TrackingOptions>> {
  return { ...trackingConfig }
}
