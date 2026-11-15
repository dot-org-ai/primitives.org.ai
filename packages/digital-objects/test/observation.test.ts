import { describe, it, expect } from 'vitest'
import {
  MemoryObservationLog,
  ObservationConflictError,
  assertedWhoResolver,
  actionToEvent,
  ActionStatus,
  MemoryProvider,
} from '../src/index.js'
import type { Action, Observation, ObservationInput, WhoResolver } from '../src/index.js'

describe('stack-q9g.8.2 — append-only observation ledger', () => {
  describe('ns is first-class and required', () => {
    it('appends with a tenant key', async () => {
      const log = new MemoryObservationLog()
      const obs = await log.append({ verb: 'metered', ns: 'acme', data: { tokens: 10 } })
      expect(obs.ns).toBe('acme')
      // ns also mirrored into the where slot for the 5W+H projection
      expect(obs.where?.ns).toBe('acme')
    })

    it('rejects an append with no ns (nothing lands tenant-less)', async () => {
      const log = new MemoryObservationLog()
      // @ts-expect-error ns is required by the ObservationInput contract
      await expect(log.append({ verb: 'metered' })).rejects.toThrow(/ns/)
    })

    it('listObservations is ns-scoped', async () => {
      const log = new MemoryObservationLog()
      await log.append({ verb: 'metered', ns: 'acme' })
      await log.append({ verb: 'metered', ns: 'globex' })
      const acme = await log.listObservations({ ns: 'acme' })
      expect(acme).toHaveLength(1)
      expect(acme[0]!.ns).toBe('acme')
    })
  })

  describe('two-clock (eventTime vs recordTime)', () => {
    it('records a distinct eventTime while stamping recordTime', async () => {
      const log = new MemoryObservationLog()
      const backdated = new Date('2020-01-01T00:00:00Z')
      const obs = await log.append({ verb: 'shipped', ns: 'acme', eventTime: backdated })
      expect(obs.eventTime.getTime()).toBe(backdated.getTime())
      // recordTime is the gateway clock — far later than the backdated event
      expect(obs.recordTime.getTime()).toBeGreaterThan(backdated.getTime())
      // classic Action `createdAt` tracks the record clock for legacy consumers
      expect(obs.createdAt.getTime()).toBe(obs.recordTime.getTime())
    })

    it('defaults eventTime to recordTime when omitted', async () => {
      const log = new MemoryObservationLog()
      const obs = await log.append({ verb: 'observed', ns: 'acme' })
      expect(obs.eventTime.getTime()).toBe(obs.recordTime.getTime())
    })

    it('lists sorted by eventTime, filterable by since/until', async () => {
      const log = new MemoryObservationLog()
      await log.append({ verb: 'e', ns: 'acme', eventTime: new Date('2021-06-01T00:00:00Z') })
      await log.append({ verb: 'e', ns: 'acme', eventTime: new Date('2020-01-01T00:00:00Z') })
      const all = await log.listObservations({ ns: 'acme' })
      expect(all.map((o) => o.eventTime.getUTCFullYear())).toEqual([2020, 2021])
      const recent = await log.listObservations({ ns: 'acme', since: new Date('2021-01-01T00:00:00Z') })
      expect(recent).toHaveLength(1)
    })
  })

  describe('typed payload', () => {
    it('carries a typed payload through the log', async () => {
      interface TokenUsage {
        tokens: number
        model: string
      }
      const log = new MemoryObservationLog()
      const obs: Observation<TokenUsage> = await log.append<TokenUsage>({
        verb: 'metered',
        ns: 'acme',
        data: { tokens: 42, model: 'opus' },
      })
      // typed access — no stringly-typed JSONExtract needed
      expect(obs.data?.tokens).toBe(42)
      expect(obs.data?.model).toBe('opus')
    })
  })

  describe('resolved, graded who', () => {
    it('grades an asserted actor as claimed', async () => {
      const log = new MemoryObservationLog()
      const obs = await log.append({ verb: 'did', ns: 'acme', who: 'user-123' })
      expect(obs.who).toEqual({ id: 'user-123', grade: 'claimed' })
    })

    it('grades an actor-less observation as anonymous', async () => {
      const log = new MemoryObservationLog()
      const obs = await log.append({ verb: 'happened', ns: 'acme' })
      expect(obs.who.grade).toBe('anonymous')
    })

    it('honors an injected WhoResolver port (grade + warrantor)', async () => {
      const attesting: WhoResolver = {
        async resolve(actor) {
          return { id: actor ?? '', grade: 'attested', warrantedBy: 'acct-owner' }
        },
      }
      const log = new MemoryObservationLog(attesting)
      const obs = await log.append({ verb: 'signed', ns: 'acme', who: 'device-7' })
      expect(obs.who).toEqual({ id: 'device-7', grade: 'attested', warrantedBy: 'acct-owner' })
    })

    it('assertedWhoResolver is the default reachable-today grading', async () => {
      expect(await assertedWhoResolver.resolve(undefined)).toEqual({ id: '', grade: 'anonymous' })
      expect(await assertedWhoResolver.resolve('x')).toEqual({ id: 'x', grade: 'claimed' })
    })
  })

  describe('append-only invariants (no mutation vocabulary)', () => {
    it('the ObservationLog port exposes no delete/update/status-mutation member', () => {
      const log = new MemoryObservationLog()
      expect((log as Record<string, unknown>).deleteAction).toBeUndefined()
      expect((log as Record<string, unknown>).update).toBeUndefined()
      expect((log as Record<string, unknown>).delete).toBeUndefined()
    })

    it('an observation status is pinned to completed', async () => {
      const log = new MemoryObservationLog()
      const obs = await log.append({ verb: 'x', ns: 'acme' })
      expect(obs.status).toBe(ActionStatus.COMPLETED)
    })

    it('same-id re-append is a benign no-op; a different-content collision throws', async () => {
      const log = new MemoryObservationLog()
      const obs = await log.append({ verb: 'x', ns: 'acme', data: { v: 1 } })
      const before = log.size
      log.reappend(obs) // idempotent replay
      expect(log.size).toBe(before)
      const tampered: Observation = { ...obs, data: { v: 2 } }
      expect(() => log.reappend(tampered)).toThrow(ObservationConflictError)
    })
  })
})

describe('stack-q9g.8.2 — Action -> Event projection', () => {
  it('projects an append-only observation to the served 5W+H Event', async () => {
    const log = new MemoryObservationLog()
    const eventTime = new Date('2022-03-03T03:03:03Z')
    const obs = await log.append({
      verb: 'shipped',
      ns: 'acme',
      subject: 'thing:pallet-1',
      object: 'thing:dock-9',
      who: 'user-123',
      eventTime,
      why: { reason: 'order-fulfilment', cause: 'evt-parent' },
      how: { method: 'forklift' },
      data: { qty: 5 },
    })

    const event = actionToEvent(obs)
    expect(event.$id).toBe(obs.id)
    expect(event.$type).toBe('https://schema.org.ai/Event')
    expect(event.what).toEqual({
      action: 'shipped',
      verb: 'shipped',
      subject: 'thing:pallet-1',
      object: 'thing:dock-9',
    })
    // resolved, graded who survives the projection
    expect(event.who.id).toBe('user-123')
    expect(event.who.grade).toBe('claimed')
    // two-clock projects onto EventWhen
    expect(event.when.eventTime?.getTime()).toBe(eventTime.getTime())
    expect(event.when.recordedAt?.getTime()).toBe(obs.recordTime.getTime())
    // ns/where + why/how project
    expect(event.where?.ns).toBe('acme')
    expect(event.why).toEqual({ reason: 'order-fulfilment', parent: 'evt-parent' })
    expect(event.how).toEqual({ method: 'forklift' })
  })

  it('projects a CLASSIC perform() Action unchanged (back-compat: no new fields)', async () => {
    const provider = new MemoryProvider()
    await provider.defineVerb({ name: 'create' })
    const action = await provider.perform('create', 'user-1', 'doc-1', { title: 'hi' })

    // The legacy Action shape is untouched.
    expect(action.status).toBe(ActionStatus.COMPLETED)
    expect(action.ns).toBeUndefined()
    expect(action.who).toBeUndefined()

    // It still projects — who falls back to subject graded `claimed`, clocks to createdAt.
    const event = actionToEvent(action)
    expect(event.who).toEqual({ id: 'user-1', type: 'system', grade: 'claimed' })
    expect(event.when.eventTime?.getTime()).toBe(action.createdAt.getTime())
    expect(event.where).toBeUndefined()
  })

  it('an actor-less classic Action projects as anonymous', () => {
    const action: Action = {
      id: 'a1',
      verb: 'expired',
      status: ActionStatus.COMPLETED,
      createdAt: new Date(),
    }
    const event = actionToEvent(action)
    expect(event.who.grade).toBe('anonymous')
  })

  it('every Observation is a valid Action (structural supertype)', async () => {
    const log = new MemoryObservationLog()
    const obs = await log.append({ verb: 'x', ns: 'acme' })
    // assignable to Action without a cast — the append-only mode is a narrowing
    const asAction: Action = obs
    expect(asAction.id).toBe(obs.id)
  })
})
