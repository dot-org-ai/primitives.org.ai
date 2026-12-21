import { describe, expect, it } from 'vitest'
import { worklist, type WorklistTask } from '../src/index.js'

const human = { type: 'human', id: '7' }
const agent = { type: 'agent', id: '7' }
const now = new Date(1000)
const context = { worker: human, now }

function task(id: string, fields: Partial<WorklistTask> = {}): WorklistTask {
  return { id, status: 'queued', priority: 'normal', createdAt: new Date(0), ...fields }
}

describe('worklist', () => {
  it('keeps a blocked assignment visible and follows the current handoff', () => {
    const assigned = task('inspection', { assignment: { worker: human }, status: 'blocked' })
    expect(worklist([assigned], context)).toEqual({ mine: [assigned], pool: [] })
    const next = { ...assigned, status: 'queued' as const, assignment: { worker: agent } }
    expect(worklist([next], context)).toEqual({ mine: [], pool: [] })
    expect(worklist([next], { worker: agent, now })).toEqual({ mine: [next], pool: [] })
  })

  it('shows only due, eligible, unassigned work in the pool', () => {
    const open = task('capture', { allowedWorkers: ['human'], scheduledFor: now })
    const ready = task('verify', {
      dependencies: [{ type: 'blocked_by', satisfied: true }, { type: 'related_to' }],
    })
    const tasks = [
      task('later', { scheduledFor: new Date(1001) }),
      task('blocked', { dependencies: [{ type: 'blocked_by' }] }),
      task('nobody', { allowedWorkers: [] }),
      task('automated', { allowedWorkers: ['agent'] }),
      task('closed', { status: 'completed', assignment: { worker: human } }),
      task('review', { status: 'review' }),
      ready,
      open,
    ]
    expect(worklist(tasks, context)).toEqual({ mine: [], pool: [open, ready] })
  })

  it('orders by priority, creation time and ID without sorting the input or dropping fields', () => {
    const tasks = Object.freeze([
      { ...task('b'), title: 'Second' },
      { ...task('a'), title: 'First' },
      { ...task('d', { priority: 'urgent', createdAt: new Date(100) }), title: 'New' },
      { ...task('z', { priority: 'urgent' }), title: 'Old' },
    ])
    const titles = (items: typeof tasks) => worklist(items, context).pool.map((t) => t.title)
    expect(titles(tasks)).toEqual(['Old', 'New', 'First', 'Second'])
    expect(titles([...tasks].reverse())).toEqual(titles(tasks))
    expect(tasks.map((t) => t.id)).toEqual(['b', 'a', 'd', 'z'])
  })

  it('keeps tenant scopes separate even with the same worker and task IDs', () => {
    const east = task('7', { tenant: 'east', assignment: { worker: human } })
    const west = task('7', { tenant: 'west' })
    const tasks = [east, west, task('local')]
    expect(worklist(tasks, { ...context, tenant: 'east' })).toEqual({ mine: [east], pool: [] })
    expect(worklist(tasks, { ...context, tenant: 'west' })).toEqual({ mine: [], pool: [west] })
    expect(worklist([east, west], context)).toEqual({ mine: [], pool: [] })
  })

  it('rejects ambiguous snapshots, wildcard workers and an invalid clock', () => {
    expect(() => worklist([task('7'), task('7')], context)).toThrow(/duplicate/i)
    expect(() => worklist([], { worker: { type: 'any', id: '7' } })).toThrow(/worker/i)
    expect(() => worklist([], { ...context, now: new Date(NaN) })).toThrow(/now/i)
  })
})
