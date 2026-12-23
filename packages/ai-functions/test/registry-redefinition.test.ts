/** A function that is stored again has only what its new definition says */
import { expect, it, vi } from 'vitest'
import { createMemoryProvider, type DigitalObjectsProvider } from 'digital-objects'
import { createDigitalObjectsRegistry } from '../src/digital-objects-registry.js'
import type { DefinedFunction, FunctionDefinition } from '../src/types.js'

const base = { name: 'f', args: {} }
const common = { description: 'Old', returnType: { a: 'A' } }
const cases: Array<[FunctionDefinition, FunctionDefinition]> = [
  [
    { type: 'code', ...base, ...common, code: 'return 1', language: 'python', instructions: 'Old' },
    { type: 'code', ...base, handler: () => 1 },
  ],
  [
    {
      type: 'generative',
      ...base,
      ...common,
      output: 'string',
      system: 'Old',
      promptTemplate: 'Old',
      model: 'old',
      temperature: 0,
    },
    { type: 'generative', ...base, output: 'string' },
  ],
  [
    {
      type: 'agentic',
      ...base,
      ...common,
      instructions: 'Old',
      promptTemplate: 'Old',
      tools: [],
      maxIterations: 3,
      model: 'old',
      stream: false,
    },
    { type: 'agentic', ...base, instructions: 'New' },
  ],
  [
    {
      type: 'human',
      ...base,
      ...common,
      channel: 'web',
      instructions: 'Old',
      promptTemplate: 'Old',
      timeout: 5,
      assignee: 'old',
    },
    { type: 'human', ...base, channel: 'email', instructions: 'New' },
  ],
]

/** As a provider in another process: what it gets and gives went through JSON */
function remote(provider: DigitalObjectsProvider): DigitalObjectsProvider {
  return new Proxy(provider, {
    get(target, key) {
      const value = Reflect.get(target, key, target)
      if (typeof value !== 'function') return value
      const copy = (each: unknown) =>
        each === undefined ? undefined : JSON.parse(JSON.stringify(each))
      return async (...args: unknown[]) => copy(await value.apply(target, args.map(copy)))
    },
  })
}

const stored = (definition: FunctionDefinition) => ({ definition } as DefinedFunction)

it.each(cases)('$type', async (old, renewed) => {
  const provider = remote(createMemoryProvider())
  await (await createDigitalObjectsRegistry({ provider })).setAsync('f', stored(old))
  // After a restart
  const read = async () =>
    (await (await createDigitalObjectsRegistry({ provider })).getAsync('f'))!.definition
  expect(await read()).toEqual(old)

  const registry = await createDigitalObjectsRegistry({ provider })
  await registry.setAsync('f', stored(renewed))
  const { handler: _, ...expected } = renewed as FunctionDefinition & { handler?: unknown }
  expect(await read()).toEqual(expected)

  // And back
  await registry.setAsync('f', stored(old))
  expect(await read()).toEqual(old)
})

it('writes nothing about fields that were never there', async () => {
  const provider = createMemoryProvider()
  const update = vi.spyOn(provider, 'update')
  const registry = await createDigitalObjectsRegistry({ provider })
  const [, renewed] = cases[1]!
  await registry.setAsync('f', stored(renewed))
  await registry.setAsync('f', stored(renewed))
  expect(update.mock.calls[0]![1]).toEqual(renewed)
})
