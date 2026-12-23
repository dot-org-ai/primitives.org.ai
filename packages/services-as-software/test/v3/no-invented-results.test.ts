/** An invocation reports only what happened. */
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import type * as AiFunctions from 'ai-functions'
import { Agentic, Code, Human, type FunctionRef } from 'digital-tools'
import { Service, type InvocationEvent } from '../../src/v3/index.js'

/** What the model answers in an agentic step */
const answers = vi.hoisted(() => ({ text: '' }))
vi.mock('ai-functions', async (original) => ({
  ...(await original<typeof AiFunctions>()),
  generateText: async () => ({
    text: answers.text,
    finishReason: 'stop',
    usage: { inputTokens: 1, outputTokens: 1 },
    steps: [],
    toolCalls: [],
  }),
}))

function define(step: FunctionRef, options: object = {}) {
  return Service.define({
    $id: 'svc:honest',
    name: 'Honest',
    promise: 'Report what happened',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.string(), output: z.string() },
    binding: {
      cascade: [step],
      toolPermissions: [],
      clarificationPolicy: { enabled: false },
    },
    ...options,
  })
}

async function run(service: ReturnType<typeof define>) {
  const handle = service.invoke('42')
  handle.result.catch(() => {})
  const events: InvocationEvent<string>[] = []
  for await (const event of handle.events) events.push(event)
  return events
}

it('fails when a step names an action, which nothing runs', async () => {
  const events = await run(define(Code({ name: 'charge', handler: 'action:charge-card' })))
  expect(events.at(-1)).toMatchObject({
    kind: 'failed',
    detail: expect.stringMatching(/charge.*action:charge-card.*not supported/),
  })
  expect(events.some(({ kind }) => kind === 'delivered')).toBe(false)
})

const approve = (options: object = {}) =>
  Human({ name: 'approve', rationale: 'approval', expirationPolicy: {} as never, ...options })

it('reports no sign-off for a human step that asks nobody, and says that it was skipped', async () => {
  const events = await run(define(approve({ oversight: { mode: 'autonomous' } })))
  expect(events.at(-1)!.kind).toBe('delivered')
  expect(events.filter(({ kind }) => kind === 'evaluator-signoff')).toEqual([])
  expect(events.filter(({ kind }) => kind === 'cascade-progress')).toEqual([
    { kind: 'cascade-progress', functionRef: 'approve', pct: 100, skipped: true },
  ])
})

it('does not call a step skipped when it ran', async () => {
  const events = await run(define(Code({ name: 'work', handler: () => 'done' })))
  expect(events.find(({ kind }) => kind === 'cascade-progress')).not.toHaveProperty('skipped')
})

it('reports no approval by evaluators that were not asked', async () => {
  const evaluators = { personas: [{ name: 'Legal' }], quorum: 'all' }
  const events = await run(define(Code({ name: 'work', handler: () => 'done' }), { evaluators }))
  expect(events.at(-1)).toEqual({ kind: 'delivered', payload: 'done', notReviewed: true })
  expect(events.filter(({ kind }) => kind === 'evaluator-signoff')).toEqual([])
})

it('does not call a delivery unreviewed when the service has no evaluators', async () => {
  const events = await run(define(Code({ name: 'work', handler: () => 'done' })))
  expect(events.at(-1)).toEqual({ kind: 'delivered', payload: 'done' })
})

it('reports no sign-off for a supervised step, because nobody supervised it', async () => {
  answers.text = 'done'
  const step = Agentic({ name: 'work', mode: 'supervised', persona: 'Ada', toolPermissions: [] })
  const events = await run(define(step))
  expect(events.filter(({ kind }) => kind === 'evaluator-signoff')).toEqual([])
  expect(events.at(-1)).toEqual({ kind: 'delivered', payload: 'done', notReviewed: true })
})

it('does not call the work of an autonomous agent unreviewed', async () => {
  answers.text = 'done'
  const step = Agentic({ name: 'work', mode: 'autonomous', toolPermissions: [] })
  expect((await run(define(step))).at(-1)).toEqual({ kind: 'delivered', payload: 'done' })
})
