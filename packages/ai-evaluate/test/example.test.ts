/** The example is a public API without sign-in, so a caller must not reach the state of another. */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const evaluate = vi.fn(async () => ({ success: true, value: 2, logs: [], duration: 1 }))

vi.mock('cloudflare:workers', () => ({ WorkerEntrypoint: class {} }))
vi.mock('ai-evaluate', () => ({ evaluate, VERSION: 'test' }))
vi.mock('ai-evaluate/worker', () => ({ OutboundGateway: class {}, SandboxHost: class {} }))

const { default: example } = await import('../example/src/index.js')

const post = (body: object) =>
  example.fetch(
    new Request('https://eval.example.com/', { method: 'POST', body: JSON.stringify(body) }),
    { loader: {} } as never
  )

beforeEach(() => evaluate.mockClear())

describe('the example worker', () => {
  it('evaluates a script', async () => {
    expect((await post({ script: 'return 1 + 1' })).status).toBe(200)
    expect(evaluate).toHaveBeenCalledWith({ script: 'return 1 + 1' }, expect.anything())
  })

  it.each([{ sandboxId: 'someone-else' }, { facet: { class: 'State' } }])(
    'refuses %o from a caller it cannot identify',
    async (option) => {
      const response = await post({ script: 'return 1', ...option })
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({
        error: expect.stringContaining(Object.keys(option)[0]!),
      })
      expect(evaluate).not.toHaveBeenCalled()
    }
  )

  it('does not offer them in its own description', async () => {
    const response = await example.fetch(new Request('https://eval.example.com/'), {} as never)
    expect(await response.text()).not.toMatch(/sandboxId|facet/)
  })
})
