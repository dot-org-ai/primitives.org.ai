/**
 * Setup for the workers pool: account for the host-side rejections the
 * outbound gateway produces on purpose.
 *
 * The gateway (src/outbound.ts, bound as the sandbox's `globalOutbound`)
 * rejects a sandbox `fetch()` by throwing from the host's `OutboundGateway`
 * entrypoint - the only way a `Fetcher` makes its caller's `fetch()` reject.
 * workerd records that throw as an uncaught exception of the host worker
 * (the sandbox still receives it as its rejection), and here the host worker
 * is the test worker itself, so Vitest would report every blocked request as
 * an unhandled error and fail the run.
 *
 * Vitest defers to a second `unhandledRejection` listener when one exists.
 * This one accepts exactly the rejections in `EXPECTED` and fails the running test
 * on anything else, which keeps the run at least as strict as the default.
 */
import { afterEach, expect } from 'vitest'
import { refuseNetwork } from '../../../config/testing/refuse-network.js'
import { FACET_DOOR_ERROR, facetChangedError } from '../../src/facets.js'
import { REFUSED_URL } from '../support/offline-worker.js'

// For what the host asks. A sandbox has a `fetch` of its own, which ends in offline-worker.ts.
const runtimeFetch = globalThis.fetch
refuseNetwork(afterEach)
afterEach(async () => {
  const refused = (await (await runtimeFetch(REFUSED_URL)).json()) as string[]
  if (refused.length > 0) throw new Error(refused.join('\n'))
})

/**
 * Rejections that the host raises by design: of the gateway (src/outbound.ts, and workerd's own
 * transport error), and of the door to a facet (src/facets.ts)
 */
const EXPECTED = [
  /^Network access blocked: /,
  /^Network connection lost\.?$/,
  new RegExp(`^${FACET_DOOR_ERROR}$`),
  new RegExp(facetChangedError('State').message),
  // An outboundRpc of a test that refuses
  /^no$/,
]

const unexpected: unknown[] = []

process.on('unhandledRejection', (reason: unknown) => {
  const message = reason instanceof Error ? reason.message : String(reason)
  if (!EXPECTED.some((pattern) => pattern.test(message))) unexpected.push(reason)
})

afterEach(() => {
  const seen = unexpected.splice(0)
  expect(seen, `unhandled rejections: ${seen.map(String).join('; ')}`).toEqual([])
})
