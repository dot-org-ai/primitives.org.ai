/** The example is a public API without sign-in, so a caller must not reach the state of another. */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const evaluate = vi.fn(async () => ({ success: true, value: 2, logs: [], duration: 1 }))

vi.mock('cloudflare:workers', () => ({ WorkerEntrypoint: class {} }))
vi.mock('ai-evaluate', async (original) => ({ ...(await original<object>()), evaluate }))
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
    expect(evaluate).toHaveBeenCalledWith(
      { script: 'return 1 + 1', fetch: false },
      expect.anything()
    )
  })

  it('passes on every option it offers', async () => {
    const options = {
      module: 'export const a = 1',
      tests: 'it("works", () => {})',
      modules: { 'b.js': 'export const b = 2' },
      dependencies: { lodash: '4.17.21' },
      jsx: { factory: 'h' },
      env: { TOKEN: 'mine' },
      timeout: 1000,
      limits: { cpuMs: 50 },
      compatibilityDate: '2026-01-01',
      compatibilityFlags: ['nodejs_compat'],
    }
    expect((await post({ code: 'return a', ...options })).status).toBe(200)
    expect(evaluate).toHaveBeenCalledWith(
      { script: 'return a', ...options, fetch: false },
      expect.anything()
    )
  })

  it.each([
    { sandboxId: 'someone-else' },
    { facet: { class: 'State' } },
    { isolation: 'cached' },
    { fetch: true },
    { fetch: ['example.com'] },
    { sdk: { rpcUrl: 'https://example.com' } },
    { imports: ['https://example.com/x.js'] },
    { bundler: false },
    { constructor: 1 },
    { anOptionAddedLater: true },
    { timeout: 60_000 },
    { limits: { cpuMs: 300_000 } },
    { limits: { subRequests: 1000 } },
    { compatibilityFlags: ['global_fetch_private_origin'] },
  ])('refuses %o from a caller it cannot identify', async (option) => {
    const response = await post({ script: 'return 1', ...option })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: expect.stringContaining(Object.keys(option)[0]!),
    })
    expect(evaluate).not.toHaveBeenCalled()
  })

  it('refuses a body that is not an object', async () => {
    expect((await post(['return 1'])).status).toBe(400)
    expect(evaluate).not.toHaveBeenCalled()
  })

  it('runs GET scripts without network access, with npm packages only', async () => {
    const get = (query: string) =>
      example.fetch(new Request(`https://eval.example.com/?script=1&${query}`), {} as never)

    expect((await get('imports=lodash,dayjs@1.11.10')).status).toBe(200)
    expect(evaluate).toHaveBeenCalledWith(expect.objectContaining({ fetch: false }), {})
    evaluate.mockClear()
    expect((await get('imports=lodash,https://example.com/x.js')).status).toBe(400)
    expect((await get('imports=is-number@7.0.0/evil.js%3Fraw')).status).toBe(400)
    expect(evaluate).not.toHaveBeenCalled()
  })

  it('does not offer them in its own description', async () => {
    const response = await example.fetch(new Request('https://eval.example.com/'), {} as never)
    expect(await response.text()).not.toMatch(/sandboxId|facet|isolation|cached|"fetch/)
  })
})
