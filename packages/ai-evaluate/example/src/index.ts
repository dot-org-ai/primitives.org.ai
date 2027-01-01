/**
 * ai-evaluate REST API Worker
 *
 * Deploy: wrangler deploy
 * Domain: eval.workers.do
 *
 * Endpoints:
 * - POST / - Execute code: a JSON body with the EvaluateOptions listed in
 *   `POST_OPTIONS`; any other option is refused
 * - GET /?script=... - Execute code via query params
 * - GET /health - Health check
 *
 * ai-evaluate 2.7.0: the host env carries exactly `loader` (worker_loaders), and
 * every evaluation's trace events reach the TailLogger tail worker bound as
 * `env.TAIL`.
 *
 * Anyone can call this API, so every evaluation gets a new isolate without
 * network access, and nothing one caller sends reaches another. Before you
 * offer more, authenticate the caller:
 * - `facet` / `sandboxId` select stored state: set `sandboxId` yourself from the
 *   identity you verified, never from the request.
 * - `isolation: 'cached'` shares an isolate, with its `env` and module state,
 *   between all callers that send the same code.
 * - `fetch` lets callers send requests from your account, and `imports` with a
 *   URL makes this worker itself fetch it.
 */

import { WorkerEntrypoint } from 'cloudflare:workers'
import {
  DEFAULT_TIMEOUT,
  evaluate,
  parseImportSpecifier,
  VERSION,
  type SandboxEnv,
  type EvaluateOptions,
  type EvaluateResult,
  type WorkerLoader,
} from 'ai-evaluate'

// The host worker's own entrypoints, which evaluate() reaches through
// ctx.exports: OutboundGateway serves fetch allowlists / outboundRpc as the
// sandbox's globalOutbound; SandboxHost is the Durable Object (declared in
// wrangler.jsonc) that owns the facets of { facet, sandboxId }. This API uses
// neither yet: see the top of this file for what to add first.
export { OutboundGateway, SandboxHost } from 'ai-evaluate/worker'

/**
 * Tail worker for the sandboxes: bound to this worker as `env.TAIL`
 * (wrangler.jsonc `services`) and passed as `tails: [env.TAIL]`, so each
 * loaded worker's trace events - console output, exceptions, outcome - arrive
 * here after the request, where `wrangler tail` shows them.
 */
export class TailLogger extends WorkerEntrypoint {
  tail(events: TraceItem[]): void {
    for (const event of events) {
      console.log(
        JSON.stringify({
          tail: 'sandbox',
          outcome: event.outcome,
          logs: event.logs.map((log) => ({ level: log.level, message: log.message })),
          exceptions: event.exceptions.map((error) => ({
            name: error.name,
            message: error.message,
          })),
        })
      )
    }
  }
}

interface Env extends SandboxEnv {
  /** worker_loaders binding (`"binding": "loader"`) - required on this host */
  loader: WorkerLoader
  /** The TailLogger service binding; optional so `wrangler dev` without it still runs */
  TAIL?: unknown
}

type Check = (value: unknown) => boolean

const anyValue: Check = () => true
/** Callers may ask for less time than the default, not for more */
const upToDefaultTimeout: Check = (value) =>
  value === undefined || (typeof value === 'number' && value <= DEFAULT_TIMEOUT)

/**
 * The EvaluateOptions a POST body may set, each with the values that are safe
 * from a caller nobody identified: they shape only the caller's own isolate.
 * `evaluate()` still validates their types.
 */
const POST_OPTIONS: { [K in keyof EvaluateOptions]?: Check } = {
  script: anyValue,
  module: anyValue,
  tests: anyValue,
  modules: anyValue,
  dependencies: anyValue, // from npm only
  jsx: anyValue,
  env: anyValue, // the caller's own strings
  timeout: upToDefaultTimeout,
  limits: (value) => {
    if (typeof value !== 'object' || value === null) return false
    const { cpuMs, ...others } = value as { cpuMs?: unknown }
    return Object.keys(others).length === 0 && upToDefaultTimeout(cpuMs)
  },
  compatibilityDate: anyValue,
  compatibilityFlags: (value) =>
    Array.isArray(value) && value.every((flag) => flag === 'nodejs_compat'),
}

/** The evaluation a POST body asks for (`code` is an alias of `script`) */
function optionsFromBody(body: unknown): EvaluateOptions {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new Error('The body must be a JSON object')
  }
  const { code, ...options } = body as EvaluateOptions & { code?: string }
  if (options.script === undefined && code !== undefined) options.script = code
  for (const [key, value] of Object.entries(options)) {
    const check = Object.hasOwn(POST_OPTIONS, key)
      ? POST_OPTIONS[key as keyof EvaluateOptions]
      : undefined
    if (!check) {
      throw new Error(
        `${key} is not available here. Available: ${Object.keys(POST_OPTIONS).join(', ')}`
      )
    }
    if (!check(value)) {
      throw new Error(`This value of ${key} is not available here: ${JSON.stringify(value)}`)
    }
  }
  return options
}

/** Run one evaluation without network access, with the tail worker attached when bound */
function run(options: EvaluateOptions, env: Env): Promise<EvaluateResult> {
  return evaluate({ ...options, fetch: false, ...(env.TAIL ? { tails: [env.TAIL] } : {}) }, env)
}

// CORS headers for cross-origin requests
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json',
}

function errorResponse(request: Request, url: URL, error: unknown, status = 400): Response {
  return Response.json(
    {
      $id: request.url,
      $context: url.origin,
      success: false,
      error: error instanceof Error ? error.message : String(error),
      logs: [],
      duration: 0,
    },
    { status, headers: corsHeaders }
  )
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders })
    }

    // Health check endpoint
    if (url.pathname === '/health' || url.pathname === '/healthz') {
      return Response.json(
        {
          status: 'ok',
          service: 'ai-evaluate',
          version: VERSION,
          timestamp: new Date().toISOString(),
        },
        { headers: corsHeaders }
      )
    }

    // GET with query params - execute code
    // e.g., GET /?script=return+1+%2B+1
    // e.g., GET /?script=return+_.chunk([1,2,3],2)&imports=lodash
    if (request.method === 'GET' && url.pathname === '/') {
      const script = url.searchParams.get('script') || url.searchParams.get('code')
      const module = url.searchParams.get('module')
      const importsParam = url.searchParams.get('imports')

      // If script or module provided, execute code
      if (script || module) {
        try {
          // `imports` (deprecated in 2.7.0, kept for GET convenience): packages
          // as globals, comma-separated. POST bodies should use `dependencies`
          // with real import syntax instead.
          let imports: string[] | undefined
          if (importsParam) {
            imports = importsParam.includes(',')
              ? importsParam.split(',').map((s) => s.trim())
              : [importsParam]
          }
          const notPackage = imports?.find((name) => !parseImportSpecifier(name))
          if (notPackage !== undefined) {
            return errorResponse(request, url, `imports takes npm packages only, not ${notPackage}`)
          }

          const options: EvaluateOptions = {
            script: script || undefined,
            module: module || undefined,
            imports,
          }

          const result = await run(options, env)
          return Response.json(
            {
              $id: request.url,
              $context: url.origin,
              input: {
                script: script || undefined,
                module: module || undefined,
                imports: imports || undefined,
              },
              ...result,
            },
            {
              status: result.success ? 200 : 400,
              headers: corsHeaders,
            }
          )
        } catch (error) {
          return errorResponse(request, url, error)
        }
      }

      // No script - return API info with clickable examples
      const baseUrl = url.origin
      return Response.json(
        {
          name: 'ai-evaluate',
          version: VERSION,
          description: 'Secure code execution in sandboxed Cloudflare Workers',
          endpoints: {
            'GET /?script=...': 'Execute code via query params',
            'POST /': `Execute code via JSON body: ${Object.keys(POST_OPTIONS).join(', ')}`,
            'GET /health': 'Health check',
          },
          tryIt: {
            // Basic JavaScript
            math: `${baseUrl}/?script=return+1+%2B+1`,
            variables: `${baseUrl}/?script=const+x+%3D+10%3B+const+y+%3D+20%3B+return+x+*+y`,
            arrays: `${baseUrl}/?script=return+[1,2,3,4,5].map(n+%3D%3E+n+*+2)`,
            objects: `${baseUrl}/?script=return+%7B+name%3A+'eval'%2C+version%3A+'${VERSION}'+%7D`,
            functions: `${baseUrl}/?script=const+add+%3D+(a%2Cb)+%3D%3E+a%2Bb%3B+return+add(5%2C3)`,
            async: `${baseUrl}/?script=return+await+Promise.resolve(42)`,
            console: `${baseUrl}/?script=console.log('Hello')%3B+return+'check+logs'`,
            json: `${baseUrl}/?script=return+JSON.parse('%7B%22a%22%3A1%7D')`,
            date: `${baseUrl}/?script=return+new+Date().toISOString()`,
            // npm packages as globals (`imports`, deprecated: prefer POST with `dependencies`)
            lodash: `${baseUrl}/?script=return+_.chunk([1,2,3,4,5,6],2)&imports=lodash`,
            lodashMap: `${baseUrl}/?script=return+_.map([1,2,3],n%3D%3En*10)&imports=lodash`,
            dayjs: `${baseUrl}/?script=return+dayjs().format('YYYY-MM-DD')&imports=dayjs`,
            uuid: `${baseUrl}/?script=return+uuid.v4()&imports=uuid`,
            // Versioned packages
            lodashVersioned: `${baseUrl}/?script=return+_.VERSION&imports=lodash@4.17.21`,
            chalk: `${baseUrl}/?script=return+chalk.blue('Hello')&imports=chalk@5`,
            zod: `${baseUrl}/?script=const+schema+%3D+z.string()%3B+return+schema.parse('hello')&imports=zod`,
          },
          curl: {
            get: `curl '${baseUrl}/?script=return+1+%2B+1'`,
            post: `curl -X POST ${baseUrl} -H 'Content-Type: application/json' -d '{"script":"return 1 + 1"}'`,
            dependencies: `curl -X POST ${baseUrl} -H 'Content-Type: application/json' -d '{"script":"import { chunk } from \\"lodash\\"; return chunk([1,2,3,4,5,6],2)","dependencies":{"lodash":"4.17.21"}}'`,
            moduleAndScript: `curl -X POST ${baseUrl} -H 'Content-Type: application/json' -d '{"module":"import dayjs from \\"dayjs\\"; export const today = () => dayjs().format(\\"YYYY-MM-DD\\")","script":"return today()","dependencies":{"dayjs":"1.11.10"}}'`,
            limits: `curl -X POST ${baseUrl} -H 'Content-Type: application/json' -d '{"script":"return Buffer.from(\\"hi\\").toString(\\"base64\\")","compatibilityFlags":["nodejs_compat"],"limits":{"cpuMs":50}}'`,
            jsx: `curl -X POST ${baseUrl} -H 'Content-Type: application/json' -d '{"script":"const h = (t, p, ...c) => ({ t, p, c }); return <div id=\\"x\\">hi</div>"}'`,
          },
        },
        { headers: corsHeaders }
      )
    }

    // Execute code endpoint (POST)
    if (request.method === 'POST') {
      try {
        const options = optionsFromBody(await request.json())

        // Validate that at least one of script/module/tests is provided
        if (!options.script && !options.module && !options.tests) {
          return errorResponse(request, url, 'At least one of script, module, or tests is required')
        }

        const result = await run(options, env)
        return Response.json(
          {
            $id: request.url,
            $context: url.origin,
            input: options,
            ...result,
          },
          {
            status: result.success ? 200 : 400,
            headers: corsHeaders,
          }
        )
      } catch (error) {
        return errorResponse(request, url, error)
      }
    }

    // 404 for unknown routes
    return Response.json(
      { error: 'Not found', path: url.pathname },
      { status: 404, headers: corsHeaders }
    )
  },
}
