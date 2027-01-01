/**
 * Host worker for ai-evaluate
 *
 * A minimal Cloudflare Worker whose only job is to run `evaluate()` against
 * its own `loader` (worker_loaders) binding on `POST /evaluate`.
 *
 * This module is the single code path for local and production sandboxing:
 * - Deploy it with wrangler (`"worker_loaders": [{ "binding": "loader" }]`) to get a
 *   hosted sandbox endpoint.
 * - `ai-evaluate/node` loads this same module (and what it imports) into a
 *   Miniflare 5 host worker with a real `loader` binding, so local behaviour
 *   is the behaviour of Dynamic Workers rather than a separate dev template.
 */

import { evaluateWithin } from './evaluate.js'
import { EVALUATE_PATH, START_LIMIT_HEADER } from './shared.js'
import type { EvaluateOptions, EvaluateResult, SandboxEnv } from './types.js'

/**
 * The outbound gateway entrypoint, exported so `evaluate()` can bind it as
 * the sandbox's `globalOutbound` for `fetch: string[]` / `outboundRpc` (a
 * loopback stub via `ctx.exports`, see outbound.ts), and the `SandboxHost`
 * Durable Object that owns the sandbox facets of `facet` / `sandboxId` (see
 * facets.ts; `ai-evaluate/node` configures its namespace on the Miniflare
 * host). A Worker of your own that calls `evaluate()` needs the same exports
 * from its main module.
 */
export { OutboundGateway, SandboxHost } from './worker.js'

/**
 * Handle one host-worker request.
 *
 * `POST /evaluate` with an `EvaluateOptions` JSON body returns the
 * `EvaluateResult` as JSON. Anything else is 404. The header `START_LIMIT_HEADER`
 * limits the work before the script. A script does not start any more once the runtime
 * has aborted `request.signal`. For a caller that disconnects, Cloudflare does so with the
 * compatibility flag `enable_request_signal`; local workerd did not when we tried.
 *
 * Besides `OutboundGateway` and `SandboxHost` only the default export leaves
 * this module: workerd requires every named export of a main module to be a
 * handler.
 */
async function handleRequest(request: Request, env: SandboxEnv): Promise<Response> {
  const url = new URL(request.url)
  if (request.method !== 'POST' || url.pathname !== EVALUATE_PATH) {
    return new Response('Not Found', { status: 404 })
  }

  let options: EvaluateOptions
  try {
    options = (await request.json()) as EvaluateOptions
  } catch (error) {
    const result: EvaluateResult = {
      success: false,
      logs: [],
      error: `Invalid evaluate request body: ${
        error instanceof Error ? error.message : String(error)
      }`,
      duration: 0,
    }
    return Response.json(result, { status: 400 })
  }

  const limitMs = Number(request.headers.get(START_LIMIT_HEADER))
  return Response.json(
    await evaluateWithin(options, env, {
      caller: request.signal,
      ...(limitMs > 0 && Number.isFinite(limitMs) && { limitMs }),
    })
  )
}

export default {
  fetch: handleRequest,
}
