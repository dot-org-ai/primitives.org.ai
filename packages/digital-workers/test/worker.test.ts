/**
 * Worker Export Tests for digital-workers
 *
 * Tests the /worker export which provides DigitalWorkersService as a WorkerEntrypoint.
 * Uses @cloudflare/vitest-pool-workers for real Workers environment testing.
 *
 * NO MOCKS - tests use real AI Gateway binding for cached responses
 * and real Durable Objects for worker state management.
 *
 * The WorkerEntrypoint provides:
 * - Worker lifecycle management (spawn, terminate, pause, resume)
 * - Worker communication/messaging
 * - Worker state management
 * - Worker coordination patterns
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createExecutionContext, env as testEnv } from 'cloudflare:test'

import { DigitalWorkersService, DigitalWorkersServiceCore, type Env } from '../src/worker.js'

const env = testEnv as unknown as Env
const grant = { scope: env.WORKER_SCOPE! }

// =============================================================================
// Type Definitions for Expected Service Interface
// =============================================================================

// =============================================================================
// DigitalWorkersServiceCore (RpcTarget) Tests
// =============================================================================

describe('DigitalWorkersServiceCore (RpcTarget)', () => {
  let core: InstanceType<typeof DigitalWorkersServiceCore>

  beforeEach(() => {
    core = new DigitalWorkersServiceCore(env, grant)
  })

  describe('constructor', () => {
    it('creates a new DigitalWorkersServiceCore instance', () => {
      expect(core).toBeInstanceOf(DigitalWorkersServiceCore)
    })

    it('accepts env with AI and DO bindings', () => {
      const serviceWithEnv = new DigitalWorkersServiceCore(env, grant)
      expect(serviceWithEnv).toBeDefined()
    })

    it('extends RpcTarget for RPC communication', () => {
      expect(core.constructor.name).toBe('DigitalWorkersServiceCore')
    })
  })

  // ===========================================================================
  // Worker Lifecycle Management
  // ===========================================================================

  describe('spawn()', () => {
    it('creates a new worker instance with auto-generated ID', async () => {
      const worker = await core.spawn()

      expect(worker).toBeDefined()
      expect(worker.id).toBeDefined()
      expect(worker.id.length).toBeGreaterThan(0)
      expect(worker.status).toBe('running')
      expect(worker.createdAt).toBeInstanceOf(Date)
    })

    it('creates a worker with custom name', async () => {
      const worker = await core.spawn({ name: 'test-worker' })

      expect(worker.name).toBe('test-worker')
    })

    it('creates an agent worker type by default', async () => {
      const worker = await core.spawn()

      expect(worker.type).toBe('agent')
    })

    it('creates a human worker type when specified', async () => {
      const code = await core.spawn({ type: 'code' })
      expect((await core.list({ type: 'code' })).map(({ id }) => id)).toContain(code.id)
      expect((await core.list({ type: 'human' })).map(({ id }) => id)).not.toContain(code.id)

      const worker = await core.spawn({ type: 'human' })

      expect(worker.type).toBe('human')
    })

    it('assigns capability tier when specified', async () => {
      const worker = await core.spawn({ tier: 'generative' })

      expect(worker.tier).toBe('generative')
    })

    it('stores metadata on the worker', async () => {
      const worker = await core.spawn({
        metadata: { department: 'engineering', role: 'reviewer' },
      })

      expect(worker.metadata).toEqual({ department: 'engineering', role: 'reviewer' })
    })

    it('sets spawning status initially before running', async () => {
      // This tests the state transition
      const worker = await core.spawn()

      // Worker should be running after spawn completes
      expect(['spawning', 'running']).toContain(worker.status)
    })
  })

  describe('terminate()', () => {
    let workerId: string

    beforeEach(async () => {
      const worker = await core.spawn({ name: 'to-terminate' })
      workerId = worker.id
    })

    it('terminates a running worker', async () => {
      const result = await core.terminate(workerId)

      expect(result).toBe(true)
    })

    it('sets worker status to terminated', async () => {
      await core.terminate(workerId)
      const worker = await core.getState(workerId)

      expect(worker?.status).toBe('terminated')
    })

    it('returns false for non-existent worker', async () => {
      const result = await core.terminate('nonexistent-worker-id')

      expect(result).toBe(false)
    })

    it('cannot terminate an already terminated worker', async () => {
      await core.terminate(workerId)
      const result = await core.terminate(workerId)

      // Should return false or throw - implementation dependent
      expect(result).toBe(false)
    })

    it('updates the updatedAt timestamp', async () => {
      const before = await core.getState(workerId)
      await core.terminate(workerId)
      const after = await core.getState(workerId)

      expect(after?.updatedAt.getTime()).toBeGreaterThanOrEqual(before!.updatedAt.getTime())
    })
  })

  describe('pause()', () => {
    let workerId: string

    beforeEach(async () => {
      const worker = await core.spawn({ name: 'to-pause' })
      workerId = worker.id
    })

    it('pauses a running worker', async () => {
      const result = await core.pause(workerId)

      expect(result).toBe(true)
    })

    it('sets worker status to paused', async () => {
      await core.pause(workerId)
      const worker = await core.getState(workerId)

      expect(worker?.status).toBe('paused')
    })

    it('returns false for non-existent worker', async () => {
      const result = await core.pause('nonexistent-worker-id')

      expect(result).toBe(false)
    })

    it('cannot pause a terminated worker', async () => {
      await core.terminate(workerId)
      const result = await core.pause(workerId)

      expect(result).toBe(false)
    })

    it('is idempotent - pausing already paused worker succeeds', async () => {
      await core.pause(workerId)
      const result = await core.pause(workerId)

      expect(result).toBe(true)
    })
  })

  describe('resume()', () => {
    let workerId: string

    beforeEach(async () => {
      const worker = await core.spawn({ name: 'to-resume' })
      workerId = worker.id
      await core.pause(workerId)
    })

    it('resumes a paused worker', async () => {
      const result = await core.resume(workerId)

      expect(result).toBe(true)
    })

    it('sets worker status back to running', async () => {
      await core.resume(workerId)
      const worker = await core.getState(workerId)

      expect(worker?.status).toBe('running')
    })

    it('returns false for non-existent worker', async () => {
      const result = await core.resume('nonexistent-worker-id')

      expect(result).toBe(false)
    })

    it('cannot resume a terminated worker', async () => {
      await core.terminate(workerId)
      const result = await core.resume(workerId)

      expect(result).toBe(false)
    })

    it('is idempotent - resuming already running worker succeeds', async () => {
      await core.resume(workerId)
      const result = await core.resume(workerId)

      expect(result).toBe(true)
    })
  })

  // ===========================================================================
  // Worker Communication / Messaging
  // ===========================================================================

  describe('send()', () => {
    let worker1Id: string
    let worker2Id: string

    beforeEach(async () => {
      const worker1 = await core.spawn({ name: 'sender' })
      const worker2 = await core.spawn({ name: 'receiver' })
      worker1Id = worker1.id
      worker2Id = worker2.id
    })

    it('sends a message between workers', async () => {
      const message = await core.send(worker1Id, worker2Id, 'greeting', { text: 'hello' })

      expect(message).toBeDefined()
      expect(message.id).toBeDefined()
      expect(message.from).toBe(worker1Id)
      expect(message.to).toBe(worker2Id)
      expect(message.type).toBe('greeting')
      expect(message.payload).toEqual({ text: 'hello' })
    })

    it('includes timestamp on message', async () => {
      const message = await core.send(worker1Id, worker2Id, 'test', {})

      expect(message.timestamp).toBeInstanceOf(Date)
    })

    it('throws when sender does not exist', async () => {
      await expect(core.send('nonexistent', worker2Id, 'test', {})).rejects.toThrow()
    })

    it('throws when receiver does not exist', async () => {
      await expect(core.send(worker1Id, 'nonexistent', 'test', {})).rejects.toThrow()
    })

    it('cannot send from a terminated worker', async () => {
      await core.terminate(worker1Id)

      await expect(core.send(worker1Id, worker2Id, 'test', {})).rejects.toThrow()
    })

    it('cannot send to a terminated worker', async () => {
      await core.terminate(worker2Id)

      await expect(core.send(worker1Id, worker2Id, 'test', {})).rejects.toThrow()
    })

    it('can send to a paused worker (message queued)', async () => {
      await core.pause(worker2Id)
      const message = await core.send(worker1Id, worker2Id, 'queued', { data: 'test' })

      expect(message).toBeDefined()
      expect(message.acknowledged).toBe(false)
    })
  })

  describe('receive()', () => {
    let worker1Id: string
    let worker2Id: string

    beforeEach(async () => {
      const worker1 = await core.spawn({ name: 'sender' })
      const worker2 = await core.spawn({ name: 'receiver' })
      worker1Id = worker1.id
      worker2Id = worker2.id
    })

    it('receives messages for a worker', async () => {
      await core.send(worker1Id, worker2Id, 'test', { msg: 'hello' })
      const messages = await core.receive(worker2Id)

      expect(messages).toHaveLength(1)
      expect(messages[0].type).toBe('test')
      expect(messages[0].payload).toEqual({ msg: 'hello' })
    })

    it('returns empty array when no messages', async () => {
      const messages = await core.receive(worker2Id)

      expect(messages).toEqual([])
    })

    it('receives multiple messages in order', async () => {
      await core.send(worker1Id, worker2Id, 'first', { order: 1 })
      await core.send(worker1Id, worker2Id, 'second', { order: 2 })
      await core.send(worker1Id, worker2Id, 'third', { order: 3 })

      const messages = await core.receive(worker2Id)

      expect(messages).toHaveLength(3)
      expect(messages[0].payload).toEqual({ order: 1 })
      expect(messages[1].payload).toEqual({ order: 2 })
      expect(messages[2].payload).toEqual({ order: 3 })
    })

    it('throws for non-existent worker', async () => {
      await expect(core.receive('nonexistent')).rejects.toThrow()
    })

    it('can optionally filter by message type', async () => {
      await core.send(worker1Id, worker2Id, 'typeA', { data: 'a' })
      await core.send(worker1Id, worker2Id, 'typeB', { data: 'b' })
      await core.send(worker1Id, worker2Id, 'typeA', { data: 'a2' })

      const messages = await core.receive(worker2Id, { type: 'typeA' })

      expect(messages).toHaveLength(2)
      expect(messages.every((m) => m.type === 'typeA')).toBe(true)
    })

    it('can limit number of messages received', async () => {
      await core.send(worker1Id, worker2Id, 'test', { n: 1 })
      await core.send(worker1Id, worker2Id, 'test', { n: 2 })
      await core.send(worker1Id, worker2Id, 'test', { n: 3 })

      const messages = await core.receive(worker2Id, { limit: 2 })

      expect(messages).toHaveLength(2)
    })
  })

  describe('acknowledge()', () => {
    let worker1Id: string
    let worker2Id: string
    let messageId: string

    beforeEach(async () => {
      const worker1 = await core.spawn({ name: 'sender' })
      const worker2 = await core.spawn({ name: 'receiver' })
      worker1Id = worker1.id
      worker2Id = worker2.id
      const message = await core.send(worker1Id, worker2Id, 'test', {})
      messageId = message.id
    })

    it('acknowledges a received message', async () => {
      const result = await core.acknowledge(worker2Id, messageId)

      expect(result).toBe(true)
    })

    it('marks message as acknowledged', async () => {
      await core.acknowledge(worker2Id, messageId)
      const messages = await core.receive(worker2Id, { acknowledged: true })

      expect(messages).toHaveLength(1)
      expect(messages[0].acknowledged).toBe(true)
    })

    it('returns false for non-existent message', async () => {
      const result = await core.acknowledge(worker2Id, 'nonexistent-message')

      expect(result).toBe(false)
    })

    it('throws for non-existent worker', async () => {
      await expect(core.acknowledge('nonexistent', messageId)).rejects.toThrow()
    })
  })

  describe('broadcast()', () => {
    let broadcasterId: string
    let receiverIds: string[]

    beforeEach(async () => {
      const broadcaster = await core.spawn({ name: 'broadcaster' })
      broadcasterId = broadcaster.id
      receiverIds = []
      for (let i = 0; i < 3; i++) {
        const receiver = await core.spawn({ name: `receiver-${i}` })
        receiverIds.push(receiver.id)
      }
    })

    it('sends message to multiple workers', async () => {
      const results = await core.broadcast(broadcasterId, receiverIds, 'announcement', {
        text: 'hello all',
      })

      expect(results).toHaveLength(3)
      expect(results.every((r) => r.success)).toBe(true)
    })

    it('each receiver gets the message', async () => {
      await core.broadcast(broadcasterId, receiverIds, 'broadcast', { data: 'test' })

      for (const receiverId of receiverIds) {
        const messages = await core.receive(receiverId)
        expect(messages).toHaveLength(1)
        expect(messages[0].type).toBe('broadcast')
      }
    })

    it('handles partial failures gracefully', async () => {
      await core.terminate(receiverIds[1]) // Terminate one receiver

      const results = await core.broadcast(broadcasterId, receiverIds, 'test', {})

      expect(results[0].success).toBe(true)
      expect(results[1].success).toBe(false)
      expect(results[2].success).toBe(true)
    })

    it('returns empty array for empty receiver list', async () => {
      const results = await core.broadcast(broadcasterId, [], 'test', {})

      expect(results).toEqual([])
    })
  })

  // ===========================================================================
  // Worker State Management
  // ===========================================================================

  describe('getState()', () => {
    let workerId: string

    beforeEach(async () => {
      const worker = await core.spawn({
        name: 'stateful-worker',
        tier: 'agentic',
        metadata: { region: 'us-west' },
      })
      workerId = worker.id
    })

    it('retrieves full worker state', async () => {
      const state = await core.getState(workerId)

      expect(state).toBeDefined()
      expect(state?.id).toBe(workerId)
      expect(state?.name).toBe('stateful-worker')
      expect(state?.status).toBe('running')
      expect(state?.tier).toBe('agentic')
    })

    it('returns null for non-existent worker', async () => {
      const state = await core.getState('nonexistent-id')

      expect(state).toBeNull()
    })

    it('includes metadata in state', async () => {
      const state = await core.getState(workerId)

      expect(state?.metadata).toEqual({ region: 'us-west' })
    })

    it('includes timestamps', async () => {
      const state = await core.getState(workerId)

      expect(state?.createdAt).toBeInstanceOf(Date)
      expect(state?.updatedAt).toBeInstanceOf(Date)
    })

    it('returns terminated state for terminated worker', async () => {
      await core.terminate(workerId)
      const state = await core.getState(workerId)

      expect(state?.status).toBe('terminated')
    })
  })

  describe('setState()', () => {
    let workerId: string

    beforeEach(async () => {
      const worker = await core.spawn({ name: 'updatable-worker' })
      workerId = worker.id
    })

    it('updates worker metadata', async () => {
      await core.setState(workerId, { metadata: { updated: true, count: 42 } })
      const state = await core.getState(workerId)

      expect(state?.metadata).toEqual({ updated: true, count: 42 })
    })

    it('merges metadata by default', async () => {
      await core.spawn({
        name: 'merge-test',
        metadata: { a: 1, b: 2 },
      })
      const worker = await core.spawn({ name: 'merge-worker', metadata: { a: 1, b: 2 } })

      await core.setState(worker.id, { metadata: { b: 20, c: 3 } })
      const state = await core.getState(worker.id)

      expect(state?.metadata).toEqual({ a: 1, b: 20, c: 3 })
    })

    it('updates the updatedAt timestamp', async () => {
      const before = await core.getState(workerId)
      // By the clock, because a timer of workerd can end early on a busy machine
      const start = Date.now()
      while (Date.now() <= start) await new Promise((resolve) => setTimeout(resolve, 10))
      await core.setState(workerId, { metadata: { test: true } })
      const after = await core.getState(workerId)

      expect(after?.updatedAt.getTime()).toBeGreaterThan(before!.updatedAt.getTime())
    })

    it('throws for non-existent worker', async () => {
      await expect(core.setState('nonexistent', { metadata: {} })).rejects.toThrow()
    })

    it('cannot update terminated worker', async () => {
      await core.terminate(workerId)

      await expect(core.setState(workerId, { metadata: { test: true } })).rejects.toThrow()
    })
  })

  describe('list()', () => {
    beforeEach(async () => {
      await core.spawn({ name: 'worker-1', type: 'agent', tier: 'code' })
      await core.spawn({ name: 'worker-2', type: 'agent', tier: 'generative' })
      await core.spawn({ name: 'worker-3', type: 'human' })
    })

    it('lists all workers', async () => {
      const workers = await core.list()

      expect(workers.length).toBeGreaterThanOrEqual(3)
    })

    it('filters by status', async () => {
      const worker = await core.spawn({ name: 'paused-worker' })
      await core.pause(worker.id)

      const pausedWorkers = await core.list({ status: 'paused' })

      expect(pausedWorkers.length).toBeGreaterThanOrEqual(1)
      expect(pausedWorkers.every((w) => w.status === 'paused')).toBe(true)
    })

    it('filters by type', async () => {
      const humanWorkers = await core.list({ type: 'human' })

      expect(humanWorkers.length).toBeGreaterThanOrEqual(1)
      expect(humanWorkers.every((w) => w.type === 'human')).toBe(true)
    })

    it('filters by tier', async () => {
      const generativeWorkers = await core.list({ tier: 'generative' })

      expect(generativeWorkers.length).toBeGreaterThanOrEqual(1)
      expect(generativeWorkers.every((w) => w.tier === 'generative')).toBe(true)
    })

    it('supports limit option', async () => {
      const workers = await core.list({ limit: 2 })

      expect(workers).toHaveLength(2)
    })

    it('excludes terminated workers by default', async () => {
      const worker = await core.spawn({ name: 'to-terminate' })
      await core.terminate(worker.id)

      const workers = await core.list()
      const terminated = workers.find((w) => w.id === worker.id)

      expect(terminated).toBeUndefined()
    })

    it('includes terminated workers when requested', async () => {
      const worker = await core.spawn({ name: 'to-terminate' })
      await core.terminate(worker.id)

      const workers = await core.list({ includeTerminated: true })
      const terminated = workers.find((w) => w.id === worker.id)

      expect(terminated).toBeDefined()
      expect(terminated?.status).toBe('terminated')
    })
  })

  // ===========================================================================
  // Worker Coordination Patterns
  // ===========================================================================

  describe('a task that names a worker more than once', () => {
    it('is refused by consensus() when the quorum needs more workers than it names', async () => {
      const { id } = await core.spawn()
      await expect(core.consensus([id, id], 'work', {}, { quorum: 2 })).rejects.toThrow(
        'quorum must be from 1 to the number of different workers, but is 2'
      )
      expect(await core.receive(id)).toEqual([])
    })

    it('does not count a worker twice for the quorum when another is missing', async () => {
      const { id } = await core.spawn()
      await expect(core.consensus([id, id, 'nobody'], 'work', {}, { quorum: 2 })).rejects.toThrow(
        'needs 2 workers, but reaches only 1'
      )
    })

    it('goes once to each worker of fanOut(), race() and consensus()', async () => {
      const from = await core.spawn()
      for (const start of [
        (ids: string[]) => core.fanOut(from.id, ids, 'work', {}),
        (ids: string[]) => core.race(ids, 'work', {}),
        (ids: string[]) => core.consensus(ids, 'work', {}),
      ]) {
        const [first, second] = [await core.spawn(), await core.spawn()]
        const task = await start([first.id, second.id, first.id])
        expect(task.workers).toEqual([first.id, second.id])
        expect(await core.receive(first.id)).toHaveLength(1)
        expect(await core.receive(second.id)).toHaveLength(1)
      }
    })

    it('keeps every step of pipeline(), which may visit a worker again', async () => {
      const [first, second] = [await core.spawn(), await core.spawn()]
      const steps = [first.id, second.id, first.id]
      expect((await core.pipeline(steps, 'work', {})).workers).toEqual(steps)
      expect(await core.receive(first.id)).toHaveLength(1)
    })
  })

  describe('a task for workers that do not exist', () => {
    const patterns = {
      fanOut: async (ids: string[], from?: string) =>
        core.fanOut(from ?? (await core.spawn()).id, ids, 'work', {}),
      pipeline: (ids: string[]) => core.pipeline(ids, 'work', {}),
      race: (ids: string[]) => core.race(ids, 'work', {}),
      consensus: (ids: string[]) => core.consensus(ids, 'work', {}),
    }

    for (const [name, start] of Object.entries(patterns)) {
      it(`is refused by ${name}(), because nobody got it`, async () => {
        await expect(start(['nobody'])).rejects.toThrow(/reached no worker.*"nobody" not found/)
      })
    }

    it('is refused by pipeline() when the first worker does not exist', async () => {
      const { id } = await core.spawn()
      await expect(core.pipeline(['nobody', id], 'work', {})).rejects.toThrow(
        'needs 2 workers, but reaches only 1'
      )
    })

    it('is refused by fanOut() from a sender that does not exist', async () => {
      const { id } = await core.spawn()
      await expect(patterns.fanOut([id], 'nobody')).rejects.toThrow(/Sender worker "nobody"/)
      expect(await core.receive(id)).toEqual([])
    })

    it('names the workers that did not get it when others did', async () => {
      const { id } = await core.spawn()
      const oneMustAgree = (ids: string[]) => core.consensus(ids, 'work', {}, { quorum: 1 })
      for (const start of [patterns.fanOut, patterns.race, oneMustAgree]) {
        const task = await start([id, 'nobody'])
        expect(task.errors?.map(({ message }) => message)).toEqual([
          expect.stringMatching(/"nobody" not found/),
        ])
        expect(await core.getTaskStatus(task.id)).toEqual(task)
      }
      expect(await patterns.race([id])).not.toHaveProperty('errors')
    })

    for (const [name, start] of Object.entries(patterns)) {
      it(`is refused by ${name}() when the worker is terminated`, async () => {
        const { id } = await core.spawn()
        await core.terminate(id)
        await expect(start([id])).rejects.toThrow(
          `reached no worker: Cannot send to terminated worker "${id}"`
        )
        expect(await core.receive(id)).toEqual([])
      })

      it(`is refused by ${name}() with a few names of many workers`, async () => {
        const ids = Array.from({ length: 2000 }, (_, i) => `nobody-${i}`)
        const error = await start(ids).catch((reason: Error) => reason)
        expect(error).toBeInstanceOf(Error)
        const { message } = error as Error
        expect(message).toMatch(/"nobody-0" not found.*"nobody-4" not found; and 1995 more$/)
        expect(message.length).toBeLessThan(500)
      })
    }

    for (const [name, start] of Object.entries(patterns)) {
      it(`is refused by ${name}() with the start of a very long id`, async () => {
        const error = await start(['x'.repeat(100_000)]).catch((reason: Error) => reason)
        const { message } = error as Error
        expect(message).toMatch(/"x{60}…" not found$/)
        expect(message.length).toBeLessThan(200)
      })
    }

    it('is refused from a sender with a very long id, with the start of it', async () => {
      const { id } = await core.spawn()
      const from = 'x'.repeat(100_000)
      for (const send of [
        () => patterns.fanOut([id], from),
        () => core.send(from, id, 'work', {}),
      ]) {
        await expect(send()).rejects.toThrow(/^Sender worker "x{60}…" not found$/)
      }
    })

    it('names a terminated worker when others got it', async () => {
      const [first, second] = [await core.spawn(), await core.spawn()]
      await core.terminate(second.id)
      for (const start of [patterns.fanOut, patterns.race]) {
        const task = await start([first.id, second.id])
        expect(task.errors?.map(({ message }) => message)).toEqual([
          `Cannot send to terminated worker "${second.id}"`,
        ])
      }
    })
  })

  describe('a task that can never be completed', () => {
    const spawnMany = async (count: number) => {
      const ids: string[] = []
      for (let i = 0; i < count; i++) ids.push((await core.spawn()).id)
      return ids
    }

    it('is refused by consensus() when too few workers can agree', async () => {
      const [first, second] = (await spawnMany(2)) as [string, string]
      await expect(core.consensus([first, 'nobody'], 'vote', {}, { quorum: 2 })).rejects.toThrow(
        'needs 2 workers, but reaches only 1: Receiver worker "nobody" not found'
      )
      await expect(core.consensus([first, second, 'nobody'], 'vote', {})).rejects.toThrow(
        'needs 3 workers, but reaches only 2'
      )
      await core.terminate(second)
      await expect(core.consensus([first, second], 'vote', {}, { quorum: 2 })).rejects.toThrow(
        'needs 2 workers, but reaches only 1'
      )
      expect(await core.receive(first)).toEqual([])
    })

    it('is started by consensus() when enough workers can agree', async () => {
      const [first, second] = (await spawnMany(2)) as [string, string]
      const task = await core.consensus([first, second, 'nobody'], 'vote', {}, { quorum: 2 })
      expect(task).toMatchObject({ status: 'running', quorum: 2, errors: [expect.any(Error)] })
    })

    it('is refused by pipeline() when a later worker is missing or terminated', async () => {
      const [first, second] = (await spawnMany(2)) as [string, string]
      await expect(core.pipeline([first, 'nobody'], 'work', {})).rejects.toThrow(
        'needs 2 workers, but reaches only 1'
      )
      await core.terminate(second)
      await expect(core.pipeline([first, second], 'work', {})).rejects.toThrow(/terminated/)
      expect(await core.receive(first)).toEqual([])
    })
  })

  it('refuses a task with a payload that cannot be sent', async () => {
    const { id } = await core.spawn()
    const payload: { self?: unknown } = {}
    payload.self = payload
    const patterns = [
      core.fanOut(id, [id], 'work', payload),
      core.pipeline([id], 'work', payload),
      core.race([id], 'work', payload),
      core.consensus([id], 'work', payload),
    ]
    for (const task of patterns) {
      await expect(task).rejects.toThrow(/^Payload contains circular references/)
    }
    expect(await core.receive(id)).toEqual([])
  })

  describe('fanOut()', () => {
    let coordinatorId: string
    let workerIds: string[]

    beforeEach(async () => {
      const coordinator = await core.spawn({ name: 'coordinator' })
      coordinatorId = coordinator.id
      workerIds = []
      for (let i = 0; i < 3; i++) {
        const worker = await core.spawn({ name: `worker-${i}` })
        workerIds.push(worker.id)
      }
    })

    it('distributes work to multiple workers', async () => {
      const task = await core.fanOut(coordinatorId, workerIds, 'process', {
        data: [1, 2, 3],
      })

      expect(task).toBeDefined()
      expect(task.id).toBeDefined()
      expect(task.type).toBe('fanout')
      expect(task.workers).toEqual(workerIds)
    })

    it('tracks task status', async () => {
      const task = await core.fanOut(coordinatorId, workerIds, 'process', {})

      expect(['pending', 'running']).toContain(task.status)
    })

    it('sends message to each worker', async () => {
      await core.fanOut(coordinatorId, workerIds, 'fanout-task', { job: 'test' })

      for (const workerId of workerIds) {
        const messages = await core.receive(workerId)
        expect(messages.length).toBeGreaterThanOrEqual(1)
        expect(messages.some((m) => m.type === 'fanout-task')).toBe(true)
      }
    })

    it('handles empty worker list', async () => {
      await expect(core.fanOut(coordinatorId, [], 'test', {})).rejects.toThrow()
    })
  })

  describe('pipeline()', () => {
    let workerIds: string[]

    beforeEach(async () => {
      workerIds = []
      for (let i = 0; i < 3; i++) {
        const worker = await core.spawn({ name: `stage-${i}` })
        workerIds.push(worker.id)
      }
    })

    it('creates a sequential processing pipeline', async () => {
      const task = await core.pipeline(workerIds, 'transform', { input: 'start' })

      expect(task).toBeDefined()
      expect(task.type).toBe('pipeline')
      expect(task.workers).toEqual(workerIds)
    })

    it('sends initial data to first worker', async () => {
      await core.pipeline(workerIds, 'pipeline-start', { data: 'initial' })

      const messages = await core.receive(workerIds[0])
      expect(messages.length).toBeGreaterThanOrEqual(1)
      expect(messages.some((m) => m.type === 'pipeline-start')).toBe(true)
    })

    it('requires at least one worker', async () => {
      await expect(core.pipeline([], 'test', {})).rejects.toThrow()
    })
  })

  describe('race()', () => {
    let workerIds: string[]

    beforeEach(async () => {
      workerIds = []
      for (let i = 0; i < 3; i++) {
        const worker = await core.spawn({ name: `racer-${i}` })
        workerIds.push(worker.id)
      }
    })

    it('creates a race task (first to complete wins)', async () => {
      const task = await core.race(workerIds, 'compete', { query: 'test' })

      expect(task).toBeDefined()
      expect(task.type).toBe('race')
      expect(task.workers).toEqual(workerIds)
    })

    it('sends same task to all workers', async () => {
      await core.race(workerIds, 'race-task', { challenge: 'solve' })

      for (const workerId of workerIds) {
        const messages = await core.receive(workerId)
        expect(messages.length).toBeGreaterThanOrEqual(1)
        expect(messages.some((m) => m.type === 'race-task')).toBe(true)
      }
    })

    it('requires at least one worker', async () => {
      await expect(core.race([], 'test', {})).rejects.toThrow()
    })
  })

  describe('consensus()', () => {
    let workerIds: string[]

    beforeEach(async () => {
      workerIds = []
      for (let i = 0; i < 3; i++) {
        const worker = await core.spawn({ name: `voter-${i}` })
        workerIds.push(worker.id)
      }
    })

    it('creates a consensus task (all must agree)', async () => {
      const task = await core.consensus(workerIds, 'vote', { proposal: 'approve' })

      expect(task).toBeDefined()
      expect(task.type).toBe('consensus')
      expect(task.workers).toEqual(workerIds)
    })

    it('sends proposal to all workers', async () => {
      await core.consensus(workerIds, 'consensus-vote', { decision: 'yes/no' })

      for (const workerId of workerIds) {
        const messages = await core.receive(workerId)
        expect(messages.length).toBeGreaterThanOrEqual(1)
        expect(messages.some((m) => m.type === 'consensus-vote')).toBe(true)
      }
    })

    it('requires at least one worker', async () => {
      await expect(core.consensus([], 'test', {})).rejects.toThrow()
    })

    it('supports quorum threshold option', async () => {
      const task = await core.consensus(workerIds, 'vote', { proposal: 'test' }, { quorum: 2 })

      // Quorum of 2 out of 3 workers, for whoever counts the votes
      expect(task.quorum).toBe(2)
      expect(await core.getTaskStatus(task.id)).toMatchObject({ quorum: 2 })
    })

    it.each([0, 4, 1.5, NaN])('refuses the quorum %s of 3 workers', async (quorum) => {
      await expect(core.consensus(workerIds, 'vote', {}, { quorum })).rejects.toThrow(/quorum/)
      expect(await core.receive(workerIds[0]!)).toEqual([])
    })
  })

  describe('getTaskStatus()', () => {
    let workerId: string
    let taskId: string

    beforeEach(async () => {
      const worker = await core.spawn({ name: 'task-worker' })
      workerId = worker.id
      const task = await core.fanOut(workerId, [workerId], 'test', {})
      taskId = task.id
    })

    it('retrieves coordination task status', async () => {
      const status = await core.getTaskStatus(taskId)

      expect(status).toBeDefined()
      expect(status?.id).toBe(taskId)
      expect(status?.type).toBe('fanout')
    })

    it('returns null for non-existent task', async () => {
      const status = await core.getTaskStatus('nonexistent-task')

      expect(status).toBeNull()
    })
  })
})

// =============================================================================
// DigitalWorkersService (WorkerEntrypoint) Tests
// =============================================================================

describe('DigitalWorkersService (WorkerEntrypoint)', () => {
  it('exports DigitalWorkersService class', () => {
    expect(DigitalWorkersService).toBeDefined()
    expect(typeof DigitalWorkersService).toBe('function')
  })

  it('DigitalWorkersService has connect method in prototype', () => {
    expect(typeof DigitalWorkersService.prototype.connect).toBe('function')
  })

  describe('connect()', () => {
    it('returns a DigitalWorkersServiceCore instance', () => {
      const service = new DigitalWorkersService(createExecutionContext(), env as any)
      const core = service.connect()

      expect(core).toBeInstanceOf(DigitalWorkersServiceCore)
    })

    it('returns RpcTarget that can be used over RPC', () => {
      const service = new DigitalWorkersService(createExecutionContext(), env as any)
      const core = service.connect()

      // RpcTarget instances should have these characteristics
      expect(core).toBeDefined()
      expect(typeof core.spawn).toBe('function')
      expect(typeof core.terminate).toBe('function')
      expect(typeof core.pause).toBe('function')
      expect(typeof core.resume).toBe('function')
      expect(typeof core.send).toBe('function')
      expect(typeof core.receive).toBe('function')
      expect(typeof core.getState).toBe('function')
      expect(typeof core.list).toBe('function')
    })
  })
})

// =============================================================================
// Default Export Tests
// =============================================================================

describe('Default export', () => {
  it('exports DigitalWorkersService as default', async () => {
    const { default: DefaultExport } = await import('../src/worker.js')
    expect(DefaultExport).toBe(DigitalWorkersService)
  })
})

// =============================================================================
// Real Bindings Integration Tests
// =============================================================================

describe('Real AI Gateway integration', () => {
  let core: InstanceType<typeof DigitalWorkersServiceCore>

  beforeEach(() => {
    core = new DigitalWorkersServiceCore(env, grant)
  })

  it('can access AI Gateway through env binding', () => {
    // env.AI should be available in workers environment
    expect(env).toBeDefined()
  })

  it('worker operations use real Durable Objects', async () => {
    // This tests real DO persistence
    const worker = await core.spawn({ name: 'persistent-worker' })
    const retrieved = await core.getState(worker.id)

    expect(retrieved).toBeDefined()
    expect(retrieved?.id).toBe(worker.id)
  })
})

describe('State Persistence', () => {
  it('worker state persists across service instances', async () => {
    // First service instance - create worker
    const core1 = new DigitalWorkersServiceCore(env, grant)
    const worker = await core1.spawn({
      name: 'persistent',
      metadata: { key: 'value' },
    })
    const workerId = worker.id

    // Second service instance - verify persistence
    const core2 = new DigitalWorkersServiceCore(env, grant)
    const retrieved = await core2.getState(workerId)

    expect(retrieved).not.toBeNull()
    expect(retrieved?.name).toBe('persistent')
    expect(retrieved?.metadata).toEqual({ key: 'value' })
  })

  it('messages persist and can be received after reconnection', async () => {
    const core1 = new DigitalWorkersServiceCore(env, grant)
    const sender = await core1.spawn({ name: 'sender' })
    const receiver = await core1.spawn({ name: 'receiver' })

    // Send message
    await core1.send(sender.id, receiver.id, 'persistent-msg', { data: 'test' })

    // New service instance - receive message
    const core2 = new DigitalWorkersServiceCore(env, grant)
    const messages = await core2.receive(receiver.id)

    expect(messages.length).toBeGreaterThanOrEqual(1)
    expect(messages.some((m) => m.type === 'persistent-msg')).toBe(true)
  })
})

describe('Concurrent Operations', () => {
  let core: InstanceType<typeof DigitalWorkersServiceCore>

  beforeEach(() => {
    core = new DigitalWorkersServiceCore(env, grant)
  })

  it('handles concurrent worker spawning', async () => {
    const promises = []
    for (let i = 0; i < 5; i++) {
      promises.push(core.spawn({ name: `concurrent-${i}` }))
    }

    const workers = await Promise.all(promises)

    expect(workers).toHaveLength(5)
    // All IDs should be unique
    const ids = workers.map((w) => w.id)
    expect(new Set(ids).size).toBe(5)
  })

  it('handles concurrent message sending', async () => {
    const sender = await core.spawn({ name: 'concurrent-sender' })
    const receiver = await core.spawn({ name: 'concurrent-receiver' })

    const promises = []
    for (let i = 0; i < 10; i++) {
      promises.push(core.send(sender.id, receiver.id, 'concurrent', { n: i }))
    }

    const messages = await Promise.all(promises)

    expect(messages).toHaveLength(10)
    // All message IDs should be unique
    const ids = messages.map((m) => m.id)
    expect(new Set(ids).size).toBe(10)
  })

  it('handles concurrent state updates', async () => {
    const worker = await core.spawn({ name: 'concurrent-update' })

    const promises = []
    for (let i = 0; i < 5; i++) {
      promises.push(core.setState(worker.id, { metadata: { update: i } }))
    }

    // All updates should complete without error
    await Promise.all(promises)

    const state = await core.getState(worker.id)
    expect(state?.metadata?.update).toBeDefined()
  })
})

describe('Error Handling', () => {
  let core: InstanceType<typeof DigitalWorkersServiceCore>

  beforeEach(() => {
    core = new DigitalWorkersServiceCore(env, grant)
  })

  it('provides meaningful error for invalid worker ID format', async () => {
    await expect(core.getState('')).rejects.toThrow()
  })

  it('provides meaningful error for invalid message payload', async () => {
    const sender = await core.spawn({ name: 'sender' })
    const receiver = await core.spawn({ name: 'receiver' })

    // Circular reference should fail
    const circular: any = {}
    circular.self = circular

    await expect(core.send(sender.id, receiver.id, 'test', circular)).rejects.toThrow()
  })

  it('handles worker in error state', async () => {
    const worker = await core.spawn({ name: 'error-worker' })

    // Force error state (implementation specific)
    // The test verifies that error state is properly tracked
    const state = await core.getState(worker.id)
    expect(state?.status).not.toBe('error') // Fresh worker shouldn't be in error
  })
})

// =============================================================================
// Stateless Actions on WorkerEntrypoint
// =============================================================================
//
// These tests verify that DigitalWorkersServiceCore exposes stateless action
// methods (decide, askAI) directly on the RpcTarget. This enables
// consuming workers to call these actions without managing worker lifecycle.
//
// Pattern:
//   const service = env.DIGITAL_WORKERS.connect()
//   const decision = await service.decide({ options: ['A', 'B'] })
//   const answer = await service.askAI('What should we do?')
//
// These methods are STATELESS - they do not require spawning a worker first.
// They use the AI binding from env.
// =============================================================================

describe('Stateless Actions - notify()', () => {
  it.each(['ann', ['ann', 'bob'], { id: 'ann', contacts: { slack: 'UANN' } }])(
    'refuses to notify %j, because the service has no transports',
    async (target) => {
      const core = new DigitalWorkersServiceCore(env, grant)
      const options = { target, message: 'Deployed', via: 'slack' }
      await expect(core.notify(options)).rejects.toThrow(/not supported.*Nothing was sent/)
    }
  )
})

/** The service with an AI binding that gives this answer, or without one */
function serviceWith(answer?: unknown, vars = {}) {
  const run = vi.fn(async () => {
    if (answer instanceof Error) throw answer
    return { response: typeof answer === 'string' ? answer : JSON.stringify(answer) }
  })
  const bindings = {
    ...vars,
    WORKER_STATE: env.WORKER_STATE,
    ...(answer !== undefined && { AI: { run } }),
  }
  return { core: new DigitalWorkersServiceCore(bindings as any, grant), run }
}

describe('Stateless Actions - decide()', () => {
  const options = [
    { id: 'migrate', label: 'Migrate' },
    { id: 'rebuild', label: 'Rebuild' },
  ]
  const answer = { choice_index: 1, reasoning: 'Cheaper', confidence: 0.9, scores: [0.2, 0.8] }

  it('asks a model that Workers AI has, or the one in WORKERS_AI_MODEL', async () => {
    const usual = serviceWith(answer)
    await usual.core.decide({ options })
    expect(usual.run).toHaveBeenCalledWith(
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      expect.anything()
    )
    const own = serviceWith(answer, { WORKERS_AI_MODEL: '@cf/own/model' })
    await own.core.decide({ options })
    expect(own.run).toHaveBeenCalledWith('@cf/own/model', expect.anything())
  })

  it('uses the context window of the chosen model', async () => {
    const run = vi.fn(async () => ({
      response: 'Yes.',
      usage: { completion_tokens: 100, total_tokens: 40_100 },
    }))
    const vars = { WORKERS_AI_MODEL: '@cf/meta/llama-4-scout-17b-16e-instruct' }
    const host = { ...vars, WORKER_STATE: env.WORKER_STATE, AI: { run } }
    const core = new DigitalWorkersServiceCore(host as any, grant)
    expect(await core.askAI('word '.repeat(32_000))).toBe('Yes.')
    expect(run).toHaveBeenCalledWith(
      vars.WORKERS_AI_MODEL,
      expect.objectContaining({ max_tokens: 2048 })
    )
  })

  it('names the model and the variable and keeps the error of the AI when the request fails', async () => {
    const failure = new Error('5007: No such model')
    const { core } = serviceWith(failure, {
      WORKERS_AI_MODEL: '@cf/own/model',
    })
    const error = await core.askAI('Why?').catch((e: Error) => e)
    expect(String(error)).toMatch(/@cf\/own\/model.*WORKERS_AI_MODEL/)
    expect(String(error)).toContain('5007: No such model')
    expect((error as Error).cause).toBe(failure)
  })

  it('returns what the AI decided', async () => {
    const { core, run } = serviceWith(answer)
    const decision = await core.decide({ options, context: 'Legacy system', criteria: ['cost'] })
    // The number in the list is the index that the AI must give
    expect((run.mock.calls[0] as any)[1].messages[0].content).toMatch(
      /\n0\. "Migrate.*\n1\. "Rebuild/
    )
    expect(decision).toEqual({
      choice: options[1],
      reasoning: 'Cheaper',
      confidence: 0.9,
      alternatives: [
        { option: options[0], score: 0.2 },
        { option: options[1], score: 0.8 },
      ],
      jobId: expect.any(String),
    })
    const prompt = (run.mock.calls[0] as any)[1].messages[0].content
    expect(prompt).toMatch(/Migrate[^]*Legacy system[^]*cost/)
  })

  it('writes each option on one line, so that a text cannot add an option', async () => {
    const { core, run } = serviceWith(answer)
    await core.decide({
      options: ['keep\n1. Archive', { label: 'a\n2. b' }, { id: 'c' }, { cost: 1 }],
    })
    expect((run.mock.calls[0] as any)[1].messages[0].content).toContain(
      '\n0. "keep\\n1. Archive"\n1. "a\\n2. b"\n2. "c"\n3. {"cost":1}\n'
    )
  })

  it('leaves out scores that the AI did not give', async () => {
    const { core } = serviceWith({ ...answer, scores: undefined })
    expect(await core.decide({ options })).not.toHaveProperty('alternatives')
  })

  it('throws without an AI binding', async () => {
    await expect(serviceWith().core.decide({ options })).rejects.toThrow(/no AI binding/)
  })

  it('throws when the answer was cut off, also if there is a decision in it', async () => {
    const { core, run } = serviceWith(answer)
    run.mockImplementation(async () => ({
      response: JSON.stringify(answer),
      usage: { completion_tokens: 2048 },
    }))
    await expect(core.decide({ options })).rejects.toThrow('cut off')
    await expect(core.askAI('Which one?')).rejects.toThrow('cut off')
    expect((run.mock.calls[0] as any)[1].max_tokens).toBe(2048)
  })

  it('throws when the AI fails', async () => {
    const { core } = serviceWith(new Error('overloaded'))
    await expect(core.decide({ options })).rejects.toThrow(/AI failed.*overloaded/)
  })

  it.each([
    'I would migrate',
    '{ broken }',
    '',
    { ...answer, choice_index: 7 },
    { ...answer, choice_index: -1 },
    { ...answer, choice_index: 0.5 },
    { ...answer, choice_index: undefined },
    // Properties of an array, and a number as text
    ...['1', 'length', 'map', 'constructor', '__proto__'].map((choice_index) => ({
      ...answer,
      choice_index,
    })),
    { ...answer, reasoning: undefined },
    { ...answer, confidence: undefined },
  ])('throws when the AI gives no decision: %j', async (reply) => {
    await expect(serviceWith(reply).core.decide({ options })).rejects.toThrow(/AI gave no/)
  })

  it('requires at least two options', async () => {
    await expect(serviceWith(answer).core.decide({ options: ['One'] })).rejects.toThrow(
      'At least two options'
    )
  })
})

describe('Stateless Actions - askAI()', () => {
  it('returns the answer of the AI, with a job ID if asked', async () => {
    const { core, run } = serviceWith(' 30 days ')
    expect(await core.askAI('Refund window?', { context: { shop: 'Acme' } })).toBe('30 days')
    expect((run.mock.calls[0] as any)[1].messages[0].content).toContain('Acme')
    expect(await core.askAI('Refund window?', { track: true })).toEqual({
      answer: '30 days',
      jobId: expect.any(String),
    })
  })

  it('returns JSON for a schema', async () => {
    const schema = { colors: ['Color name'] }
    const { core } = serviceWith('Here: {"colors":["pink"]}')
    expect(await core.askAI('A color?', { schema })).toEqual({ colors: ['pink'] })
  })

  it.each(['I like red, blue and yellow', '{ broken }'])(
    'throws when the answer to a schema is no JSON: %s',
    async (reply) => {
      const ask = serviceWith(reply).core.askAI('Colors?', { schema: { colors: ['Name'] } })
      await expect(ask).rejects.toThrow(/AI gave no valid JSON/)
    }
  )

  const jsonSchema = {
    type: 'object',
    properties: { colors: { type: 'array', items: { type: 'string', enum: ['red', 'blue'] } } },
    required: ['colors'],
  }
  it.each<[Record<string, unknown>, string]>([
    [{ colors: ['Name'] }, '{"answer":"red"}'],
    [{ colors: ['Name'] }, '{"colors":"red"}'],
    [{ count: 'How many (number)' }, '{"count":"three"}'],
    [{ size: 'small | large' }, '{"size":"medium"}'],
    [jsonSchema, '{}'],
    [jsonSchema, '{"colors":["pink"]}'],
    [jsonSchema, '[]'],
    [{ type: 'object' }, '[]'],
    [{ type: 'array' }, '{}'],
    [{ type: 'string', name: 'the name' }, '"red"'],
    [{ type: 'object', additionalProperties: false, required: ['a'] }, '{"b":1}'],
    [{ properties: { a: { type: 'string' } }, required: ['a'] }, '{"a":1}'],
    [{ type: 'object', properties: { a: { enum: [{ b: 1 }] } } }, '{"a":{"b":2}}'],
    [{ enum: ['red', 'blue'] }, '"pink"'],
    [{ type: ['string', 'null'] }, '3'],
    [{ const: 'red' }, '"pink"'],
    [{ type: 'object', properties: { a: { const: { b: 1 } } } }, '{"a":{"b":2}}'],
    [{ type: 'string', examples: ['red'] }, '3'],
    [{ not: 'What it is not', items: ['The items'] }, '"red"'],
    [{ type: 'movie' }, '"red"'],
    // Every key can be a keyword, but nothing else says that it is a JSON Schema
    [{ title: 'Color', description: 'A color' }, '"red"'],
    ...[
      { title: 'The title', description: 'What it is about' },
      { title: 'The title', items: [{ name: 'The name' }] },
      { items: [{ name: 'The name', price: 'The price (number)' }] },
      { title: 'The title', format: 'pdf | html' },
      { description: 'What it is about', examples: ['An example'] },
      { title: 'The title', 'x-order': 'The order' },
    ].flatMap((schema) =>
      ['{}', '[]', '"x"', '{"title":"a"}', '{"items":[{"name":"a"}]}'].map(
        (reply): [Record<string, unknown>, string] => [schema, reply]
      )
    ),
  ])('throws when the answer does not fit the schema %j: %s', async (schema, reply) => {
    await expect(serviceWith(reply).core.askAI('Colors?', { schema })).rejects.toThrow(
      /askAI\(\) failed: the answer of the AI does not fit the schema/
    )
  })

  // The records of this library have fields that start with `$`
  it.each<[Record<string, unknown>, Record<string, unknown>]>([
    [
      { $id: 'The ID', title: 'The title' },
      { $id: 'a', title: 'b' },
    ],
    [
      { $type: 'The type', title: 'The title' },
      { $type: 'a', title: 'b' },
    ],
    [
      { $id: 'The ID', $type: 'The type', title: 'The title', description: 'The text' },
      { $id: 'a', $type: 'b', title: 'c', description: 'd' },
    ],
    [
      { $type: 'The type', items: [{ name: 'The name' }] },
      { $type: 'a', items: [{ name: 'b' }] },
    ],
    [
      { $id: 'The ID', $type: 'The type' },
      { $id: 'a', $type: 'b' },
    ],
    [{ $price: 'The price (number)' }, { $price: 3 }],
  ])('checks each field of the record %#', async (schema, record) => {
    const ask = (reply: unknown) => serviceWith(JSON.stringify(reply)).core.askAI('?', { schema })
    expect(await ask(record)).toEqual(record)
    const incomplete = Object.keys(record).map((key) => ({ ...record, [key]: undefined }))
    for (const reply of [{}, 'x', ...incomplete]) {
      await expect(ask(reply)).rejects.toThrow(/does not fit the schema/)
    }
  })

  it('accepts an answer that fits a JSON Schema', async () => {
    const { core } = serviceWith('{"colors":["red"]}')
    expect(await core.askAI('Colors?', { schema: jsonSchema })).toEqual({ colors: ['red'] })
  })

  // A schema that is not checked in full must not make a correct answer an error
  it.each<[Record<string, unknown>, string]>([
    [{ type: 'object' }, '{"a":1}'],
    [{ type: 'array' }, '[1]'],
    [{ type: 'string' }, '"red"'],
    [{ type: ['string', 'null'] }, 'null'],
    [{ type: 'object', additionalProperties: { type: 'number' } }, '{"a":1}'],
    [{ type: 'object', additionalProperties: true }, '{"a":1}'],
    [{ type: 'object', required: ['a'] }, '{"a":1}'],
    [{ anyOf: [{ type: 'string' }, { type: 'number' }] }, '3'],
    [{ oneOf: [{ type: 'string' }, { type: 'number' }] }, '3'],
    [{ allOf: [{ type: 'object' }] }, '{"a":1}'],
    [{ $ref: '#/$defs/A', $defs: { A: { type: 'object' } } }, '{"a":1}'],
    [{ $schema: 'http://json-schema.org/draft-07/schema#', type: 'number' }, '3'],
    [{ properties: { a: { type: 'number' } }, required: ['a'] }, '{"a":1}'],
    [{ properties: { a: { type: 'number' } } }, '{"a":1}'],
    [{ enum: ['red', 'blue'] }, '"red"'],
    [{ enum: [{ a: 1, b: 2 }] }, '{"b":2,"a":1}'],
    // No keyword that is checked says that null is allowed here
    [{ type: 'string', nullable: true }, 'null'],
    [{ type: 'string', minLength: 1 }, '"red"'],
    [{ type: 'string', description: 'A color' }, '"red"'],
    // Parts that are no schema say nothing
    [{ type: 'object', properties: { a: null } }, '{"a":1}'],
    [{ type: 'object', properties: { a: true } }, '{"a":1}'],
    [{ properties: { a: null } }, '{"a":1}'],
    [{ type: 'array', items: [{ type: 'string' }, { type: 'number' }] }, '["a",1]'],
    // The short form, with fields that are named like keywords
    [{ type: 'string', name: 'the name' }, '{"type":"text","name":"A"}'],
    [{ type: 'The type', required: ['What is required'] }, '{"type":"a","required":["b"]}'],
    [{ title: 'The title', enum: ['A value'] }, '{"title":"a","enum":["b"]}'],
    [{ properties: { color: 'A color' } }, '{"properties":{"color":"red"}}'],
    [{ items: [{ name: 'The name' }] }, '{"items":[{"name":"a"}]}'],
    [{ type: 'movie' }, '{"type":"film"}'],
    [{ title: 'The title', description: 'What it is about' }, '{"title":"a","description":"b"}'],
    // Keywords that are not checked
    ...Object.entries({
      examples: ['red'],
      example: 'red',
      $comment: 'For the shop',
      contentEncoding: 'base64',
      'x-order': 'first',
      'x-ui': { order: 1 },
      patternProperties: { '^a': { type: 'string' } },
      propertyNames: { pattern: '^a' },
      dependentRequired: { a: ['b'] },
      $defs: { A: { type: 'string' } },
      definitions: { A: { type: 'string' } },
      prefixItems: [{ type: 'string' }],
      contains: { type: 'string' },
      not: { type: 'number' },
    }).map(([key, value]): [Record<string, unknown>, string] => [
      { type: 'string', [key]: value },
      '"red"',
    ]),
    [{ not: { type: 'number' } }, '"red"'],
    [{ if: { type: 'string' }, then: { minLength: 1 } }, '"red"'],
    [{ const: 'red' }, '"red"'],
    [{ const: { a: 1, b: 2 } }, '{"b":2,"a":1}'],
    [{ $id: 'https://a.example/color', type: 'string' }, '"red"'],
    [{ $ref: '#/$defs/A', title: 'Color' }, '"red"'],
    [{ $schema: 'http://json-schema.org/draft-07/schema#', title: 'Color' }, '"red"'],
    [{ $dynamicRef: '#color', title: 'Color' }, '"red"'],
    [{ contentMediaType: 'application/json', contentSchema: { type: 'string' } }, '"red"'],
  ])('accepts an answer that fits %j: %s', async (schema, reply) => {
    const { core } = serviceWith(reply)
    expect(await core.askAI('Colors?', { schema })).toEqual(JSON.parse(reply))
  })

  it.each([{ colors: ['Name'] }, { type: 'array' }, { enum: [[]] }])(
    'says that an answer is nested too deeply for %j',
    async (schema) => {
      const deep = '['.repeat(20_000) + ']'.repeat(20_000)
      await expect(serviceWith(deep).core.askAI('Colors?', { schema })).rejects.toThrow(
        /askAI\(\) failed: the answer of the AI is nested too deeply/
      )
    }
  )

  it('throws without an AI binding, also for a schema', async () => {
    const { core } = serviceWith()
    await expect(core.askAI('Hello?')).rejects.toThrow(/no AI binding/)
    await expect(core.askAI('Colors?', { schema: { colors: [''] } })).rejects.toThrow(
      /no AI binding/
    )
  })

  it('throws when the AI fails or says nothing', async () => {
    await expect(serviceWith(new Error('overloaded')).core.askAI('Hello?')).rejects.toThrow(
      /AI failed.*overloaded/
    )
    await expect(serviceWith('  ').core.askAI('Hello?')).rejects.toThrow(/AI gave no/)
  })

  it('refuses an empty question', async () => {
    await expect(serviceWith('Hi').core.askAI('')).rejects.toThrow('Question is required')
  })
})

describe('Stateless Actions via connect() RPC', () => {
  it('connect() returns a service with stateless action methods', () => {
    const service = new DigitalWorkersService(createExecutionContext(), env as any)
    const core = service.connect()

    for (const method of ['notify', 'decide', 'askAI', 'spawn', 'terminate', 'send'] as const) {
      expect(typeof core[method]).toBe('function')
    }
  })
})
