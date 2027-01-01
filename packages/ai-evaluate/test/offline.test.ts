/** The guards of this suite: nothing in it reaches another machine unnoticed. */
import { afterAll, expect, it } from 'vitest'
import { dispose, evaluate } from '../src/node.js'
import { refused } from './support/offline-miniflare.js'

afterAll(() => dispose())

it('refuses and reports a call of a sandbox, also when the sandbox ignores the error', async () => {
  const result = await evaluate({
    script: `await fetch('https://other.example/path?key=secret').catch(() => {}); return 'ignored'`,
  })
  expect(result.value).toBe('ignored')
  expect(refused.splice(0)).toEqual([
    "This suite is offline, but a Worker called fetch('https://other.example/path').",
  ])
})

it('refuses and reports what the local host asks of esm.sh', async () => {
  const result = await evaluate({
    script: "import n from 'is-number'; return n",
    dependencies: { 'is-number': '7.0.0' },
  })
  expect(result.success).toBe(false)
  expect(refused.splice(0)).toEqual([
    "This suite is offline, but a Worker called fetch('https://esm.sh/is-number@7.0.0').",
  ])
})
