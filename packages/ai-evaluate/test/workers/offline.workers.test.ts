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
