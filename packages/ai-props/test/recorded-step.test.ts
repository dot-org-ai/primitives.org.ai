import { expect, it } from 'vitest'
import { CascadeExecutor, createCascadeContext, recordStep } from '../src/cascade.js'

it('recordStep() keeps who does the step and what they do', () => {
  const context = createCascadeContext({ name: 'c' })
  recordStep(context, 'code', { actor: 'alice', action: 'approve' }).complete()
  expect(context.steps[0]).toMatchObject({
    tier: 'code',
    status: 'completed',
    actor: 'alice',
    action: 'approve',
  })
})

it('a cascade records them for each tier', async () => {
  const executor = new CascadeExecutor<string, string>({
    actor: 'bob',
    tiers: { code: { name: 'code', execute: async (input) => input } },
  })
  const { context } = await executor.execute('x')
  expect(context.steps).toMatchObject([{ actor: 'bob', action: 'execute-code' }])
})
