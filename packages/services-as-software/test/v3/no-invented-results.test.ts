/** An invocation reports only what happened. */
import { expect, it } from 'vitest'
import { z } from 'zod'
import { Code, type FunctionRef } from 'digital-tools'
import { Service, type InvocationEvent } from '../../src/v3/index.js'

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
