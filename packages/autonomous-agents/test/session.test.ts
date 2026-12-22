import { describe, expect, it } from 'vitest'
import {
  AGENT_SESSION_STATUSES,
  AgentSession,
  endAgentSession,
  startAgentSession,
} from '../src/session.js'
import * as root from '../src/index.js'

const session = startAgentSession({
  id: 'session-1',
  agent: 'agents/quinn',
  namespace: 'vin.example',
  startedAt: '2026-12-22T10:00:00Z',
})
const endedAt = '2026-12-22T10:20:00Z'

describe('AgentSession', () => {
  it('starts live, as one run of one agent', () => {
    expect(session).toEqual({
      $id: 'session-1',
      $type: 'AgentSession',
      agent: 'agents/quinn',
      namespace: 'vin.example',
      status: 'live',
      startedAt: '2026-12-22T10:00:00Z',
    })
  })

  it('ends once, with how, why and what it used', () => {
    const ended = endAgentSession(session, {
      status: 'released',
      endedAt,
      reason: 'Needs a price',
      turns: 12,
      toolCalls: 40,
      costUsd: 0.8,
    })
    expect(ended).toEqual({
      ...session,
      status: 'released',
      endedAt,
      reason: 'Needs a price',
      turns: 12,
      toolCalls: 40,
      costUsd: 0.8,
    })
    expect(session.status).toBe('live')
    expect(() => endAgentSession(ended, { status: 'completed', endedAt })).toThrow(/already/)
  })

  it('rejects impossible records', () => {
    const end = { status: 'completed', endedAt } as const
    expect(() => startAgentSession({ id: 's', agent: '', startedAt: endedAt })).toThrow(/agent/)
    expect(() => startAgentSession({ id: 's', agent: 'a', startedAt: 'now' })).toThrow(/startedAt/)
    expect(() => endAgentSession(session, { ...end, endedAt: '2026-12-22T09:00:00Z' })).toThrow(
      /before it started/
    )
    expect(() => endAgentSession(session, { ...end, turns: -1 })).toThrow(/turns/)
    expect(() => endAgentSession(session, { ...end, costUsd: NaN })).toThrow(/costUsd/)
    expect(() => endAgentSession(session, { ...end, status: 'live' as never })).toThrow(/status/)
  })

  it('is a Noun that describes every field a record carries', () => {
    expect(AgentSession).toMatchObject({ name: 'AgentSession', singular: 'agent session' })
    const full = { turns: 1, toolCalls: 1, costUsd: 1, reason: 'Done' }
    const ended = endAgentSession(session, { status: 'completed', endedAt, ...full })
    const fields = Object.keys(ended).filter((key) => !key.startsWith('$'))
    expect(Object.keys(AgentSession.schema).sort()).toEqual(fields.sort())
  })

  it('is exported from the package, always by its full name', () => {
    expect(root.AgentSession).toBe(AgentSession)
    expect(root.AGENT_SESSION_STATUSES).toBe(AGENT_SESSION_STATUSES)
    expect(root).not.toHaveProperty('Session')
  })
})
