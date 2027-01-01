/**
 * Agents that are too large. These call the owner inside its object: a method that throws across RPC
 * leaves the storage open, and the test pool cannot reset it.
 */
import { env as testEnv, runInDurableObject } from 'cloudflare:test'
import { scopeName } from 'digital-objects/scope'
import { describe, expect, it } from 'vitest'
import type { AgentStateDO, Env } from '../src/worker.js'
import { scopeOf } from './fixtures/host.js'

const { AGENT_STATE } = testEnv as unknown as Env

function inOwner(use: (owner: AgentStateDO) => Promise<void>): Promise<void> {
  const id = AGENT_STATE.idFromName(scopeName(scopeOf('a'))) as never
  return runInDurableObject(
    AGENT_STATE.get(id) as unknown as DurableObjectStub<AgentStateDO>,
    (owner) => use(owner)
  )
}

describe('a change to several agents', () => {
  it('reaches all of them or none', () =>
    inOwner(async (owner) => {
      const { id } = await owner.create({ name: 'Large' })
      const small = await owner.create({ name: 'Small' })
      // Close to the largest value that local storage takes
      await owner.addToMemory(id, 'longTerm', { text: 'x'.repeat(2_150_000) })
      const message = 'x'.repeat(100_000)
      await expect(owner.broadcast([small.id, id], message)).rejects.toThrow(
        `The stored entry "agent:${id}" would be too large`
      )
      await expect(owner.recordDelegation(small.id, id, message)).rejects.toThrow('too large')
      expect(await owner.get(small.id)).toEqual(small)
    }))
})

describe('an agent that is too large', () => {
  it('is named in the error and stays as it was', () =>
    inOwner(async (owner) => {
      const text = 'x'.repeat(9_000_000)
      await expect(owner.create({ id: 'huge', name: 'Huge', system: text })).rejects.toThrow(
        'The stored entry "agent:huge" would be too large'
      )
      expect(await owner.get('huge')).toBeNull()
      const { id } = await owner.create({ name: 'Small' })
      await expect(owner.addToMemory(id, 'longTerm', { text })).rejects.toThrow(
        `The stored entry "agent:${id}" would be too large`
      )
      await owner.addToMemory(id, 'longTerm', { text: 'fits' })
      expect((await owner.get(id))?.memory.longTerm).toEqual({ text: 'fits' })
    }))
})
