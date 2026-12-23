/**
 * Evaluate code in a sandboxed environment (Node.js version)
 *
 * Runs the exact `evaluate()` from './evaluate.js' - the bytes that ship to
 * Cloudflare - inside a Miniflare 5 host worker whose `env.loader` is a real
 * `worker_loaders` binding. There is no separate local template: local
 * behaviour is Dynamic Workers behaviour.
 *
 * - One host worker per process, created lazily on first use. Its handles
 *   (workerd child, loopback server) are unref'd while idle, so a script or
 *   CLI exits on its own once its work is done; Miniflare's own exit hook
 *   reaps workerd. Call `dispose()` to release the host early (test teardown).
 * - When an `env` with a loader binding is supplied (e.g. running inside
 *   workerd via vitest-pool-workers), `evaluate()` is called directly.
 *
 * For Workers-only builds, import from 'ai-evaluate' instead.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { ChildProcess } from 'node:child_process'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { Server, Socket } from 'node:net'
import { basename } from 'node:path'
import type { Miniflare as MiniflareInstance } from 'miniflare'
import type * as MiniflareModule from 'miniflare'
import type { EvaluateOptions, EvaluateResult, SandboxEnv } from './types.js'
import { evaluate as evaluateInWorker, DEFAULT_TIMEOUT } from './evaluate.js'
import { CONFIRM_MS, START_LIMIT_MS } from './limits.js'
import { COMPATIBILITY_DATE, EVALUATE_PATH, START_LIMIT_HEADER } from './shared.js'
import { HOST_WORKER_NAME, loadHostWorker, type HostWorkerModules } from './host-modules.js'
import { SANDBOX_HOST_EXPORT } from './facets.js'
import { INVALID_FETCH_ERROR, isFetchConfig } from './validation.js'

/**
 * Extra time (ms) the Node side waits past `timeout` for an answer of the host
 * before treating it as wedged. The host worker's own `AbortSignal.timeout` fires first for
 * async hangs; the Node backstop only triggers for CPU-bound loops, which
 * block the single-threaded local workerd (no CPU limits are enforced there).
 *
 * Local workerd runs every loaded worker on the host's one thread, so a
 * `while (true) {}` stalls the host worker's timers - `AbortSignal.timeout`
 * inside `evaluate()` never fires - and `limits.cpuMs` is accepted but not
 * enforced by open-source workerd. Cloudflare enforces both. The backstop is
 * therefore the local contract for CPU-bound scripts: the Node side aborts the
 * request, kills the host (SIGKILL via `Miniflare#dispose`), and the next call
 * starts a fresh one. Every other evaluation in flight on that host fails too;
 * it is reported as `WEDGED_HOST_ERROR` rather than a bare `fetch failed`.
 */
const TIMEOUT_GRACE_MS = 250

/** How often to ask a host whether it is wedged, when an evaluation takes longer than its timeout */
const MAX_CHECK_MS = 1000
const MIN_CHECK_MS = 250

/** Error reported by evaluations caught in flight when a wedged host is reset */
export const WEDGED_HOST_ERROR =
  'Host worker reset: a concurrent evaluation exceeded its timeout with a CPU-bound loop ' +
  'and wedged the local runtime; retry this evaluation'

/** Error reported by evaluations caught in flight when the runtime is disposed */
export const DISPOSED_HOST_ERROR = 'Host worker disposed while this evaluation was in flight'

/** Whether Miniflare 5 supports this Node: its `engines.node`, and 23 only with zstd, which it loads */
function isNodeSupported(): boolean {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number)
  return major > 23 || (major === 23 && minor >= 8) || (major === 22 && minor >= 19)
}

/**
 * Error reported when the local runtime cannot load `miniflare`.
 *
 * `miniflare` is an optional dependency of ai-evaluate: Miniflare 5 (the only
 * line with a `worker-loader` binding) declares
 * `engines.node >= 22.19.0`, so package managers skip it silently on older Node and
 * the first `evaluate()` without an `env` would otherwise fail with a bare
 * "Cannot find package 'miniflare'".
 */
export const MINIFLARE_UNAVAILABLE_ERROR =
  "ai-evaluate/node needs 'miniflare' (Miniflare 5, an optional dependency that requires " +
  'Node >= 22.19, and on Node 23 at least 23.8); install it with your package manager on such a ' +
  'Node - an older one can skip the optional dependency at install time'

function isModuleNotFound(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND'
}

/** `import('miniflare')`, with a missing package or an old Node explained rather than passed through */
async function loadMiniflare(): Promise<typeof MiniflareModule> {
  try {
    return await import('miniflare')
  } catch (error) {
    // npm can install it on an older Node, where some versions work, and others fail with an error
    // that does not tell why
    const supported = isNodeSupported()
    if (supported && !isModuleNotFound(error)) throw error
    const running = supported ? '' : ` (running Node ${process.versions.node})`
    throw new Error(
      `${MINIFLARE_UNAVAILABLE_ERROR}${running}: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error }
    )
  }
}

/**
 * Node-side preprocessing: none. JSX/TypeScript are transformed and imports
 * are resolved by `evaluate()` itself, inside the host worker (see
 * `./transform.ts`, `./bundler.ts`), so the options reach the worker exactly
 * as written - bare `imports` included, which the host decides how to
 * resolve.
 */
function prepareOptions(options: EvaluateOptions): EvaluateOptions {
  return { ...options }
}

/** Host worker modules, loaded once per process */
let hostWorkerModules: HostWorkerModules | null = null

function getHostWorker(): HostWorkerModules {
  hostWorkerModules ??= loadHostWorker()
  return hostWorkerModules
}

/**
 * Something that can be detached from / re-attached to the Node event loop.
 * `ChildProcess`, `net.Server` and `net.Socket` all implement this pair.
 */
interface RefCounted {
  ref(): unknown
  unref(): unknown
}

/**
 * The handles a Miniflare host opens in this process: the workerd child, its
 * stdio pipes, and the loopback HTTP server. None of them is reachable through
 * Miniflare's public API, so they are found by diffing the process's active
 * handles across host startup (see `findHostHandles`).
 */
interface HostHandles {
  workerd: ChildProcess | null
  others: RefCounted[]
}

/**
 * Snapshot of the process's active libuv handles (`process._getActiveHandles`
 * is undocumented but present in every supported Node release). Returns an
 * empty list where it is unavailable, in which case the host keeps the loop
 * alive until `dispose()` - the behaviour the exit test guards against.
 */
function activeHandles(): unknown[] {
  const getter = (process as { _getActiveHandles?: () => unknown[] })._getActiveHandles
  return typeof getter === 'function' ? getter.call(process) : []
}

function isWorkerd(handle: unknown): boolean {
  return handle instanceof ChildProcess && basename(handle.spawnfile).startsWith('workerd')
}

/**
 * Pick out, from the handles that appeared during host startup, the ones that
 * belong to Miniflare: the `workerd` child (matched by its executable name,
 * plus its stdio pipes) and the loopback `http.Server` (Miniflare wraps it
 * with `stoppable`, hence the `stop` method). Anything else that happened to
 * open in the same window - a caller's own request or server - is left alone.
 */
function findHostHandles(before: Set<unknown>, after: unknown[]): HostHandles {
  let workerd: ChildProcess | null = null
  const others: RefCounted[] = []
  for (const handle of after) {
    if (before.has(handle)) continue
    if (handle instanceof ChildProcess) {
      if (!isWorkerd(handle)) continue
      workerd ??= handle
      for (const pipe of handle.stdio) if (pipe instanceof Socket) others.push(pipe)
    } else if (handle instanceof Server) {
      if (typeof (handle as { stop?: unknown }).stop === 'function') others.push(handle)
    }
  }
  return { workerd, others }
}

/**
 * Attach (`active`) or detach (idle) the host's handles from the event loop.
 * Detached, an idle host does not stop the process from exiting; attached,
 * an in-flight evaluation is guaranteed to be waited for.
 */
function setHandlesActive(handles: HostHandles, active: boolean): void {
  const targets: RefCounted[] = handles.workerd
    ? [handles.workerd, ...handles.others]
    : handles.others
  for (const target of targets) {
    try {
      if (active) target.ref()
      else target.unref()
    } catch {
      // Handle already closed - nothing to (un)ref
    }
  }
}

/** The programs that the Miniflare of this async context has started */
const owner = new AsyncLocalStorage<Set<ChildProcess>>()

function noteOwned(message: unknown): void {
  const { process: child } = message as { process: ChildProcess }
  owner.getStore()?.add(child)
}

/**
 * Creates a Miniflare, and lists the programs that this one starts. Others can start at the same
 * time in this process, for example a Miniflare of the caller.
 */
function startOwned(create: () => MiniflareInstance): {
  miniflare: MiniflareInstance
  children: ReadonlySet<ChildProcess>
} {
  const children = new Set<ChildProcess>()
  // Once: Node.js calls a listener as often as it was added
  unsubscribe('child_process', noteOwned)
  subscribe('child_process', noteOwned)
  return { miniflare: owner.run(children, create), children }
}

/** The value, or an error when it takes longer than the limit for a start */
async function withStartLimit<T>(value: Promise<T>, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), START_LIMIT_MS)
  })
  try {
    return await Promise.race([value, limit])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Finds out that a host is not going to answer an evaluation, and why. The host itself ends work
 * before the script that takes too long, and a script that waits.
 *
 * - `wedged`: a script blocks it. Only then does the host not answer a check. The script may have
 *   started right after the last answer, so the host is wedged when it has been silent for the whole
 *   timeout and the grace.
 * - `overdue`: it answers checks, but is past both of its limits.
 *
 * Resolves with null when `ended` aborts first.
 */
async function findFailure(
  host: Host,
  timeout: number,
  ended: AbortSignal
): Promise<'wedged' | 'overdue' | null> {
  const sent = Date.now()
  let answered = sent
  let wait = timeout
  for (;;) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, wait)
      ended.addEventListener('abort', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    if (ended.aborted) return null
    const left = answered + timeout + TIMEOUT_GRACE_MS - Date.now()
    const silent = AbortSignal.timeout(Math.max(left, TIMEOUT_GRACE_MS))
    try {
      await host.miniflare.dispatchFetch(`http://${HOST_WORKER_NAME}/`, {
        signal: AbortSignal.any([ended, silent]),
      })
      answered = Date.now()
    } catch {
      if (ended.aborted) return null
      if (silent.aborted) return 'wedged'
    }
    if (Date.now() - sent > START_LIMIT_MS + timeout + CONFIRM_MS) return 'overdue'
    wait = Math.min(Math.max(timeout, MIN_CHECK_MS), MAX_CHECK_MS)
  }
}

/** A started Miniflare host together with the process handles it owns */
interface Host {
  miniflare: MiniflareInstance
  handles: HostHandles
  /**
   * Set the moment teardown of this host begins, before workerd is killed.
   * An evaluation still in flight on the host reports it instead of the
   * transport error the kill produces.
   */
  teardown: string | null
}

/**
 * A local sandbox runtime: one Miniflare 5 host worker with a `loader` binding.
 */
export interface LocalRuntime {
  /** Evaluate code in the sandbox (same semantics as `evaluate` from 'ai-evaluate') */
  evaluate(options: EvaluateOptions): Promise<EvaluateResult>
  /** Shut down the host worker. Safe to call more than once. */
  dispose(): Promise<void>
}

/**
 * Create a local sandbox runtime backed by a Miniflare 5 host worker.
 *
 * The host worker is the `./host-worker` module graph (see `loadHostWorker`) -
 * the same `evaluate()` that runs on Cloudflare - with `env.loader` provided
 * by Miniflare's `worker-loader` binding. It is created lazily on the first
 * `evaluate()` call and reused for every call after that. While no evaluation
 * is in flight the host's handles are unref'd, so it never keeps the process
 * alive on its own; `dispose()` releases it early.
 *
 * @example
 * ```ts
 * const runtime = createLocalRuntime()
 * const result = await runtime.evaluate({ script: 'return 1 + 1' })
 * await runtime.dispose()
 * ```
 */
export function createLocalRuntime(): LocalRuntime {
  let hostPromise: Promise<Host> | null = null
  /** The host `hostPromise` resolved to, once it has; null while starting or after teardown */
  let current: Host | null = null
  /** Evaluations currently awaiting the host; the host is unref'd at zero */
  let inFlight = 0

  const createHost = async (): Promise<Host> => {
    const { Miniflare } = await loadMiniflare()
    const { mainModule, modules } = getHostWorker()
    const before = new Set(activeHandles())
    // Native Miniflare 5 options: one `workers[].config` per worker with a
    // `manifest` of modules, the loader as `env.loader: { type:
    // 'worker-loader' }` and the SandboxHost Durable Object as an export. The Miniflare 4 shape (`modules: true`, `script`,
    // `workerLoaders: { loader: {} }`) is not used; Miniflare 5 only accepts it
    // through its `convertV4MiniflareOptions()` shim, which went with the pool.
    const { miniflare, children } = startOwned(
      () =>
        new Miniflare({
          // By default, Miniflare tells every other local dev server of this worker, connects them,
          // and keeps the process alive with a timer
          enableDevRegistry: false,
          workers: [
            {
              config: {
                name: HOST_WORKER_NAME,
                compatibilityDate: COMPATIBILITY_DATE,
                manifest: {
                  mainModule,
                  modules: Object.fromEntries(
                    Object.entries(modules).map(([name, contents]) => [
                      name,
                      { type: 'esm', contents },
                    ])
                  ),
                },
                env: { loader: { type: 'worker-loader' } },
                // The host's SandboxHost Durable Object (facets of `facet` /
                // `sandboxId`), SQLite-backed; Miniflare keeps its storage in
                // memory, so facet state lives as long as this host.
                exports: { [SANDBOX_HOST_EXPORT]: { type: 'durable-object', storage: 'sqlite' } },
              },
            },
          ],
        })
    )
    try {
      await withStartLimit(
        miniflare.ready,
        `The local runtime did not start within ${START_LIMIT_MS / 1000} seconds`
      )
    } catch (error) {
      // Miniflare waits for a workerd that is still starting, and that keeps this process alive
      for (const child of children) if (isWorkerd(child)) child.kill('SIGKILL')
      miniflare.dispose().catch(() => {})
      throw error
    }
    const handles = findHostHandles(before, activeHandles())
    // Whoever awaited this is about to evaluate; `evaluate` re-syncs anyway.
    setHandlesActive(handles, inFlight > 0)
    return { miniflare, handles, teardown: null }
  }

  const getHost = (): Promise<Host> => {
    if (hostPromise) return hostPromise
    const starting: Promise<Host> = createHost().then(
      (host) => {
        // Unless torn down while it was still starting
        if (hostPromise === starting) current = host
        return host
      },
      (error: unknown) => {
        if (hostPromise === starting) hostPromise = null
        throw error
      }
    )
    hostPromise = starting
    return starting
  }

  /**
   * Tear down the current host, if there is one. `reason` is what evaluations
   * still in flight on it report. The next `getHost()` starts a fresh host,
   * possibly while this teardown is still running - the two never share
   * handles, so that is fine.
   */
  const teardown = async (reason: string): Promise<void> => {
    const pending = hostPromise
    hostPromise = null
    current = null
    if (!pending) return
    let host: Host
    try {
      host = await pending
    } catch {
      return // Failed to start - nothing to release
    }
    host.teardown = reason
    // An idle host's handles are unref'd; hold the loop open until teardown
    // (kill workerd, close the loopback server) has actually completed, or
    // an `await dispose()` at the tail of a script exits unsettled.
    setHandlesActive(host.handles, true)
    // Miniflare SIGKILLs workerd, so a wedged child cannot hold this up.
    await host.miniflare.dispose().catch(() => {})
  }

  /**
   * Retire `host` because an evaluation wedged it. Only the
   * host that wedged is torn down: if it has already been replaced (another
   * evaluation got there first, or the caller disposed), the replacement is
   * left alone.
   */
  const retire = (host: Host): Promise<void> =>
    current === host ? teardown(WEDGED_HOST_ERROR) : Promise.resolve()

  const dispose = (): Promise<void> => teardown(DISPOSED_HOST_ERROR)

  const evaluate = async (options: EvaluateOptions): Promise<EvaluateResult> => {
    const start = Date.now()
    const timeout = options.timeout ?? DEFAULT_TIMEOUT
    const fail = (error: string): EvaluateResult => ({
      success: false,
      logs: [],
      error,
      duration: Date.now() - start,
    })
    // The host checks this too, but JSON drops a function or a symbol on the
    // way, and without `fetch` the network is open.
    if (options.fetch !== undefined && !isFetchConfig(options.fetch)) {
      return fail(INVALID_FETCH_ERROR)
    }
    // The host is reached over an HTTP/JSON boundary, which cannot carry an
    // RPC stub, and a structured value would arrive silently JSON-narrowed.
    // Refuse instead of forwarding something other than what was passed.
    const bindingKeys = Object.keys(options.bindings ?? {})
    if (bindingKeys.length > 0) {
      return fail(
        `bindings (${bindingKeys.join(
          ', '
        )}) need a live worker_loaders binding: pass the host env ` +
          '(with `loader`) to evaluate(), or use `env` for string values. The local Node host ' +
          'cannot receive RPC stubs from the Node side.'
      )
    }
    // Tail workers are stubs too: JSON would turn them into `{}`.
    if (options.outboundRpc !== undefined) {
      return fail(
        'outboundRpc needs a live worker_loaders binding: pass the host env (with `loader`) to ' +
          "evaluate(). A function cannot cross the local Node host's JSON boundary."
      )
    }
    if (options.tails !== undefined && options.tails.length > 0) {
      return fail(
        'tails need a live worker_loaders binding: pass the host env (with `loader`) to ' +
          'evaluate(). The local Node host cannot receive tail worker stubs from the Node side.'
      )
    }
    inFlight++
    let host: Host | null = null
    const ended = new AbortController()
    try {
      host = await getHost()
      setHandlesActive(host.handles, true)
      const answer = host.miniflare
        .dispatchFetch(`http://${HOST_WORKER_NAME}${EVALUATE_PATH}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [START_LIMIT_HEADER]: String(START_LIMIT_MS),
          },
          body: JSON.stringify(options),
          signal: ended.signal,
        })
        .then((response) => response.json() as Promise<EvaluateResult>)
      const result = await Promise.race([answer, findFailure(host, timeout, ended.signal)])
      if (result === 'wedged') {
        // A CPU-bound loop has wedged the local workerd. Tear it down so the
        // next call gets a fresh host.
        await retire(host)
        return fail(`Timeout: Script execution exceeded ${timeout}ms`)
      }
      if (result === 'overdue' || result === null) {
        // Only the host knows whether the script has started, so it must not go on
        await retire(host)
        return fail(
          'The local runtime did not finish the evaluation and was replaced. The script may have run.'
        )
      }
      return { ...result, duration: Date.now() - start }
    } catch (error) {
      if (host?.teardown) {
        // Killed out from under this evaluation by a retire or a dispose
        return fail(host.teardown)
      }
      return fail(error instanceof Error ? error.message : String(error))
    } finally {
      ended.abort()
      inFlight--
      // Idle the host that is current now - not `host`, which may since have
      // been retired and replaced while this evaluation was in flight.
      if (inFlight === 0 && current) setHandlesActive(current.handles, false)
    }
  }

  return { evaluate, dispose }
}

/** The process-wide local runtime, created on first use */
let sharedRuntime: LocalRuntime | null = null

function getSharedRuntime(): LocalRuntime {
  sharedRuntime ??= createLocalRuntime()
  return sharedRuntime
}

/**
 * Dispose the process-wide local runtime (if one was created).
 *
 * Optional: an idle runtime does not keep the process alive, so a script or
 * CLI exits on its own. Call it to release the host early (test teardown, or
 * before a long idle stretch). The next `evaluate()` without an env creates a
 * fresh runtime.
 */
export async function dispose(): Promise<void> {
  const runtime = sharedRuntime
  sharedRuntime = null
  await runtime?.dispose()
}

/**
 * Evaluate code in a sandboxed worker (Node.js version)
 *
 * With an `env` that carries a `loader` binding this calls
 * `evaluate()` from 'ai-evaluate' directly. Without one it runs that same
 * function inside the process-wide Miniflare host worker.
 */
export async function evaluate(
  options: EvaluateOptions,
  env?: SandboxEnv
): Promise<EvaluateResult> {
  const start = Date.now()
  try {
    const prepared = prepareOptions(options)
    if (env?.loader) {
      return await evaluateInWorker(prepared, env)
    }
    return await getSharedRuntime().evaluate(prepared)
  } catch (error) {
    return {
      success: false,
      logs: [],
      error: error instanceof Error ? error.message : String(error),
      duration: Date.now() - start,
    }
  }
}

/**
 * Create an evaluate function bound to a specific environment
 */
export function createEvaluator(env?: SandboxEnv) {
  return (options: EvaluateOptions) => evaluate(options, env)
}

// Re-export types
export type { EvaluateOptions, EvaluateResult, SandboxEnv } from './types.js'
