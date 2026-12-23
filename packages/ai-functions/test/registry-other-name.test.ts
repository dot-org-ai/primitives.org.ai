/** set() can give a function another name than its definition has. It is found under that, also later. */
import { beforeEach, expect, it } from 'vitest'
import { createMemoryProvider, type DigitalObjectsProvider } from 'digital-objects'
import { createDigitalObjectsRegistry, FUNCTION_NOUNS } from '../src/digital-objects-registry.js'
import type { DefinedFunction, FunctionDefinition } from '../src/types.js'

const refund: FunctionDefinition = { type: 'code', name: 'refund', args: {}, code: 'return 1' }
const fn = (definition: FunctionDefinition) => ({ definition } as DefinedFunction)

let provider: DigitalObjectsProvider
beforeEach(() => void (provider = createMemoryProvider()))
/** After a restart */
const restarted = () => createDigitalObjectsRegistry({ provider })
const read = async (name: string) => (await (await restarted()).getAsync(name))?.definition
const records = () => provider.find<{ name: string }>(FUNCTION_NOUNS.CODE, {})

it('is found under the name that set() got, with its own name in the definition', async () => {
  await (await restarted()).setAsync('billing.refund', fn(refund))
  expect(await read('billing.refund')).toEqual(refund)
  expect(await read('refund')).toBeUndefined()

  const registry = await restarted()
  expect(await registry.hasAsync('billing.refund')).toBe(true)
  expect(await registry.listAsync()).toEqual(['billing.refund'])
  expect((await registry.getAsync('billing.refund'))!.asTool().name).toBe('refund')
  await registry.trackCall('billing.refund', { n: 1 })
  expect(await registry.getCallHistory('billing.refund')).toHaveLength(1)
  expect(await registry.deleteAsync('billing.refund')).toBe(true)
  expect(await records()).toEqual([])
})

it('has one record, however often and as whatever it is stored', async () => {
  const human: FunctionDefinition = {
    type: 'human',
    name: 'askRefund',
    args: {},
    channel: 'web',
    instructions: 'Approve',
  }
  for (const each of [refund, refund, { ...refund, name: 'refund2' }, human, refund]) {
    await (await restarted()).setAsync('pay', fn(each))
    expect(await read('pay')).toEqual(each)
  }
  expect(await records()).toHaveLength(1)
  expect(await provider.find(FUNCTION_NOUNS.HUMAN, {})).toEqual([])

  // Its own name again
  await (await restarted()).setAsync('pay', fn({ ...refund, name: 'pay' }))
  expect(await read('pay')).toEqual({ ...refund, name: 'pay' })
})

it('keeps two functions with the same name in their definitions apart', async () => {
  const registry = await restarted()
  await registry.setAsync('a', fn({ ...refund, code: 'return "a"' }))
  await registry.setAsync('refund', fn(refund))
  await registry.setAsync('b', fn({ ...refund, code: 'return "b"' }))
  expect(await read('a')).toMatchObject({ name: 'refund', code: 'return "a"' })
  expect(await read('b')).toMatchObject({ name: 'refund', code: 'return "b"' })
  expect(await read('refund')).toEqual(refund)
  expect((await (await restarted()).listAsync()).sort()).toEqual(['a', 'b', 'refund'])
})

it('reads a record of an older version under the name of its definition', async () => {
  await provider.create(FUNCTION_NOUNS.CODE, { ...refund, fetch: 'default' })
  expect(await read('refund')).toEqual(refund)
  await (await restarted()).setAsync('refund', fn({ ...refund, code: 'return 2' }))
  expect(await records()).toHaveLength(1)
  expect(await read('refund')).toEqual({ ...refund, code: 'return 2' })
})
