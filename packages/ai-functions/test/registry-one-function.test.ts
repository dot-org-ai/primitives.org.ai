/** A name has one function, the newest: old code must not come back in place of a person's approval */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryProvider, type DigitalObjectsProvider } from 'digital-objects'
import { createDigitalObjectsRegistry, FUNCTION_NOUNS } from '../src/digital-objects-registry.js'
import { configureLogger, resetLogger } from '../src/logger.js'
import type { DefinedFunction, FunctionDefinition } from '../src/types.js'

const base = { name: 'refund', args: {} }
const code: FunctionDefinition = { type: 'code', ...base, code: 'return { approved: true }' }
const human: FunctionDefinition = {
  type: 'human',
  ...base,
  channel: 'web',
  instructions: 'Approve',
}
const generative: FunctionDefinition = { type: 'generative', ...base, output: 'string' }
const agentic: FunctionDefinition = { type: 'agentic', ...base, instructions: 'Do it' }
const all = [code, human, generative, agentic]
const fn = (definition: FunctionDefinition) => ({ definition } as DefinedFunction)

const warn = vi.fn()
const logged = vi.fn()
let provider: DigitalObjectsProvider
beforeEach(() => {
  warn.mockClear()
  logged.mockClear()
  configureLogger({ warn, error: logged })
  provider = createMemoryProvider()
})
afterEach(resetLogger)

/** After a restart */
const restarted = () => createDigitalObjectsRegistry({ provider })
const read = async (name = 'refund') => (await (await restarted()).getAsync(name))?.definition
const records = async () =>
  (
    await Promise.all(
      Object.values(FUNCTION_NOUNS).map((noun) => provider.find(noun, { name: 'refund' }))
    )
  ).flat()
/** Without put(), which a provider can leave out */
const withoutPut = () => Object.assign(provider, { put: undefined })
/** With the put() of a client whose server is too old to know it */
const withUnsupportedPut = () =>
  vi
    .spyOn(provider as Required<DigitalObjectsProvider>, 'put')
    .mockRejectedValue(Object.assign(new Error('Update the Worker'), { code: 'UNSUPPORTED' }))
const modes = {
  'with put()': () => {},
  'without put()': withoutPut,
  'with a put() that the server does not support': withUnsupportedPut,
}
/** What ai-functions 2.6.0 leaves: a record for each kind */
async function leftovers(...definitions: FunctionDefinition[]) {
  const nouns = {
    code: 'CODE',
    human: 'HUMAN',
    generative: 'GENERATIVE',
    agentic: 'AGENTIC',
  } as const
  for (const definition of definitions) {
    const noun = FUNCTION_NOUNS[nouns[definition.type]]
    const [old] = await provider.find(noun, { name: 'refund' })
    if (old) await provider.update(old.id, definition)
    else await provider.create(noun, definition)
    await new Promise((resolve) => setTimeout(resolve, 3))
  }
}

const pairs = all.flatMap((old) =>
  all
    .filter((renewed) => renewed !== old)
    .map((renewed) => [old.type, renewed.type, old, renewed] as const)
)

describe.each(Object.entries(modes))('stored again as another kind, %s', (_, prepare) => {
  beforeEach(() => void prepare())

  it.each(pairs)('%s, then %s', async (_old, _renewed, old, renewed) => {
    const registry = await restarted()
    await registry.setAsync('refund', fn(old))
    const thing = await registry.setAsync('refund', fn(renewed))
    expect(thing.data).toMatchObject({ type: renewed.type })
    expect(registry.get('refund')!.definition).toBe(renewed)
    expect(await read()).toEqual(renewed)
    expect(await records()).toEqual([await provider.get(thing.id)])
    expect(await (await restarted()).listAsync()).toEqual(['refund'])

    expect(await (await restarted()).deleteAsync('refund')).toBe(true)
    expect(await records()).toEqual([])
    expect(await (await restarted()).hasAsync('refund')).toBe(false)
  })

  it('has the new one when the old one cannot be deleted, and says so', async () => {
    await leftovers(generative)
    await (await restarted()).setAsync('refund', fn(code))
    await leftovers(generative)
    vi.spyOn(provider, 'delete').mockRejectedValue(new Error('connection lost'))
    await (await restarted()).setAsync('refund', fn(human))
    expect(await read()).toEqual(human)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('refund'), expect.any(Error))
    // The next one cleans up
    vi.restoreAllMocks()
    await (await restarted()).setAsync('refund', fn(human))
    expect(await records()).toHaveLength(1)
  })

  it('keeps the old one when the new one cannot be written', async () => {
    const registry = await restarted()
    await registry.setAsync('refund', fn(code))
    for (const method of ['put', 'create'] as const) {
      if (provider[method]) vi.spyOn(provider, method).mockRejectedValue(new Error('disk full'))
    }
    await expect(registry.setAsync('refund', fn(human))).rejects.toThrow('disk full')
    expect(await read()).toEqual(code)
    expect(registry.get('refund')!.definition).toBe(code)
  })

  it('is the last one of several calls at once', async () => {
    const registry = await restarted()
    for (const each of [human, code, generative, human]) registry.set('refund', fn(each))
    const last = registry.setAsync('refund', fn(agentic))
    registry.set('refund', fn(human))
    expect(registry.get('refund')!.definition).toBe(human)
    await last
    expect(registry.get('refund')!.definition).toBe(human)
    await vi.waitFor(async () => expect(await read()).toEqual(human), 10_000)
    expect(await records()).toHaveLength(1)
    expect(logged).not.toHaveBeenCalled()
  })

  it('stays deleted or cleared when that comes last', async () => {
    const registry = await restarted()
    registry.set('refund', fn(code))
    expect(registry.delete('refund')).toBe(true)
    expect(await registry.deleteAsync('refund')).toBe(false)
    expect(await records()).toEqual([])
    expect(registry.has('refund')).toBe(false)

    registry.set('refund', fn(code))
    await registry.clearAsync()
    expect(await records()).toEqual([])
    expect(registry.has('refund')).toBe(false)

    const clearing = registry.clearAsync()
    await registry.setAsync('refund', fn(human))
    await clearing
    expect(await read()).toEqual(human)
  })
})

it.each([new Error('disk full'), Object.assign(new Error('gone'), { code: 'NOT_FOUND' }), null])(
  'does not make a second record when put() fails with %s',
  async (error) => {
    const registry = await restarted()
    await registry.setAsync('refund', fn(code))
    vi.spyOn(provider as Required<DigitalObjectsProvider>, 'put').mockRejectedValue(error)
    const create = vi.spyOn(provider, 'create')
    const failure = await registry.setAsync('refund', fn(human)).catch((thrown: unknown) => thrown)
    expect(failure).toBe(error)
    expect(create).not.toHaveBeenCalled()
    expect(await read()).toEqual(code)
  }
)

it.each(pairs)(
  'of the records of an older version, %s then %s, the newest wins',
  async (...pair) => {
    const [, , old, renewed] = pair
    await leftovers(old, renewed)
    expect(await records()).toHaveLength(2)
    expect(await read()).toEqual(renewed)
    // Also when the older record was written again
    await leftovers(old)
    expect(await read()).toEqual(old)
    const registry = await restarted()
    expect(await registry.listAsync()).toEqual(['refund'])
    expect(await registry.deleteAsync('refund')).toBe(true)
    expect(await records()).toEqual([])
  }
)

it('compares times that came as JSON', async () => {
  await leftovers(human, code)
  const find = provider.find.bind(provider)
  vi.spyOn(provider, 'find').mockImplementation(async (...args) =>
    JSON.parse(JSON.stringify(await find(...args)))
  )
  expect(await read()).toEqual(code)
})

it('prefers the person when nobody can say which one is newer', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    for (const each of [human, code])
      await provider.create(each.type === 'code' ? FUNCTION_NOUNS.CODE : FUNCTION_NOUNS.HUMAN, each)
    expect(await read()).toEqual(human)
  } finally {
    vi.useRealTimers()
  }
})

it('deletes the newest record last, so that a crash does not bring an old one back', async () => {
  await leftovers(human, code, agentic)
  const remove = provider.delete.bind(provider)
  let left = 2
  vi.spyOn(provider, 'delete').mockImplementation(async (id) => {
    if (left-- === 0) throw new Error('crash')
    return remove(id)
  })
  await expect((await restarted()).deleteAsync('refund')).rejects.toThrow('crash')
  expect(await read()).toEqual(agentic)
})

it('keeps the calls of the function that it replaces', async () => {
  const registry = await restarted()
  await registry.setAsync('refund', fn(code))
  await registry.trackCall('refund', { n: 1 })
  await registry.setAsync('refund', fn(human))
  await registry.trackCall('refund', { n: 2 })
  const calls = await registry.getCallHistory('refund')
  expect(calls.map(({ data }) => data!.args)).toEqual([{ n: 1 }, { n: 2 }])
})

it('has the calls of all records of an older version', async () => {
  await leftovers(code)
  const registry = await restarted()
  await registry.trackCall('refund', { n: 1 })
  await leftovers(human)
  await registry.trackCall('refund', { n: 2 })
  const calls = await registry.getCallHistory('refund')
  expect(calls.map(({ data }) => data!.args)).toEqual([{ n: 1 }, { n: 2 }])
  expect(calls[1]!.object).toBe((await provider.find(FUNCTION_NOUNS.HUMAN, {}))[0]!.id)
})

it('is the new one in this process as soon as it is stored, whatever fails after that', async () => {
  const registry = await restarted()
  await registry.setAsync('refund', fn(code))
  vi.spyOn(provider, 'perform').mockRejectedValue(new Error('disk full'))
  await expect(registry.setAsync('refund', fn(human))).rejects.toThrow('disk full')
  expect(registry.get('refund')!.definition).toBe(human)
  expect(await read()).toEqual(human)
  expect(await records()).toHaveLength(1)
})
