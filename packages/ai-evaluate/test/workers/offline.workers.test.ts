/** The guard of this suite: nothing in it reaches another machine unnoticed. */
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { env } from 'cloudflare:test'
import { expect, it } from 'vitest'
import { evaluate } from '../../src/evaluate.js'
import { REFUSED_URL } from '../support/offline-worker.js'

it('refuses and reports a call of a sandbox, also when the sandbox ignores the error', async () => {
  const result = await evaluate(
    {
      script: `await fetch('https://other.example/path?key=secret').catch(() => {}); return 'ignored'`,
    },
    env
  )
  expect(result.value).toBe('ignored')
  expect(await (await fetch(REFUSED_URL)).json()).toEqual([
    "This suite is offline, but a Worker called fetch('https://other.example/path').",
  ])
})

// workerd 1.20260815.1, the one of the pool, ends with a segmentation fault here
it('refuses a connect() of a sandbox, and the runtime goes on', async () => {
  const script = `
    const { connect } = await import('cloudflare:sockets')
    return connect('other.example:443').opened.then(() => 'opened', (error) => error.message)`
  for (let i = 0; i < 2; i++) {
    expect((await evaluate({ script }, env)).value).toMatch(/cannot connect/)
  }
})
