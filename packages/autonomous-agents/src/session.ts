/**
 * AgentSession: one run of an agent, from start to end.
 *
 * Always use the full name. A browser session, a login session and an analytics visit are
 * different things.
 *
 * @packageDocumentation
 */

import type { NounDefinition } from 'digital-objects'

/**
 * How a session stands.
 *
 * - `live`: running now
 * - `completed`: the agent finished
 * - `released`: the agent stopped early and gave the work back
 * - `expired`: it ran out of time
 * - `revoked`: someone else stopped it
 */
export const AGENT_SESSION_STATUSES = [
  'live',
  'completed',
  'released',
  'expired',
  'revoked',
] as const

export type AgentSessionStatus = (typeof AGENT_SESSION_STATUSES)[number]

/** What a session used. */
export interface AgentSessionUsage {
  readonly turns?: number
  readonly toolCalls?: number
  readonly costUsd?: number
}

/** One run of an agent. Its transcript is Events, not part of this record. */
export interface AgentSession extends AgentSessionUsage {
  readonly $id: string
  readonly $type: 'AgentSession'
  /** The agent that ran. */
  readonly agent: string
  /** The namespace it ran in. */
  readonly namespace?: string
  readonly status: AgentSessionStatus
  /** ISO 8601. */
  readonly startedAt: string
  /** ISO 8601. */
  readonly endedAt?: string
  /** Why it ended. */
  readonly reason?: string
}

/** The Noun, ready for `defineNoun`. */
export const AgentSession = {
  name: 'AgentSession',
  singular: 'agent session',
  plural: 'agent sessions',
  description: 'One run of an agent. Not a browser session, a login session or a visit.',
  schema: {
    agent: { type: 'string', required: true },
    namespace: 'string?',
    status: { type: 'string', required: true },
    startedAt: { type: 'datetime', required: true },
    endedAt: 'datetime?',
    reason: 'string?',
    turns: 'number?',
    toolCalls: 'number?',
    costUsd: 'number?',
  },
} as const satisfies NounDefinition

export interface StartAgentSessionInput
  extends Pick<AgentSession, 'agent' | 'namespace' | 'startedAt'> {
  readonly id: string
}

export interface EndAgentSessionInput extends AgentSessionUsage {
  readonly status: Exclude<AgentSessionStatus, 'live'>
  readonly endedAt: string
  readonly reason?: string
}

function time(value: string, field: string): number {
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) throw Error(`${field} is not a date`)
  return ms
}

/** Record that an agent started a run. */
export function startAgentSession(input: StartAgentSessionInput): AgentSession {
  const { id, agent, namespace, startedAt } = input
  if (!id) throw Error('An AgentSession id is required')
  if (!agent) throw Error('An AgentSession agent is required')
  time(startedAt, 'startedAt')
  return {
    $id: id,
    $type: 'AgentSession',
    agent,
    ...(namespace !== undefined && { namespace }),
    status: 'live',
    startedAt,
  }
}

/** Record how a run ended. A session ends once. A new run is a new session. */
export function endAgentSession(session: AgentSession, input: EndAgentSessionInput): AgentSession {
  if (session.status !== 'live') {
    throw Error(`AgentSession ${session.$id} is already ${session.status}`)
  }
  const { status, endedAt, reason, turns, toolCalls, costUsd } = input
  if ((status as string) === 'live' || !AGENT_SESSION_STATUSES.includes(status)) {
    throw Error(`An AgentSession cannot end with status ${status}`)
  }
  if (time(endedAt, 'endedAt') < time(session.startedAt, 'startedAt')) {
    throw Error(`AgentSession ${session.$id} ended before it started`)
  }
  for (const [name, used] of Object.entries({ turns, toolCalls, costUsd })) {
    if (used !== undefined && !(Number.isFinite(used) && used >= 0)) {
      throw Error(`${name} is a number from 0`)
    }
  }
  return {
    ...session,
    status,
    endedAt,
    ...(reason !== undefined && { reason }),
    ...(turns !== undefined && { turns }),
    ...(toolCalls !== undefined && { toolCalls }),
    ...(costUsd !== undefined && { costUsd }),
  }
}
