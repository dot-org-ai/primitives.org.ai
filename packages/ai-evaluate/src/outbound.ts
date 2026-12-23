/**
 * Outbound gateway: the network policy of a sandboxed worker, enforced by the
 * runtime rather than by code inside the isolate.
 *
 * A loaded worker's `globalOutbound` is the `Fetcher` every global `fetch()`
 * in it goes through. For `fetch: false | null` it is `null` (no outbound at
 * all). For a domain allowlist, or an `outboundRpc` interceptor, it is a stub
 * of the host worker's `OutboundGateway` entrypoint (see `./worker.ts`),
 * created through the host's loopback bindings (`ctx.exports`) with the policy
 * in `props`. The sandbox cannot reach past it: there is no `__originalFetch__`
 * in module scope, no reassigned `globalThis.fetch`, nothing to unpatch.
 *
 * This module is the pure part - the policy (`createOutboundGateway`), the
 * decision of when a gateway is needed (`outboundPolicy`) and the loopback
 * lookup - and imports nothing Workers-specific, so `evaluate()` and the Node
 * host can import it. The `WorkerEntrypoint` class lives in `./worker.ts`.
 *
 * workerd will not accept an entrypoint of a dynamically loaded worker as
 * another worker's `globalOutbound` ("the system does not know how to reload
 * this Worker from scratch"), which is why the gateway is an entrypoint of the
 * host worker itself, and why the host's main module must export it.
 */

import type { EvaluateOptions } from './types.js'
import { sendForSdk, type SdkCredential } from './sdk-credential.js'
import { isDomainAllowed } from './shared.js'
import { loopbackExport } from './loopback.js'
import { INVALID_FETCH_ERROR, isFetchConfig, ValidationError } from './validation.js'

/**
 * Name of the entrypoint the host worker's main module must export for
 * `fetch: string[]`, `outboundRpc` and the tokens of `sdk` to work: `ctx.exports.OutboundGateway`.
 */
export const OUTBOUND_GATEWAY_EXPORT = 'OutboundGateway'

/**
 * The json module that carries the outbound policy into the content-addressed
 * `WorkerCode` spec (as `package.json` does for dependencies): the same code
 * under two allowlists is two workers, and a `'cached'` isolate is never
 * reused under a policy other than the one it was loaded with.
 */
export const OUTBOUND_JSON_MODULE = 'outbound.json'

/**
 * Error reported when a policy needs the gateway and the host worker does not
 * export it (or runs on a compatibility date without `ctx.exports`).
 */
export const OUTBOUND_GATEWAY_UNAVAILABLE_ERROR =
  'fetch allowlist, outboundRpc and the tokens in sdk need the OutboundGateway entrypoint of the host worker: ' +
  "add `export { OutboundGateway } from 'ai-evaluate/worker'` to the main module of the Worker " +
  'that calls evaluate() (compatibility date 2025-11-17 or later, for ctx.exports); ' +
  'the local host of ai-evaluate/node exports it already'

/**
 * Error the gateway throws when its `props` name an `outboundRpc` interceptor
 * that this isolate does not hold. The interceptor is a host-side function and
 * cannot cross an isolate boundary, so a request that would need it fails
 * closed instead of going to the network.
 */
export const INTERCEPTOR_UNAVAILABLE_ERROR =
  'Network access blocked: the outboundRpc interceptor for this sandbox is not available in ' +
  'the isolate serving its outbound gateway'

/** The same error for the request of a facet, which can also come after its evaluation */
export const FACET_INTERCEPTOR_UNAVAILABLE_ERROR =
  'Network access blocked: the outboundRpc of this facet is not available. The evaluation that set ' +
  'it may be over, or the facet runs in another isolate than evaluate()'

/**
 * Error `validateOptions` reports for `outboundRpc` with `isolation:
 * 'cached'`. The interceptor is a host function registered per evaluation
 * under a fresh id (`registerInterceptor`), and that id goes into the
 * `outbound.json` module so the gateway of an isolate can never serve a
 * released interceptor: the content-addressed id therefore differs on every
 * call, and `'cached'` could only ever mean one unique worker per call - the
 * cost it exists to avoid - with the isolate's module scope never shared.
 * Rather than that silently, the combination is rejected.
 */
export const OUTBOUND_RPC_CACHED_ERROR =
  "outboundRpc cannot be combined with isolation: 'cached': the interceptor is registered per " +
  'evaluation, so no two evaluations could share a cached isolate; use the default ' +
  "isolation ('fresh'), or a fetch allowlist without outboundRpc, which is content-addressed"

/**
 * A host-side interceptor for the sandbox's outbound requests
 * (`EvaluateOptions.outboundRpc`): it is asked first, for every request; a
 * `Response` answers the request, `null` declines it (the allowlist then
 * decides, and the request goes to the network if allowed).
 */
export type OutboundInterceptor = (
  url: string,
  request: Request
) => Promise<Response | null> | Response | null

/**
 * What the gateway entrypoint receives as `ctx.props`: structured-cloneable
 * only (a loopback stub's `props` are cloned, never serialized for RPC).
 */
export interface OutboundGatewayProps {
  /** Allowed hosts (wildcards: `*.example.com`); `null` for no host restriction */
  allowlist: string[] | null
  /** Registry id of the host-side `outboundRpc` interceptor, when one is set */
  interceptor?: string
  /** Instead of `interceptor`, for a facet: the ID of `facetInterceptorId` */
  facet?: string
  /** `fetch: false`: only the interceptor can answer */
  off?: true
  /** The token of `sdk`: the gateway then takes only requests of the SDK, and adds it */
  credential?: SdkCredential
}

/**
 * The gateway as a `Fetcher`-shaped object: what the `OutboundGateway`
 * entrypoint delegates to, and what tests exercise without a runtime.
 */
export interface OutboundGateway {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>
}

/** The error a request to a host outside the allowlist fails with */
export function blockedHostError(url: string): Error {
  let host = url
  try {
    host = new URL(url).hostname
  } catch {
    // Not a URL: report it as given
  }
  return new Error(`Network access blocked: domain not in allowlist. Attempted: ${host}`)
}

/**
 * Create the outbound policy for one sandbox.
 *
 * `fetch(request)` asks `outboundRpc` first when there is one (a `Response`
 * answers the request), then checks the host against `allowlist` with
 * `isDomainAllowed` - `null` means no restriction - and forwards allowed
 * requests to `upstream` (the host worker's own `fetch` by default). A
 * blocked request rejects with `blockedHostError`, so the sandbox's `fetch()`
 * throws rather than receiving a response. The default `upstream` forwards
 * with `redirect: 'manual'`, so a redirect is followed by the sandbox (through
 * the gateway again), never by the gateway.
 *
 * The interceptor sees a clone of a request that has a body, so a request it
 * declines can still be forwarded.
 */
export function createOutboundGateway(
  allowlist: readonly string[] | null,
  outboundRpc?: OutboundInterceptor,
  upstream: (request: Request) => Promise<Response> = (request) =>
    // Never follow a redirect here: an allowlisted host could 3xx to a blocked
    // one. The 3xx goes back to the sandbox, whose own `fetch()` follows it
    // through this gateway again, so the allowlist applies to every hop.
    fetch(new Request(request, { redirect: 'manual' }))
): OutboundGateway {
  const hosts = allowlist === null ? null : [...allowlist]
  return {
    async fetch(input, init) {
      const request =
        input instanceof Request && init === undefined ? input : new Request(input, init)
      if (outboundRpc) {
        const intercepted = await outboundRpc(request.url, request.body ? request.clone() : request)
        if (intercepted) return intercepted
      }
      if (hosts !== null && !isDomainAllowed(request.url, hosts)) {
        throw blockedHostError(request.url)
      }
      return upstream(request)
    },
  }
}

/**
 * Host-side interceptors by id, for the gateway entrypoint to look up from
 * `ctx.props.interceptor`. Module scope: the loopback entrypoint that serves a
 * sandbox's outbound runs in the host worker, and a function cannot travel in
 * `props`. An id that this isolate does not hold fails closed
 * (`INTERCEPTOR_UNAVAILABLE_ERROR`).
 */
const interceptors = new Map<string, OutboundInterceptor>()

/** Register an interceptor for the duration of one evaluation; returns its id */
export function registerInterceptor(interceptor: OutboundInterceptor): string {
  const id = crypto.randomUUID()
  interceptors.set(id, interceptor)
  return id
}

/** Forget a registered interceptor (a no-op for an unknown id) */
export function releaseInterceptor(id: string): void {
  interceptors.delete(id)
}

const functionIds = new WeakMap<OutboundInterceptor, string>()

/**
 * The ID under which a facet finds its interceptor. A facet stays loaded between evaluations, so
 * this is not the ID of a registration. It differs for another function, because that is another
 * network policy, and a facet must never use the one of another evaluation.
 */
export function facetInterceptorId(
  sandboxId: string,
  facet: string,
  interceptor: OutboundInterceptor
): string {
  const id = functionIds.get(interceptor) ?? crypto.randomUUID()
  functionIds.set(interceptor, id)
  return JSON.stringify([facet, sandboxId, id])
}

/** The interceptors that facets can use now, and how many evaluations use each */
const lent = new Map<string, { interceptor: OutboundInterceptor; evaluations: number }>()

/** Let a facet use the interceptor until the returned function is called; a second call does nothing */
export function lendInterceptor(facetId: string, interceptor: OutboundInterceptor): () => void {
  const entry = lent.get(facetId) ?? { interceptor, evaluations: 0 }
  entry.evaluations++
  lent.set(facetId, entry)
  let released = false
  return () => {
    if (released) return
    released = true
    if (--entry.evaluations === 0) lent.delete(facetId)
  }
}

/** Number of interceptors currently registered (test observability) */
export function registeredInterceptorCount(): number {
  return interceptors.size
}

/**
 * The gateway for a set of `props`, as the `OutboundGateway` entrypoint
 * builds it per request.
 *
 * @throws Error (`INTERCEPTOR_UNAVAILABLE_ERROR`) when `props` name an
 *   interceptor, or a facet with one, that this isolate does not hold
 */
export function gatewayFromProps(props: OutboundGatewayProps): OutboundGateway {
  let interceptor: OutboundInterceptor | undefined
  if (props.facet !== undefined) {
    interceptor = lent.get(props.facet)?.interceptor
    if (!interceptor) throw new Error(FACET_INTERCEPTOR_UNAVAILABLE_ERROR)
  } else if (props.interceptor !== undefined) {
    interceptor = interceptors.get(props.interceptor)
    if (!interceptor) throw new Error(INTERCEPTOR_UNAVAILABLE_ERROR)
  }
  const gateway = props.off
    ? createOutboundGateway(null, interceptor, async ({ url }) => {
        throw new Error(
          `Network access blocked: fetch is off for this evaluation. Attempted: ${
            new URL(url).hostname
          }`
        )
      })
    : createOutboundGateway(props.allowlist, interceptor)
  const { credential } = props
  if (!credential) return gateway
  return {
    fetch: async (input, init) =>
      sendForSdk(credential, new Request(input, init), (request) => gateway.fetch(request)),
  }
}

/**
 * Whether an evaluation needs the gateway, and under which allowlist.
 *
 * - `fetch: string[]` - the allowlist, always through the gateway;
 * - `fetch: false | null` - no gateway (`globalOutbound: null` is the
 *   enforcement) unless `outboundRpc` is set, in which case the gateway
 *   serves intercepted requests and blocks every other host (`[]`);
 * - `fetch: true` / absent - no gateway unless `outboundRpc` is set, in
 *   which case the gateway intercepts and forwards everything else (`null`).
 *
 * Returns `null` when no gateway is needed.
 *
 * @throws ValidationError if `fetch` is not a `FetchConfig`: anything else would open the network
 */
export function outboundPolicy(
  options: Pick<EvaluateOptions, 'fetch' | 'outboundRpc'>
): { allowlist: string[] | null } | null {
  const { fetch: fetchOption, outboundRpc } = options
  if (fetchOption !== undefined && !isFetchConfig(fetchOption)) {
    throw new ValidationError(INVALID_FETCH_ERROR)
  }
  if (Array.isArray(fetchOption)) return { allowlist: [...fetchOption] }
  if (!outboundRpc) return null
  return { allowlist: fetchOption === false || fetchOption === null ? [] : null }
}

/** A loopback binding of the host's `OutboundGateway` export: `ctx.exports.OutboundGateway` */
export type OutboundGatewayFactory = (options: { props: OutboundGatewayProps }) => unknown

/**
 * The host worker's loopback binding for its `OutboundGateway` export, or
 * `null` where there is none: outside workerd (Node), on a compatibility date
 * without `ctx.exports`, or when the main module does not export the class
 * (see `loopbackExport`).
 */
export async function loopbackOutboundGateway(): Promise<OutboundGatewayFactory | null> {
  const factory = await loopbackExport(OUTBOUND_GATEWAY_EXPORT)
  return typeof factory === 'function' ? (factory as OutboundGatewayFactory) : null
}
