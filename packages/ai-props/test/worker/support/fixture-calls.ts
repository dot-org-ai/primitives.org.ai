/** Reads what the fixture gateway was asked, from inside a Worker test. */

import type { FixtureCall } from './fixture-gateway.js'

const CALLS_URL = 'http://models.localhost/calls'

/** Forget earlier calls. Call this before the code under test. */
export async function clearFixtureCalls(): Promise<void> {
  await (await fetch(CALLS_URL, { method: 'DELETE' })).text()
}

/** Requests that reached the model since the last clear, oldest first */
export async function fixtureCalls(): Promise<FixtureCall[]> {
  return (await fetch(CALLS_URL)).json()
}
