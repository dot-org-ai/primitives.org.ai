/** The second line of defence of video(), so the check of the name is off. */
import { afterEach, expect, it, vi } from 'vitest'
import { video } from '../src/video.js'

vi.mock('language-models/addresses', async (original) => ({
  ...(await original<object>()),
  checkModelName: (name: string) => name,
}))

afterEach(() => vi.unstubAllGlobals())

it('video() sends nothing to an address outside of the gateway', async () => {
  const send = vi.fn(async () => Response.json({ url: 'https://result.test/1' }))
  vi.stubGlobal('fetch', send)
  const ask = (model: string) =>
    video('A tree', { model: model as never, gatewayUrl: 'https://video.test/v1' })
  const error = expect.stringContaining('is not under the base URL')
  expect(await ask('../x')).toMatchObject({ status: 'failed', error })
  expect(send).not.toHaveBeenCalled()
  expect(await ask('x')).toMatchObject({ status: 'completed' })
})
