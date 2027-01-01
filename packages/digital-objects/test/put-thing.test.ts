import { describe, expect, it } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import { putThing } from '../src/put-thing.js'
import { importJSONL } from '../src/r2-persistence.js'
import type { DigitalObjectsProvider } from '../src/types.js'
import { replacesSafely } from './replacing.suite.js'

const refuse = (data: unknown) => {
  if (JSON.stringify(data)?.includes('poison')) throw new Error('poisoned')
}

class Refusing extends MemoryProvider {
  override async create(...args: Parameters<MemoryProvider['create']>) {
    refuse(args[1])
    return super.create(...args) as never
  }
  override async put(...args: Parameters<MemoryProvider['put']>) {
    refuse(args[1])
    return super.put(...args) as never
  }
}

/** A provider from before put() */
const withoutPut = (): DigitalObjectsProvider => Object.assign(new Refusing(), { put: undefined })

describe('the memory provider', () => replacesSafely(() => (work) => work(new Refusing())))

describe('a provider without put()', () => {
  replacesSafely(() => (work) => work(withoutPut()), false)

  it('reports when the old thing cannot be put back either', async () => {
    const things = withoutPut()
    await things.create('Post', { title: 'old' }, 'one')
    things.create = async (_noun, data) => {
      throw new Error(`refused ${JSON.stringify(data)}`)
    }
    const error = await putThing(things, 'Post', { title: 'new' }, 'one').catch((e) => e)
    expect(error).toBeInstanceOf(AggregateError)
    expect(error.message).toContain('one')
    expect(error.errors.map(String)).toEqual([
      'Error: refused {"title":"new"}',
      'Error: refused {"title":"old"}',
    ])
  })

  it('does not claim that the old thing is there if only the reply of create() was lost', async () => {
    const things = withoutPut()
    await things.create('Post', { title: 'old' }, 'one')
    const create = things.create.bind(things)
    things.create = async (...args) => {
      await create(...args)
      throw new Error('lost reply')
    }
    const error = await putThing(things, 'Post', { title: 'new' }, 'one').catch((e) => e)
    expect((await things.get('one'))?.data).toEqual({ title: 'new' })
    expect(error.message).toContain('may be missing, or hold either the old or the new data')
  })
})

it('still gives an imported thing without an id a new one', async () => {
  const things = new MemoryProvider()
  await importJSONL(things, JSON.stringify({ type: 'thing', data: { noun: 'Post', data: {} } }))
  expect((await things.list('Post'))[0]?.id).toMatch(/^[\w-]{36}$/)
})
