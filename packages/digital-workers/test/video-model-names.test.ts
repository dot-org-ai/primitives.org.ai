import { afterEach, expect, it, vi } from 'vitest'
import { video } from '../src/video.js'

afterEach(() => vi.unstubAllGlobals())

it('video() sends nothing for a name that is not one of a model', async () => {
  const fetchMock = vi.fn(async () => Response.json({ url: 'https://result.test/1' }))
  vi.stubGlobal('fetch', fetchMock)
  const ask = (model: string) =>
    video('A tree', { model: model as never, gatewayUrl: 'https://video.test/v1' })
  const noText = { trim: () => 'x', toString: () => 'x' } as never
  for (const model of ['..', 'x/./y', 'x/../y', 'x\\y', 'x?y', 'x#y', 'x%2Fy', 'x/\n/y', noText]) {
    expect(await ask(model)).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('is not the name of a model'),
    })
  }
  expect(fetchMock).not.toHaveBeenCalled()
  for (const model of ['runway-gen3', 'google/veo-3.1:fast']) {
    expect(await ask(model)).toMatchObject({ status: 'completed' })
  }
})
