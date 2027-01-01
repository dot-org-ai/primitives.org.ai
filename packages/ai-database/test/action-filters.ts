import { expect } from 'vitest'
import type { DBProviderSVO } from '../src/db-provider-port.js'

/** What queryActions() of every provider must do with a status or a role */
export async function filtersActions(
  provider: Pick<DBProviderSVO, 'recordAction' | 'queryActions'>
) {
  await provider.recordAction({ verb: 'send', status: 'pending', roles: { recipient: '5' } })
  await provider.recordAction({ verb: 'send', status: 'completed', subject: '5' })
  const count = async (query: object) => (await provider.queryActions(query as never)).length

  expect(await count({ status: 'pending' })).toBe(1)
  expect(await count({ status: ['pending', 'completed'] })).toBe(2)
  expect(await count({ status: 'done' })).toBe(1)
  expect(await count({ status: [] })).toBe(0)
  for (const status of ['', 'nonsense', null, ['pending', ''], ['nonsense']]) {
    await expect(count({ status })).rejects.toThrow('Unknown Action status')
  }

  expect(await count({ role: { recipient: '5' } })).toBe(1)
  expect(await count({ role: { subject: '5' } })).toBe(1)
  expect(await count({ role: {} })).toBe(2)
  for (const value of [5, null, undefined, ['5'], {}]) {
    expect(await count({ role: { recipient: value } })).toBe(0)
    expect(await count({ role: { subject: value } })).toBe(0)
  }
}
