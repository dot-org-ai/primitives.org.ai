import { afterEach, expect, it, vi } from 'vitest'
import { emitAction } from '../../src/v3/service/emit-action.js'

afterEach(() => vi.restoreAllMocks())

it('prints why an action was not logged, without the request in the error', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const failure = Object.assign(new Error('offline'), {
    config: { headers: { Authorization: 'Bearer made-up-key' } },
  })
  const repo = { db: { actions: { create: () => Promise.reject(failure) } } }
  const action = { actor: 'ann', action: 'publish', object: 'service' }
  expect(await emitAction(repo as never, action)).toBeUndefined()
  expect(warn).toHaveBeenCalledOnce()
  const [message, error] = warn.mock.calls[0]!
  expect(message).toContain('publish')
  expect(error).toMatchObject({ message: 'offline' })
  expect(error).not.toHaveProperty('config')
})
