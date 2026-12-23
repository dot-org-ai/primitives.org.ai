/** An autonomous agent tells the model which tools it has. */
import { beforeEach, expect, it, vi } from 'vitest'
import { generateObject } from 'ai-functions/generate'
import { Agent, Role } from '../src/index.js'

vi.mock('ai-functions/generate', async (original) => ({
  ...(await original<object>()),
  generateObject: vi.fn(),
}))
const model = vi.mocked(generateObject)
const role = Role({ name: 'Worker', description: 'Works', skills: [] })

beforeEach(() => {
  model.mockReset()
})

it('lists the tools with their arguments, and calls the one that the model names', async () => {
  const parameters = { type: 'object', properties: { city: { type: 'string' } } }
  const handler = vi.fn(async () => 21)
  const tool = { toolName: 'geo.weather', arguments: '{"city":"Rome"}', type: 'tool' }
  model
    .mockResolvedValueOnce({ object: { thinking: '', action: tool } } as never)
    .mockResolvedValueOnce({
      object: { thinking: '', action: { type: 'done' }, result: 'Warm' },
    } as never)
  const tools = [{ name: 'geo.weather', description: 'The weather.', parameters, handler }]
  const agent = Agent({ name: 'A', role, mode: 'autonomous', tools: tools as never })
  expect(await agent.do('Look')).toBe('Warm')
  expect(model.mock.calls[0]![0].system).toContain(
    `Available tools:\n- geo.weather: The weather. Arguments: ${JSON.stringify(parameters)}`
  )
  expect(handler.mock.calls).toEqual([[{ city: 'Rome' }]])
})

it('says nothing about tools without any', async () => {
  model.mockResolvedValue({
    object: { thinking: '', action: { type: 'done' }, result: 'Done' },
  } as never)
  await Agent({ name: 'A', role, mode: 'autonomous' }).do('Look')
  expect(model.mock.calls[0]![0].system).not.toContain('tools')
})
