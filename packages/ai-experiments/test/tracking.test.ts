/**
 * Tests for tracking utilities
 *
 * These tests verify the event tracking functionality including:
 * - Track function basics
 * - Configuration options
 * - Backend implementations
 * - Memory backend
 * - Batch backend
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  track,
  flush,
  configureTracking,
  getTrackingConfig,
  createConsoleBackend,
  createMemoryBackend,
  createBatchBackend,
} from '../src/index.js'
import type { TrackingBackend, TrackingEvent } from '../src/types.js'

describe('tracking configuration', () => {
  beforeEach(() => {
    // Reset to default state
    configureTracking({
      backend: createMemoryBackend(),
      enabled: true,
      metadata: {},
    })
  })

  it('configures tracking with custom backend', () => {
    const customBackend = createMemoryBackend()
    configureTracking({ backend: customBackend })

    const config = getTrackingConfig()
    expect(config.backend).toBe(customBackend)
  })

  it('configures tracking enabled state', () => {
    configureTracking({ enabled: false })
    expect(getTrackingConfig().enabled).toBe(false)

    configureTracking({ enabled: true })
    expect(getTrackingConfig().enabled).toBe(true)
  })

  it('configures global metadata', () => {
    configureTracking({ metadata: { project: 'test', env: 'development' } })

    const config = getTrackingConfig()
    expect(config.metadata).toEqual({ project: 'test', env: 'development' })
  })

  it('preserves existing config when partial update', () => {
    const backend = createMemoryBackend()
    configureTracking({ backend, enabled: true, metadata: { key: 'value' } })

    // Update only enabled
    configureTracking({ enabled: false })

    const config = getTrackingConfig()
    expect(config.backend).toBe(backend)
    expect(config.enabled).toBe(false)
    expect(config.metadata).toEqual({ key: 'value' })
  })
})

describe('track function', () => {
  let backend: ReturnType<typeof createMemoryBackend>

  beforeEach(() => {
    backend = createMemoryBackend()
    configureTracking({ backend, enabled: true, metadata: {} })
  })

  it('tracks events to backend', () => {
    track({
      type: 'experiment.start',
      timestamp: new Date(),
      data: { experimentId: 'test-exp' },
    })

    const events = backend.getEvents()
    expect(events).toHaveLength(1)
    expect(events[0].type).toBe('experiment.start')
    expect(events[0].data.experimentId).toBe('test-exp')
  })

  it('does not track when disabled', () => {
    configureTracking({ enabled: false })

    track({
      type: 'experiment.start',
      timestamp: new Date(),
      data: {},
    })

    const events = backend.getEvents()
    expect(events).toHaveLength(0)
  })

  it('merges global metadata with event data', () => {
    configureTracking({
      backend,
      metadata: { projectId: 'proj-123', env: 'test' },
    })

    track({
      type: 'variant.start',
      timestamp: new Date(),
      data: { variantId: 'v1' },
    })

    const events = backend.getEvents()
    expect(events[0].data.variantId).toBe('v1')
    expect(events[0].data.projectId).toBe('proj-123')
    expect(events[0].data.env).toBe('test')
  })

  it('tracks all event types', () => {
    const eventTypes = [
      'experiment.start',
      'experiment.complete',
      'variant.start',
      'variant.complete',
      'variant.error',
      'metric.computed',
      'decision.made',
    ] as const

    for (const type of eventTypes) {
      track({
        type,
        timestamp: new Date(),
        data: { type },
      })
    }

    const events = backend.getEvents()
    expect(events).toHaveLength(eventTypes.length)
  })
})

describe('flush function', () => {
  it('calls backend flush when available', async () => {
    const flushMock = vi.fn().mockResolvedValue(undefined)
    const customBackend = {
      track: vi.fn(),
      flush: flushMock,
    }

    configureTracking({ backend: customBackend })

    await flush()

    expect(flushMock).toHaveBeenCalled()
  })

  it('handles backend without flush method', async () => {
    const customBackend = {
      track: vi.fn(),
      // No flush method
    }

    configureTracking({ backend: customBackend })

    // Should not throw
    await expect(flush()).resolves.not.toThrow()
  })
})

describe('createConsoleBackend', () => {
  it('creates a tracking backend', () => {
    const backend = createConsoleBackend()
    expect(backend).toHaveProperty('track')
    expect(typeof backend.track).toBe('function')
  })

  it('accepts verbose option', () => {
    const verboseBackend = createConsoleBackend({ verbose: true })
    expect(verboseBackend).toHaveProperty('track')
  })

  it('logs events without throwing', () => {
    const backend = createConsoleBackend()
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    backend.track({
      type: 'experiment.start',
      timestamp: new Date(),
      data: { experimentId: 'test' },
    })

    expect(consoleSpy).toHaveBeenCalled()
    consoleSpy.mockRestore()
  })
})

describe('createMemoryBackend', () => {
  it('creates backend with getEvents and clear methods', () => {
    const backend = createMemoryBackend()

    expect(backend).toHaveProperty('track')
    expect(backend).toHaveProperty('getEvents')
    expect(backend).toHaveProperty('clear')
  })

  it('stores tracked events', () => {
    const backend = createMemoryBackend()

    backend.track({
      type: 'experiment.start',
      timestamp: new Date(),
      data: { id: 1 },
    })

    backend.track({
      type: 'experiment.complete',
      timestamp: new Date(),
      data: { id: 2 },
    })

    const events = backend.getEvents()
    expect(events).toHaveLength(2)
    expect(events[0].data.id).toBe(1)
    expect(events[1].data.id).toBe(2)
  })

  it('clears all events', () => {
    const backend = createMemoryBackend()

    backend.track({
      type: 'experiment.start',
      timestamp: new Date(),
      data: {},
    })

    expect(backend.getEvents()).toHaveLength(1)

    backend.clear()

    expect(backend.getEvents()).toHaveLength(0)
  })

  it('returns copy of events array', () => {
    const backend = createMemoryBackend()

    backend.track({
      type: 'experiment.start',
      timestamp: new Date(),
      data: {},
    })

    const events1 = backend.getEvents()
    const events2 = backend.getEvents()

    // Should be equal but not same reference
    expect(events1).toEqual(events2)
    expect(events1).not.toBe(events2)
  })
})

describe('createBatchBackend', () => {
  it('creates backend with track and flush methods', () => {
    const backend = createBatchBackend({
      batchSize: 10,
      send: async () => {},
    })

    expect(backend).toHaveProperty('track')
    expect(backend).toHaveProperty('flush')
  })

  it('batches events until batchSize reached', async () => {
    const sendMock = vi.fn().mockResolvedValue(undefined)
    const backend = createBatchBackend({
      batchSize: 3,
      send: sendMock,
    })

    // Track 2 events - should not trigger send yet
    backend.track({ type: 'experiment.start', timestamp: new Date(), data: {} })
    backend.track({ type: 'experiment.start', timestamp: new Date(), data: {} })

    expect(sendMock).not.toHaveBeenCalled()

    // Track 3rd event - should trigger batch send
    backend.track({ type: 'experiment.start', timestamp: new Date(), data: {} })

    // Allow async processing
    await new Promise((r) => setTimeout(r, 10))

    expect(sendMock).toHaveBeenCalled()
    expect(sendMock.mock.calls[0][0]).toHaveLength(3)
  })

  it('flushes remaining events on flush call', async () => {
    const sendMock = vi.fn().mockResolvedValue(undefined)
    const backend = createBatchBackend({
      batchSize: 10,
      send: sendMock,
    })

    backend.track({ type: 'experiment.start', timestamp: new Date(), data: {} })
    backend.track({ type: 'experiment.start', timestamp: new Date(), data: {} })

    expect(sendMock).not.toHaveBeenCalled()

    await backend.flush!()

    expect(sendMock).toHaveBeenCalledTimes(1)
    expect(sendMock.mock.calls[0][0]).toHaveLength(2)
  })

  it('does not send on flush when batch is empty', async () => {
    const sendMock = vi.fn().mockResolvedValue(undefined)
    const backend = createBatchBackend({
      batchSize: 10,
      send: sendMock,
    })

    await backend.flush!()

    expect(sendMock).not.toHaveBeenCalled()
  })

  it('supports flush interval', async () => {
    const sendMock = vi.fn().mockResolvedValue(undefined)
    const backend = createBatchBackend({
      batchSize: 100,
      flushInterval: 50,
      send: sendMock,
    })

    backend.track({ type: 'experiment.start', timestamp: new Date(), data: {} })

    // Wait for flush interval
    await new Promise((r) => setTimeout(r, 100))

    expect(sendMock).toHaveBeenCalled()

    // Clean up timer
    await backend.flush!()
  })
})

describe('a backend that fails', () => {
  const failure = Object.assign(new Error('offline'), { config: { headers: 's3cret' } })
  const event: TrackingEvent = { type: 'experiment.start', timestamp: new Date(), data: {} }

  it.each<[string, () => TrackingBackend]>([
    ['its own', () => ({ track: () => Promise.reject(failure) })],
    ['a batch', () => createBatchBackend({ batchSize: 1, send: () => Promise.reject(failure) })],
  ])('is reported without the fields of the error: %s', async (_, backend) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    configureTracking({ enabled: true, backend: backend() })
    track(event)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(logged.mock.calls).toEqual([[expect.stringMatching(/^Error .*: Error: offline$/)]])
    logged.mockRestore()
  })

  it('gives a long backlog back in order, and ends no process', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const sent: TrackingEvent[][] = []
    const count = 200_000
    const batch = createBatchBackend({
      batchSize: count,
      maxBacklog: Infinity,
      send: async (events) => {
        sent.push(events)
        if (sent.length === 1) {
          batch.track({ ...event, data: { i: count } })
          throw failure
        }
      },
    })
    for (let i = 0; i < count; i++) batch.track({ ...event, data: { i } })
    await new Promise((resolve) => setTimeout(resolve, 10))
    await batch.flush!()
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
    expect(sent.map(({ length }) => length)).toEqual([count, count, 1])
    expect(
      sent
        .slice(1)
        .flat()
        .every(({ data }, i) => data['i'] === i)
    ).toBe(true)
    expect(logged).toHaveBeenCalledOnce()
    logged.mockRestore()
  })
})

describe('the backlog of a batch backend', () => {
  /** A backend whose `send` fails while `state.offline` is true */
  function setUp(options: { batchSize: number; maxBacklog?: number; flushInterval?: number }) {
    const state = { offline: true }
    const requests: unknown[][] = []
    const backend = createBatchBackend({
      ...options,
      send: async (events) => {
        requests.push(events.map(({ data }) => data['i']))
        if (state.offline) throw new Error('offline')
      },
    })
    let i = 0
    const track = async (count = 1) => {
      for (let n = 0; n < count; n++) {
        backend.track({ type: 'experiment.start', timestamp: new Date(), data: { i: i++ } })
      }
      await vi.advanceTimersByTimeAsync(0)
    }
    return { state, requests, backend, track }
  }

  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    vi.useFakeTimers()
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('drops the oldest events over the limit, and warns once until sending works', async () => {
    const { state, requests, backend, track } = setUp({ batchSize: 2, maxBacklog: 4 })
    await track(2)
    await track(5)
    expect(warn).toHaveBeenCalledOnce()
    state.offline = false
    requests.length = 0
    await backend.flush!()
    expect(requests).toEqual([
      [3, 4],
      [5, 6],
    ])

    state.offline = true
    await track(8)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('keeps 10,000 events by default, and never fewer than a batch', async () => {
    const { state, requests, backend, track } = setUp({ batchSize: 100 })
    await track(10_200)
    state.offline = false
    requests.length = 0
    await backend.flush!()
    expect(requests).toHaveLength(100)
    expect(requests[0]![0]).toBe(200)

    const small = setUp({ batchSize: 3, maxBacklog: 1 })
    small.state.offline = false
    await small.track(3)
    expect(small.requests).toEqual([[0, 1, 2]])
  })

  it('waits longer after each failure, up to a minute', async () => {
    const { requests, track } = setUp({ batchSize: 1 })
    await track()
    for (const seconds of [1, 2, 4, 8, 16, 32, 60, 60]) {
      requests.length = 0
      vi.setSystemTime(Date.now() + seconds * 1_000 - 1)
      await track(3)
      expect(requests).toHaveLength(0)
      vi.setSystemTime(Date.now() + 1)
      await track(3)
      expect(requests).toHaveLength(1)
    }
  })

  it('sends all of it in batches once sending works, and then at once again', async () => {
    const { state, requests, track } = setUp({ batchSize: 2 })
    await track(5)
    state.offline = false
    requests.length = 0
    vi.setSystemTime(Date.now() + 1_000)
    await track()
    expect(requests).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ])
    await track(2)
    expect(requests).toHaveLength(4)
  })

  it('is tried again by the timer only after the wait', async () => {
    const { state, requests, track } = setUp({ batchSize: 2, flushInterval: 10 })
    await track(2)
    state.offline = false
    requests.length = 0
    await track()
    await vi.advanceTimersByTimeAsync(990)
    expect(requests).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(10)
    expect(requests).toHaveLength(2)
  })

  it('is sent at once by flush(), which stops at the first failure and does not reject', async () => {
    const { requests, backend, track } = setUp({ batchSize: 2 })
    await track(6)
    requests.length = 0
    await expect(backend.flush!()).resolves.toBeUndefined()
    expect(requests).toHaveLength(1)
  })

  it('is tried again by the timer without a new event, until sending works', async () => {
    const { state, requests, track } = setUp({ batchSize: 10, flushInterval: 10 })
    await track()
    await vi.advanceTimersByTimeAsync(10)
    expect(requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(requests).toHaveLength(2)
    state.offline = false
    await vi.advanceTimersByTimeAsync(2_000)
    expect(requests).toEqual([[0], [0], [0]])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts no timer without a flushInterval', async () => {
    const { track } = setUp({ batchSize: 1 })
    await track()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('counts batches that fail together as one failure', async () => {
    const { requests, track } = setUp({ batchSize: 1 })
    await track(5)
    requests.length = 0
    vi.setSystemTime(Date.now() + 1_000)
    await track()
    expect(requests).toHaveLength(1)
  })
})

describe('flush() of a batch backend while requests are under way', () => {
  const event = (i: number) => ({
    type: 'experiment.start' as const,
    timestamp: new Date(),
    data: { i },
  })
  const later = () => new Promise((resolve) => setTimeout(resolve, 20))

  it('waits for them', async () => {
    let arrived = 0
    const backend = createBatchBackend({
      batchSize: 10,
      send: async (events) => {
        await later()
        arrived += events.length
      },
    })
    for (let i = 0; i < 95; i++) backend.track(event(i))
    await backend.flush!()
    expect(arrived).toBe(95)
    for (let i = 0; i < 10; i++) backend.track(event(i))
    await backend.flush!()
    expect(arrived).toBe(105)
  })

  it('sends again what comes back from one that fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const arrived: unknown[] = []
    let calls = 0
    const backend = createBatchBackend({
      batchSize: 2,
      send: async (events) => {
        const isFirst = calls++ === 0
        await later()
        if (isFirst) throw new Error('offline')
        arrived.push(...events.map(({ data }) => data['i']))
      },
    })
    for (let i = 0; i < 3; i++) backend.track(event(i))
    await backend.flush!()
    expect(arrived.sort()).toEqual([0, 1, 2])
    vi.restoreAllMocks()
  })
})
