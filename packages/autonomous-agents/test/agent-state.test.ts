/** What an agent keeps and tells the model, with a stub in place of the model. */
import { expect, it, vi } from 'vitest'
import type * as Generate from 'ai-functions/generate'
import { generateObject } from 'ai-functions/generate'
import { Agent, createGoal, Role } from '../src/index.js'

vi.mock('ai-functions/generate', async (original) => ({
  ...(await original<typeof Generate>()),
  generateObject: vi.fn(),
}))

const agentThatHears = (object: unknown) => {
  vi.mocked(generateObject)
    .mockReset()
    .mockResolvedValue({ object } as never)
  return Agent({
    name: 'SalesBot',
    role: Role({ name: 'Sales', description: 'Sells', skills: ['negotiation'] }),
    mode: 'supervised',
    goals: [createGoal({ id: 'g1', description: 'Close 10 new deals', target: 10 })],
  })
}

it('is busy during a task, idle after it, and keeps the task in its history', async () => {
  const agent = agentThatHears({ result: 'Done', reasoning: 'Easy', needsApproval: false })
  expect(agent.status).toBe('idle')
  const task = agent.do('Call the customer')
  expect(agent.status).toBe('thinking')
  expect(await task).toBe('Done')
  expect(agent.status).toBe('idle')
  expect(agent.getHistory()).toMatchObject([
    { type: 'task', action: 'Call the customer', output: 'Done' },
  ])
})

it('tells the model its goals, and keeps a question in its history', async () => {
  const agent = agentThatHears({ answer: 'Deals', reasoning: 'My goal' })
  expect(await agent.ask('What is your goal?')).toBe('Deals')
  expect(vi.mocked(generateObject).mock.calls[0]![0].system).toContain('Close 10 new deals')
  expect(agent.getHistory()).toMatchObject([{ type: 'question', output: 'Deals' }])
})
