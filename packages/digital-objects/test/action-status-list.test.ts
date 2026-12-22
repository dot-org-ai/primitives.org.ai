import { describe, expect, it } from 'vitest'
import {
  ACTION_STATUSES,
  ACTION_STATUS_WORDS,
  ActionStatus,
  actionStatusOf,
  isActionStatus,
  isTerminalActionStatus,
  normalizeActionStatus,
  storedActionStatuses,
} from '../src/index.js'

describe('Action status list', () => {
  it('has one ordered list, and the constants are that list', () => {
    expect(ACTION_STATUSES).toEqual([
      'pending',
      'active',
      'completed',
      'failed',
      'cancelled',
      'refused',
    ])
    expect(Object.values(ActionStatus)).toEqual(ACTION_STATUSES)
  })

  it('separates terminal statuses from the ones that can still move', () => {
    expect(ACTION_STATUSES.filter(isTerminalActionStatus)).toEqual([
      'completed',
      'failed',
      'cancelled',
      'refused',
    ])
  })

  it('recognises only the canonical words as statuses', () => {
    expect(isActionStatus('active')).toBe(true)
    for (const word of ['running', 'Pending', 'toString', '', null, 1]) {
      expect(isActionStatus(word)).toBe(false)
    }
  })
})

describe('normalizeActionStatus', () => {
  const former = {
    'digital-objects and ai-database': [
      ['pending', { status: 'pending' }],
      ['active', { status: 'active' }],
      ['completed', { status: 'completed' }],
      ['failed', { status: 'failed' }],
      ['cancelled', { status: 'cancelled' }],
    ],
    'types/core': [['running', { status: 'active' }]],
    'content/action.mdx': [
      ['approved', { status: 'pending', approval: 'approved' }],
      ['executing', { status: 'active' }],
    ],
    'ai-database/worker': [['in_progress', { status: 'active' }]],
    'api.sb, before 2026-09-25': [
      ['queued', { status: 'pending', reason: 'queued' }],
      ['retrying', { status: 'pending', reason: 'retrying' }],
      ['canceled', { status: 'cancelled' }],
      ['done', { status: 'completed' }],
    ],
    'api.sb': [
      ['Pending', { status: 'pending' }],
      ['Done', { status: 'completed' }],
      ['Failed', { status: 'failed' }],
      ['Canceled', { status: 'cancelled' }],
      ['Refused', { status: 'refused' }],
    ],
  } as const

  for (const [source, cases] of Object.entries(former)) {
    for (const [word, state] of cases) {
      it(`reads ${word} from ${source}`, () => {
        expect(normalizeActionStatus(word)).toEqual(state)
      })
    }
  }

  it('keeps approved apart from both waiting and executing', () => {
    const states = ['pending', 'approved', 'executing'].map((w) => normalizeActionStatus(w))
    expect(new Set(states.map((s) => JSON.stringify(s))).size).toBe(3)
    expect(normalizeActionStatus('approved').status).toBe('pending')
  })

  it('reads the reason api.sb gives a Pending Action', () => {
    expect(normalizeActionStatus('Pending', 'Running')).toEqual({ status: 'active' })
    expect(normalizeActionStatus('Pending', 'Queued')).toEqual({
      status: 'pending',
      reason: 'queued',
    })
    expect(normalizeActionStatus('Pending', 'AwaitingWorker')).toEqual({
      status: 'pending',
      reason: 'awaiting-worker',
    })
    expect(normalizeActionStatus('pending', 'awaiting-time')).toEqual({
      status: 'pending',
      reason: 'awaiting-time',
    })
  })

  it('keeps the words that explain an ended Action', () => {
    expect(normalizeActionStatus('Refused', 'Mandate out of scope')).toEqual({
      status: 'refused',
      reason: 'Mandate out of scope',
    })
  })

  it('throws on what it cannot read instead of guessing', () => {
    for (const word of ['', 'COMPLETED', 'rejected', 'toString', undefined, 3]) {
      expect(() => normalizeActionStatus(word)).toThrow(/Unknown Action status/)
    }
    expect(() => normalizeActionStatus('pending', 'bored')).toThrow(/Unknown reason/)
    expect(() => normalizeActionStatus('queued', 'AwaitingWorker')).toThrow(/two reasons/)
  })

  it('normalizes its own output to itself', () => {
    for (const word of Object.keys(ACTION_STATUS_WORDS)) {
      const { status, reason } = normalizeActionStatus(word)
      expect(normalizeActionStatus(status, reason)).toEqual({ status, ...(reason && { reason }) })
    }
  })
})

describe('filtering stored Actions', () => {
  it('names one status for each word that means exactly one', () => {
    expect(['in_progress', 'running', 'Done', 'refused'].map(actionStatusOf)).toEqual([
      'active',
      'active',
      'completed',
      'refused',
    ])
  })

  it('rejects a word narrower than a status, which would match too much', () => {
    expect(() => actionStatusOf('approved')).toThrow(/narrower than pending/)
    expect(() => actionStatusOf('queued')).toThrow(/narrower than pending/)
  })

  it('lists each stored word under exactly one status', () => {
    expect(storedActionStatuses('active')).toEqual([
      'active',
      'running',
      'in_progress',
      'executing',
    ])
    expect(storedActionStatuses('failed')).toEqual(['failed', 'Failed'])
    expect(ACTION_STATUSES.flatMap(storedActionStatuses).sort()).toEqual(
      Object.keys(ACTION_STATUS_WORDS).sort()
    )
  })
})
