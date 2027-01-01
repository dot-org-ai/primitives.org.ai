/** An agentic function tells the model what each tool needs. */
import { expect, it, vi } from 'vitest'
import { generateObject } from '../src/generate.js'
import { defineFunction } from '../src/index.js'

vi.mock('../src/generate.js', async (original) => ({
  ...(await original<object>()),
  generateObject: vi.fn(async () => ({
    object: { toolCall: { name: 'done' }, finalResult: 'ok' },
  })),
}))

it('lists the tools with their arguments', async () => {
  const parameters = { type: 'object', properties: { city: { type: 'string' } } }
  const weather = defineFunction({
    type: 'agentic',
    name: 'weather',
    args: {},
    instructions: 'Find it',
    tools: [{ name: 'geo.weather', description: 'The weather.', parameters, handler: () => 1 }],
  })
  expect(await weather.call({})).toBe('ok')
  expect(vi.mocked(generateObject).mock.calls[0]![0].system).toContain(
    `- geo.weather: The weather. Arguments: ${JSON.stringify(parameters)}`
  )
})
