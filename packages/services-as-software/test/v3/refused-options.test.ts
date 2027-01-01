/** Options that would promise something that `invoke()` and a panel do not do. */
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { Code } from 'digital-tools'
import { EvaluatorPanel, Service, type InvokeOpts } from '../../src/v3/index.js'

const handler = vi.fn(() => 'done')
const service = Service.define({
  $id: 'svc:pay',
  name: 'Pay',
  promise: 'Pay an invoice',
  audience: 'business',
  archetype: 'transactional-workflow',
  schema: { input: z.string(), output: z.string() },
  binding: {
    cascade: [Code({ name: 'pay', handler })],
    toolPermissions: [],
    clarificationPolicy: { enabled: false },
  },
})
const options = {
  idempotencyKey: 'invoice-42',
  budget: { amount: 100n, currency: 'USD' },
  priority: 'low',
}

it.each(Object.entries(options))('invoke() refuses %s, and starts nothing', async (name, value) => {
  expect(() => service.invoke('42', { [name]: value } as InvokeOpts)).toThrow(name)
  await new Promise((resolve) => setTimeout(resolve, 5))
  expect(handler).not.toHaveBeenCalled()
})

it('names the amount in US dollars to add up in place of a budget', () => {
  expect(() => service.invoke('42', { budget: options.budget } as InvokeOpts)).toThrow(
    "Add up `costUsd` of the 'cost-incurred' events"
  )
})

it('invoke() takes such an option without a value', async () => {
  const empty = { idempotencyKey: undefined, budget: undefined, priority: undefined }
  expect(await service.invoke('42', empty as InvokeOpts).result).toBe('done')
})

it('a panel refuses a killThreshold, unless it has no value', async () => {
  const panel = EvaluatorPanel.define({
    $id: 'panel:x',
    personas: [],
    signOffPolicy: 'all-approve',
    iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' },
  })
  await expect(panel.run('x', { killThreshold: 0.5 } as never)).rejects.toThrow('killThreshold')
  expect(await panel.run('x', { killThreshold: undefined } as never)).toMatchObject({ rounds: 1 })
})
