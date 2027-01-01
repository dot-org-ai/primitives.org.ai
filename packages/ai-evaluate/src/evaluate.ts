/**
 * Evaluate code in a sandboxed environment
 *
 * Uses Cloudflare Dynamic Workers (the `worker_loaders` binding) for secure
 * code execution. For Node.js/local development, import from 'ai-evaluate/node',
 * which runs this exact module inside a Miniflare host worker with a real
 * `loader` binding, so local and production share one code path.
 *
 * Requires (see `SandboxEnv`):
 * - `env.loader` (worker_loaders binding)
 * - `env.test` (ai-tests service binding) - optional. When absent, tests run
 *   on the embedded (in-worker) test runner instead of the ai-tests RPC runner.
 *
 * The loaded worker's own `env` is an explicit allowlist built by
 * `buildSandboxEnv`: strings from `options.env`, RPC stubs and
 * structured-cloneable values from `options.bindings`, plus the ai-tests
 * binding as `TEST` on the RPC runner. Nothing else from the host env reaches
 * the isolate.
 *
 * Network policy is the loader's `globalOutbound`, never code in the isolate:
 * `null` for `fetch: false`, and for an allowlist or `outboundRpc` a loopback
 * stub of the host worker's `OutboundGateway` entrypoint (see `./outbound.ts`),
 * which the host's main module must export.
 *
 * npm `dependencies` are resolved by `@cloudflare/worker-bundler` inside this
 * worker (see `./bundler.ts`); where it cannot load, or with `bundler: false`,
 * they are fetched from esm.sh as bundled modules instead.
 *
 * Persistent state is a Durable Object facet (`facet` + `sandboxId`, see
 * `./facets.ts`): the host worker's `SandboxHost` Durable Object for the
 * sandbox runs a class of `module` as a SQLite-backed facet, and the script
 * reaches it as `env.<binding>` through a stub of that object.
 */

import type {
  EvaluateOptions,
  EvaluateResult,
  Isolation,
  WorkerLoader,
  WorkerEntrypoint,
  WorkerStub,
  SandboxEnv,
  WorkerCode,
  WorkerLimits,
  WorkerModule,
  LogEntry,
} from './types.js'
import {
  CONSOLE_CAPTURE,
  generateWorkerCode,
  transformModuleCode,
  getExportNames,
  hoistImports,
} from './worker-template/index.js'
import { CAPNWEB_SOURCE } from './capnweb-bundle.js'
import { transformOptions } from './transform.js'
import { hostBindings } from './host-env.js'
import { declaredNames, splitStatements } from './statements.js'
import { buildSandboxEnv, isRpcStubLike, validateOptions, TEST_BINDING_KEY } from './validation.js'
import { readOptions } from './read-options.js'
import { assertEvaluateResult } from './type-guards.js'
import { resolveImports, BundlerUnavailableError } from './bundler.js'
import {
  outboundPolicy,
  loopbackOutboundGateway,
  registerInterceptor,
  releaseInterceptor,
  lendInterceptor,
  facetInterceptorId,
  OUTBOUND_JSON_MODULE,
  OUTBOUND_GATEWAY_UNAVAILABLE_ERROR,
  type OutboundGatewayProps,
} from './outbound.js'
import { sdkCredential, withoutTokens } from './sdk-credential.js'
import {
  COMPATIBILITY_DATE,
  SANDBOX_URL,
  PACKAGE_JSON_MODULE,
  SDK_BINDING_KEY,
  noteToken,
  workerCodeId,
  sha256,
  stableStringify,
  publicText,
  normalizeImport,
  extractPackageName,
  parseImportSpecifier,
  partitionImports,
  packageJsonModule,
} from './shared.js'
import {
  SANDBOX_ENV_FUNCTION,
  SANDBOX_HOST_BINDING_KEY,
  SANDBOX_JSON_MODULE,
  SANDBOX_HOST_UNAVAILABLE_ERROR,
  facetBindingName,
  facetDoorName,
  facetEnvSource,
  generateFacetWorkerCode,
  loopbackSandboxHost,
  type FacetSpec,
  type SandboxHostStub,
} from './facets.js'

/** Default per-evaluation timeout in milliseconds */
export const DEFAULT_TIMEOUT = 5000

/**
 * Default isolate reuse policy: a new, uncached isolate per evaluation.
 *
 * The user module runs at module scope of the generated worker, so a reused
 * isolate carries every module-scope binding (let/const, exported arrays and
 * objects, the `exports` record) into the next evaluation of the same spec.
 * `'fresh'` keeps identical calls independent (the 2.4 behaviour); `'cached'`
 * is the opt-in per-unique-worker/day cost control.
 */
export const DEFAULT_ISOLATION: Isolation = 'fresh'

/**
 * Run the sandbox worker's `/execute` route with a wall-clock timeout.
 *
 * Uses `AbortSignal.timeout` so the timeout is enforced by whichever runtime
 * hosts `evaluate()` (Cloudflare in production, the Miniflare host worker
 * locally). A CPU-bound loop in the loaded worker cannot be interrupted from
 * JS - the signal is only observed when the loop yields, which it never does:
 *
 * - On Cloudflare the loaded worker's CPU budget is bound to `timeout` via
 *   the entrypoint's `limits.cpuMs` (see `runWorker`), so the runtime throws
 *   out of the loop and this call rejects with the runtime's CPU-limit error.
 * - Local open-source workerd accepts `limits.cpuMs` but does not enforce
 *   it, and runs every loaded worker on the host's single thread, so the loop
 *   also stalls this timer. `ai-evaluate/node` adds a Node-side backstop that
 *   aborts the request and replaces the wedged host (see `node.ts`).
 */
async function executeWithTimeout(
  entrypoint: WorkerEntrypoint,
  timeout: number
): Promise<EvaluateResult> {
  const signal = AbortSignal.timeout(timeout)
  const timeoutError = () => new Error(`Timeout: Script execution exceeded ${timeout}ms`)
  const timedOut = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(timeoutError()))
  })
  const response = await Promise.race([
    entrypoint.fetch(new Request(SANDBOX_URL, { signal })).catch((error: unknown) => {
      // The runtime's own cancellation message must not shadow the timeout
      throw signal.aborted ? timeoutError() : error
    }),
    timedOut,
  ])
  // The loaded worker is the untrusted side of this boundary: check the shape
  // of what came back before it is returned as an `EvaluateResult`.
  const result: unknown = await response.json()
  assertEvaluateResult(result)
  return result
}

/** The start of a statement that is not an expression */
const STATEMENT =
  /^(?:(?:const|let|var|using|await\s+using|function|async\s+function|class|if|else|for|while|do|switch|try|throw|import|export|break|continue|debugger|with)\b|[@/]|[\w$]+\s*:)/

/** A statement whose body can be the next line */
const HEAD = /^(?:if|else|for|while|do|with)\b|^[\w$]+\s*:/

/**
 * The script with `return` before its last line, if that is one expression, such as `1 + 1`. Its
 * value is then the result, as in Node with 2.4. `splitStatements` is no parser, so this leaves all
 * scripts alone where `return` could skip or change a statement.
 */
function returnLastLine(script: string): string | null {
  if (/\breturn\b/.test(script)) return null
  const statements = splitStatements(script)
  const last = statements.pop()
  const text = last?.text.trim()
  if (!last || !text || STATEMENT.test(text)) return null
  // A block, and no object
  if (text.startsWith('{') && !/^\{\s*(?:[\w$]+|"[^"]*"|'[^']*')\s*:[^]*\}$/.test(text)) return null
  // Strings cannot hide the end of a statement. One with a slash could be part of an expression
  // such as /"/, which `splitStatements` does not know.
  if (/[;\n\r\u2028\u2029]/.test(text.replace(/"[^"\\/]*"|'[^'\\/]*'/g, ''))) return null
  const start = last.end - last.text.trimStart().length
  const before = script.slice(0, start)
  if (before.trim() !== '') {
    if (!/[\n\r]\s*$/.test(before)) return null
    // Without a semicolon, such a line goes on with the one before
    if (/^[([`]/.test(text) && !/[;}]\s*$/.test(before)) return null
    const previous = statements.map((one) => one.text.trim()).filter((one) => !one.startsWith('/'))
    if (HEAD.test(previous.at(-1) ?? '')) return null
  }
  return `${before}return ${script.slice(start)}`
}

/**
 * Names that the script keeps for itself, and words that `declaredNames`, which is no parser, could
 * take for a name: as one, they would be a syntax error
 */
const NOT_A_LOCAL =
  /^(?:env|exports|arguments|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|eval|export|extends|false|finally|for|function|if|implements|import|in|instanceof|interface|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|var|void|while|with|yield)$/

/**
 * Generate a minimal worker for simple script execution
 * This doesn't require capnweb or TEST binding
 */
function generateSimpleWorkerCode(options: {
  module?: string
  script?: string
  /** Import declarations placed at the true top level of the worker module */
  imports?: string[]
  /** Code run once at module scope, after console capture and before the user module */
  preamble?: string
  /** The sandbox's facet, exposed to the script as `env.<binding>` (see ./facets.ts) */
  facet?: { binding: string; name: string } | undefined
}): string {
  const { module: rawModule = '', script = '', imports = [], preamble = '', facet } = options

  // Module code may use `exports.x =` or `export const x =`; both become
  // properties of `exports`, then top-level bindings the script can call.
  const module = rawModule ? transformModuleCode(rawModule) : ''
  const exportNames = getExportNames(rawModule)

  const importStatements = imports.join('\n')

  // The script also sees what the module declares without `export`, as in 2.4 on Workers. It gets
  // the names in a scope around its own, so that it can declare them again.
  const exported = exportNames.split(',').map((name) => name.trim())
  const localNames = declaredNames(rawModule).filter(
    (name) => !NOT_A_LOCAL.test(name) && !exported.includes(name)
  )
  const locals = localNames.join(', ')

  // Wrap script to capture return value (code is embedded at build time, no eval)
  const returning = returnLastLine(script)
  const inScope = (body: string) =>
    locals ? `let { ${locals} } = __locals__; return (async () => { ${body}\n})()` : body
  const wrappedScript =
    returning !== null
      ? `const __executeScript__ = async () => { ${inScope(returning)}
}; let __result__ = await __executeScript__();
    // The script did not ask for its value, so one that JSON cannot hold is no error
    try { JSON.stringify(__result__) } catch { __result__ = undefined }`
      : script
      ? `const __executeScript__ = async () => { ${inScope(script)}
}; const __result__ = await __executeScript__();`
      : 'const __result__ = undefined;'

  return `
// Simple Sandbox Worker
${importStatements}

const logs = [];

${CONSOLE_CAPTURE}
${preamble}

// User module code (if any)
const exports = {};
let __locals__ = {};
${
  module
    ? `
try {
${module}
${locals && `try { __locals__ = { ${locals} }; } catch {}`}
} catch (e) {
  console.error('Module error:', e.message);
}
const { ${exportNames} } = exports;
`
    : '// No module code provided'
}

// Logs from module evaluation belong to every request; logs from a previous
// request on a reused (content-addressed) isolate do not.
const __moduleLogCount__ = logs.length;

// The sandbox env, as the script sees it: a frozen copy of the allowlisted
// bindings the loader was given (see buildSandboxEnv), minus the reserved
// SandboxHost stub, plus the facet proxy when there is one.
${facetEnvSource(facet)}

// The request, in a scope of its own: the script is inlined here and sees
// \`env\` (the sandbox env) but neither the loader env nor the SandboxHost
// stub, which only the fetch handler and ${SANDBOX_ENV_FUNCTION} name.
const __handleRequest__ = async (request, env) => {
  logs.splice(__moduleLogCount__);
  try {
    // Execute the script (embedded at generation time - no new Function())
    ${wrappedScript}

    return Response.json({
      success: true,
      value: __result__,
      logs,
      duration: 0
    });
  } catch (error) {
    return Response.json({
      success: false,
      error: error.message || String(error),
      logs,
      duration: 0
    });
  }
};

export default {
  fetch(request, __env__) {
    return __handleRequest__(request, ${SANDBOX_ENV_FUNCTION}(__env__));
  }
};
`
}

/**
 * Evaluate code in a sandboxed worker
 *
 * @example
 * ```ts
 * import { evaluate } from 'ai-evaluate'
 *
 * // Run a simple script
 * const result = await evaluate({
 *   script: 'return 1 + 1'
 * }, env)
 * // { success: true, value: 2, logs: [], duration: ... }
 * ```
 */
export async function evaluate(
  rawOptions: EvaluateOptions,
  env?: SandboxEnv
): Promise<EvaluateResult> {
  return evaluateWithin(rawOptions, env, {})
}

/** What can end an evaluation before its script starts */
export interface StartConditions {
  /** How many milliseconds the work before the script may take. Default: no limit. */
  limitMs?: number | undefined
  /** Aborts when nobody waits for the result any more */
  caller?: AbortSignal | undefined
}

/**
 * The work before a script: downloads, bundling, attaching a facet. When it ends early, the caller
 * hears that the script did not start and may try again, so the script must not start after that.
 */
class BeforeScript {
  private readonly controller = new AbortController()
  private readonly began = Date.now()
  private readonly timer: ReturnType<typeof setTimeout> | undefined
  private readonly stopped: Promise<never>
  /** Why the script did not start, when that is due to the conditions */
  reason: Error | undefined

  constructor(private readonly conditions: StartConditions) {
    const { limitMs, caller } = conditions
    this.stopped = new Promise((_, reject) => {
      this.signal.addEventListener('abort', () => reject(this.signal.reason))
    })
    this.stopped.catch(() => {})
    if (limitMs !== undefined) this.timer = setTimeout(this.expire, limitMs)
    if (caller?.aborted) this.leave()
    else caller?.addEventListener('abort', this.leave)
  }

  /** Aborts the downloads */
  get signal(): AbortSignal {
    return this.controller.signal
  }

  private readonly expire = (): void =>
    this.stop(
      `The script did not start within ${this.conditions.limitMs! / 1000} seconds. ` +
        'The download of a package or of an import may take too long.'
    )

  private readonly leave = (): void =>
    this.stop('The script did not start, because its caller has gone')

  private stop(message: string): void {
    this.reason ??= new Error(message)
    this.end()
    this.controller.abort(this.reason)
  }

  /** Waits for a part of the work, or until it has to end */
  wait<T>(work: Promise<T>): Promise<T> {
    return Promise.race([work, this.stopped])
  }

  /** Call this in the same step that starts the script. It throws when the script must not start. */
  assertMayStart(): void {
    // The timer is late when something else blocks this thread
    const { limitMs } = this.conditions
    if (limitMs !== undefined && Date.now() - this.began >= limitMs) this.expire()
    if (this.reason) throw this.reason
    this.end()
  }

  /** From now on, the conditions change nothing */
  private end(): void {
    clearTimeout(this.timer)
    this.conditions.caller?.removeEventListener('abort', this.leave)
  }

  /** Call this when the evaluation is over. It ends the downloads that a failed one left behind. */
  dispose(): void {
    this.end()
    this.controller.abort()
  }
}

/** `evaluate()` for the host worker, whose caller can set conditions for the start of the script */
export async function evaluateWithin(
  rawOptions: EvaluateOptions,
  env: SandboxEnv | undefined,
  conditions: StartConditions
): Promise<EvaluateResult> {
  const start = Date.now()
  const before = new BeforeScript(conditions)
  // Outside the `try`, because they often say why it failed
  const warnings: string[] = []

  try {
    const given = readOptions(rawOptions)

    // Reject malformed options (sizes, timeout, limits, compatibility flags and
    // date, tails, imports) before anything is transformed or loaded; the
    // `ValidationError` is reported as an error result below.
    validateOptions(given)

    const { loader, test } = hostBindings(env)
    if (!loader) {
      return {
        success: false,
        logs: [],
        error:
          'Sandbox requires worker_loaders binding `loader`. Add to wrangler.jsonc: "worker_loaders": [{ "binding": "loader" }]. For Node.js, use: import { evaluate } from "ai-evaluate/node"',
        duration: Date.now() - start,
      }
    }

    // JSX / TypeScript -> JavaScript here, in the worker that runs evaluate(),
    // before any worker code is generated: the content id then hashes the
    // source that actually runs, and local and production see the same bytes.
    const options = transformOptions(given)

    return await runWorker(options, loader, test, start, warnings, before)
  } catch (thrown) {
    const error = before.reason ?? thrown
    return {
      success: false,
      logs: warningLogs(warnings, start),
      error: withInstallFailure(error instanceof Error ? error.message : String(error), warnings),
      duration: Date.now() - start,
    }
  } finally {
    before.dispose()
  }
}

/** Import-resolution warnings (of the bundler, the esm.sh fallback, undeclared packages) as logs */
function warningLogs(warnings: string[], timestamp: number): LogEntry[] {
  return warnings.map((message) => ({
    level: 'warn',
    message: `[ai-evaluate] ${message}`,
    timestamp,
  }))
}

const BUNDLER_WARNING = 'bundler: '

/**
 * The bundler leaves the import of a package that it could not install in the code, so the runtime
 * says only that there is no such module. This adds what the bundler said.
 */
function withInstallFailure(message: string, warnings: string[]): string {
  if (!message.includes('No such module')) return message
  const reasons = warnings
    .filter((warning) => warning.startsWith(BUNDLER_WARNING))
    .map((warning) => warning.slice(BUNDLER_WARNING.length))
  return reasons.length > 0 ? `${message.trimEnd()}\n${reasons.join('\n')}` : message
}

const ESM_SH = 'https://esm.sh'
const MAX_REDIRECTS = 5

/** Whether a host is esm.sh or one of its subdomains, such as cdn.esm.sh */
const isEsmShHost = (host: string) => host === 'esm.sh' || host.endsWith('.esm.sh')

/**
 * Fetch text from esm.sh. A package's own files can name any URL, in a redirect or a stub, and the
 * request comes from the host, so nothing outside esm.sh and its subdomains is followed.
 */
async function fetchFromEsmSh(url: URL, signal: AbortSignal | null): Promise<string> {
  let current = url
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    // `host` includes a port other than the default one
    if (current.protocol !== 'https:' || !isEsmShHost(current.host)) {
      throw new Error(`refused to follow ${current} outside ${ESM_SH}`)
    }
    const response = await fetch(current.href, { redirect: 'manual', signal })
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location) {
      current = new URL(location, current)
      continue
    }
    if (!response.ok) throw new Error(`Failed to fetch ${current}: ${response.status}`)
    return response.text()
  }
  throw new Error(`too many redirects from ${url}`)
}

/**
 * Fetch one esm.sh module as a self-contained bundle.
 *
 * `https://esm.sh/<pkg>?bundle` answers with a short stub that re-exports the
 * real bundle (`export * from "/lodash@4.17.21/es2022/lodash.bundle.mjs"`);
 * the stub is followed once so the module handed to the loader has no
 * `/...` imports of its own. Bundles of packages that touch Node built-ins
 * still import esm.sh's `/node/*.mjs` polyfills, which the sandbox cannot
 * resolve - a limit of this fallback the bundler does not have.
 */
async function fetchEsmShBundle(url: string, signal: AbortSignal | null): Promise<string> {
  const bundleUrl = new URL(url)
  bundleUrl.protocol = 'https:'
  if (!bundleUrl.searchParams.has('bundle')) {
    bundleUrl.search += `${bundleUrl.search ? '&' : '?'}bundle`
  }
  const source = await fetchFromEsmSh(bundleUrl, signal)
  const reexports = [...source.matchAll(/^export\s+(?:\*|\{[^}]*\})\s+from\s+"(\/[^"]+)"/gm)]
  const target = reexports[0]?.[1]
  // A stub: every line is a re-export (or a bare import) of one esm.sh path
  const isStub =
    target !== undefined &&
    source
      .trim()
      .split('\n')
      .every((line) => /^\/\*|^(?:export|import)\b/.test(line.trim())) &&
    reexports.every((match) => match[1] === target)
  return isStub ? fetchFromEsmSh(new URL(target, bundleUrl), signal) : source
}

/**
 * Pre-fetch the URL entries of `imports` (fallback path, and always for URLs:
 * the bundler resolves packages, not URLs). Returns `__external_<i>__.js`
 * modules, indexed by position in the original `imports` list.
 */
async function prefetchModules(
  urls: { index: number; url: string }[],
  signal: AbortSignal | null
): Promise<Record<string, string>> {
  const modules: Record<string, string> = {}
  await Promise.all(
    urls.map(async ({ index, url }) => {
      try {
        modules[`__external_${index}__.js`] = isEsmShHost(new URL(url).hostname)
          ? await fetchEsmShBundle(url, signal)
          : await fetchText(url, signal)
      } catch (error) {
        throw new Error(
          `Failed to fetch import ${url}: ${error instanceof Error ? error.message : String(error)}`
        )
      }
    })
  )
  return modules
}

async function fetchText(url: string, signal: AbortSignal | null): Promise<string> {
  const response = await fetch(url, { redirect: 'follow', signal })
  if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`)
  return response.text()
}

/**
 * esm.sh fallback for `dependencies`: each package is fetched as one bundled
 * module from `https://esm.sh/<name>@<version>` and registered under its bare
 * name (`{ js }` form: workerd resolves `import _ from 'lodash'` against a
 * module named `lodash`). Subpath imports (`hono/cors`) are not covered.
 */
async function prefetchDependencies(
  dependencies: Record<string, string>,
  signal: AbortSignal | null
): Promise<Record<string, WorkerModule>> {
  const modules: Record<string, WorkerModule> = {}
  await Promise.all(
    Object.entries(dependencies).map(async ([name, version]) => {
      const specifier = version === 'latest' ? name : `${name}@${version}`
      try {
        modules[name] = { js: await fetchEsmShBundle(normalizeImport(specifier), signal) }
      } catch (error) {
        throw new Error(
          `Failed to fetch dependency ${specifier}: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      }
    })
  )
  return modules
}

/** The bare specifier of a static import declaration (`'lodash'`, `'hono/cors'`), if any */
function importedPackage(statement: string): string | null {
  const specifier = statement.match(/from\s*['"]([^'"]+)['"]|^import\s*['"]([^'"]+)['"]/)
  const source = specifier?.[1] ?? specifier?.[2]
  if (!source || source.startsWith('.') || source.startsWith('/') || source.includes(':')) {
    return null
  }
  const name = source.startsWith('@')
    ? source.split('/').slice(0, 2).join('/')
    : source.split('/')[0]
  return name && parseImportSpecifier(name) ? name : null
}

/** Whether the `imports` globals deprecation has been printed in this isolate */
let importsGlobalsWarned = false

/**
 * The import layer of one evaluation, computed before any template runs.
 *
 * - `statements`: import declarations for the worker's top level - the
 *   user's own (hoisted out of `module` and `script`, where they would be
 *   syntax errors inside the generated blocks) and one namespace import per
 *   `imports` entry.
 * - `preamble`: the `imports` globals aliasing (`lodash` -> `_`, 2.4
 *   behaviour, deprecated).
 * - `dependencies`: what the bundler installs - `dependencies` plus bare
 *   `imports`, plus any package the hoisted imports name that was not
 *   declared (resolved at `latest`, with a warning).
 * - `urls`: `imports` entries that are URLs, fetched as-is in both modes.
 */
export function planImports(options: EvaluateOptions): {
  module: string
  script: string
  statements: string[]
  preamble: string
  dependencies: Record<string, string>
  urls: { index: number; url: string }[]
  warnings: string[]
} {
  const warnings: string[] = []
  const hoistedModule = hoistImports(options.module ?? '')
  const hoistedScript = hoistImports(options.script ?? '')
  const imports = options.imports ?? []
  const { dependencies, urls: urlList } = partitionImports(imports, options.dependencies ?? {})
  const urls = imports
    .map((url, index) => ({ index, url }))
    .filter(({ url }) => urlList.includes(url))

  const statements = [...hoistedModule.imports, ...hoistedScript.imports]
  for (const statement of statements) {
    const name = importedPackage(statement)
    if (name && !(name in dependencies)) {
      dependencies[name] = 'latest'
      warnings.push(
        `import of '${name}' is not declared in dependencies; resolved as latest - pin it: dependencies: { '${name}': '<version>' }`
      )
    }
  }

  const preambleLines: string[] = []
  imports.forEach((specifier, i) => {
    const parsed = parseImportSpecifier(specifier)
    const source = parsed ? parsed.name : `./__external_${i}__.js`
    statements.push(`import * as __import${i}__ from '${source}';`)
    const pkgName = extractPackageName(specifier, i)
    const varName = pkgName === 'lodash' ? '_' : pkgName
    preambleLines.push(
      `globalThis.${varName} = __import${i}__.default || __import${i}__;`,
      `globalThis.pkg = __import${i}__.default || __import${i}__;`
    )
  })
  if (imports.length > 0 && !importsGlobalsWarned) {
    importsGlobalsWarned = true
    console.warn(
      '[ai-evaluate] `imports` exposes packages as globals (`_`, `pkg`), which is deprecated; ' +
        "declare `dependencies` and `import` them: import { chunk } from 'lodash'"
    )
  }

  return {
    module: hoistedModule.code,
    script: hoistedScript.code,
    statements,
    preamble:
      preambleLines.length > 0
        ? `// \`imports\` globals (deprecated)\n${preambleLines.join('\n')}`
        : '',
    dependencies,
    urls,
    warnings,
  }
}

/**
 * A hash of the `env` and `bindings` that a facet gets. It stays loaded, so without this it would
 * keep those of an earlier evaluation. An RPC stub counts only as such: two of them cannot be
 * compared, and the same service has another stub in each isolate of the host.
 */
export function envFingerprint(env: Record<string, unknown>): string {
  const comparable = (value: unknown): unknown => {
    if (typeof value === 'bigint') return { $bigint: String(value) }
    if (value === null || typeof value !== 'object') return value
    if (value instanceof Map) return { $map: [...value].map(comparable) }
    if (value instanceof Set) return { $set: [...value].map(comparable) }
    if (Array.isArray(value)) return value.map(comparable)
    const prototype: unknown = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return value
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, comparable(each)]))
  }
  const parts = Object.keys(env)
    .sort()
    .map((key) => {
      if (isRpcStubLike(env[key])) return [key, 'stub']
      try {
        return [key, 'value', comparable(env[key])]
      } catch {
        // It contains itself
        return [key, 'other']
      }
    })
  return sha256(stableStringify(parts))
}

/** A `WorkerCode` plus the host-side warnings that accompany it */
export interface BuiltWorkerCode {
  code: WorkerCode
  /** Warnings from import resolution, reported to the caller as `warn` logs */
  warnings: string[]
  /**
   * Release what the build registered on the host for this evaluation - the
   * `outboundRpc` interceptor its gateway looks up. Call once the loaded
   * worker is done; a no-op when nothing was registered.
   */
  release(): void
  /**
   * The sandbox's facet, when `options.facet` is set: the `SandboxHost` stub
   * for `sandboxId` (never in the script worker, which has only a door to the
   * facet), the facet's name, and the facet worker spec to `attach` before the
   * script runs (see `runWorker`).
   */
  facet?: { host: SandboxHostStub; name: string; spec: FacetSpec } | undefined
}

/**
 * Build the `WorkerCode` spec for an evaluation - the single object that is
 * both content-addressed (`workerCodeId`) and handed to the loader.
 *
 * Two templates share this path:
 * - without `tests`/`sdk`, the minimal worker (`generateSimpleWorkerCode`);
 * - otherwise the full template (capnweb export RPC, SDK, tests). The
 *   ai-tests binding is optional: without it the worker embeds its own test
 *   runner, and the binding is passed through as `env.TEST` only when present.
 *
 * Imports (see `planImports`) are resolved one of two ways:
 * - with `@cloudflare/worker-bundler` (default, workerd with package
 *   resolution): the generated entry and its `dependencies` are bundled into
 *   one module; `capnweb.js` stays a sibling module;
 * - the esm.sh fallback (`bundler: false`, or the bundler cannot load or
 *   fails): each dependency is fetched from esm.sh as one bundled module and
 *   registered under its bare name.
 * Either way `package.json` (a json module) carries the dependency versions
 * into the content-addressed spec. URL `imports` are fetched as-is on both.
 *
 * Both templates get the same `env`: the allowlisted sandbox env from
 * `buildSandboxEnv` (strings from `options.env`, RPC stubs and cloneable
 * values from `options.bindings`). A value that fails that validator throws a
 * `ValidationError` here, before any loader call.
 *
 * Network policy is `globalOutbound`, set here and enforced by the runtime:
 * `null` for `fetch: false | null`; for `fetch: string[]` or `outboundRpc`
 * (see `outboundPolicy`) a loopback stub of the host worker's
 * `OutboundGateway` entrypoint with the policy in its `props`, which throws
 * `OUTBOUND_GATEWAY_UNAVAILABLE_ERROR` when the host does not export it. The
 * policy also goes into the spec as the `outbound.json` module, so it is part
 * of the content-addressed id. An `outboundRpc` function is registered on the
 * host under an id the gateway resolves; `release()` on the result forgets it.
 *
 * The token of `sdk` never goes into the worker. Another stub of the same entrypoint has it in its
 * `props`, and the SDK in the sandbox sends its requests through that (see `./sdk-credential.ts`).
 *
 * `compatibilityDate` (default `COMPATIBILITY_DATE`), `compatibilityFlags`
 * (default none) and `limits` are passed through as given - they are part of
 * the content-addressed spec. `tails` is a runtime binding, passed through
 * only when present so an absent option and an empty list are the same spec.
 * The `timeout`-derived CPU budget is not added here: it goes on the
 * entrypoint (see `runWorker`) so that it never changes the spec's id.
 *
 * With `facet`, a second spec is built from the same plan: the facet worker
 * (`generateFacetWorkerCode` - the module and its imports exporting the
 * class, no script, no capnweb), content-addressed on the module plus the
 * sandbox identity (`sandbox.json`), so it changes only when the module does
 * and is never shared between sandboxes. It gets the sandbox env (no `TEST`,
 * no host stub) and the same outbound policy. An `outboundRpc` interceptor
 * serves it while an evaluation that has one runs (`lendInterceptor`). The
 * script worker's env additionally carries a stub that leads only to this
 * facet (`facetDoorName`) under `SANDBOX_HOST_BINDING_KEY`, and its modules carry the sandbox
 * identity as `sandbox.json` (`SANDBOX_JSON_MODULE`, `{ sandboxId, facet, door }`)
 * so that its content-addressed id differs per `sandboxId`: the stub is a
 * binding, which `workerCodeId` never hashes, and a `'cached'` isolate bound
 * to one sandbox's stub must never serve another sandbox's script. A host
 * worker without the `SandboxHost` export fails here, closed, before any
 * loader call.
 */
export async function buildWorkerCode(
  options: EvaluateOptions,
  testService?: unknown
): Promise<WorkerCode> {
  return (await buildWorkerCodeWithWarnings(options, testService)).code
}

/** `buildWorkerCode`, with the import-resolution warnings it produced */
export async function buildWorkerCodeWithWarnings(
  options: EvaluateOptions,
  testService?: unknown,
  /** Gets the warnings as they come, for a caller that needs them also when this throws */
  warnings: string[] = [],
  /** Ends the downloads */
  signal: AbortSignal | null = null
): Promise<BuiltWorkerCode> {
  const useSimpleWorker = !options.tests && !options.sdk
  const env = buildSandboxEnv(options)
  const policy = outboundPolicy(options)
  // Resolve the gateway before any fetching: a host that cannot enforce the
  // policy fails here, closed, without having done any work.
  const credential = sdkCredential(options.sdk)
  const gateway = policy || credential ? await loopbackOutboundGateway() : null
  if ((policy || credential) && !gateway) throw new Error(OUTBOUND_GATEWAY_UNAVAILABLE_ERROR)
  // Likewise the SandboxHost namespace, before any fetching or loading
  const facetOptions = options.facet
  const sandboxHosts = facetOptions ? await loopbackSandboxHost() : null
  if (facetOptions && !sandboxHosts) throw new Error(SANDBOX_HOST_UNAVAILABLE_ERROR)
  const spec = {
    compatibilityDate: options.compatibilityDate ?? COMPATIBILITY_DATE,
    compatibilityFlags: options.compatibilityFlags ?? [],
    ...(options.limits !== undefined && { limits: options.limits }),
    ...(options.tails !== undefined && { tails: options.tails }),
  }

  const plan = planImports(options)
  warnings.push(...plan.warnings)
  const externalModules = plan.urls.length > 0 ? await prefetchModules(plan.urls, signal) : {}
  // Caller-supplied modules (`options.modules`, validated): files for the
  // bundler, so the entry can import them, and siblings of the worker either
  // way, so a dynamic `import('./name.js')` resolves at runtime too.
  const extraModules: Record<string, string> = options.modules ?? {}
  const hasDependencies = Object.keys(plan.dependencies).length > 0
  const facet = facetOptions
    ? { binding: facetBindingName(facetOptions), name: facetOptions.class }
    : undefined

  const entry = useSimpleWorker
    ? generateSimpleWorkerCode({
        module: plan.module,
        script: plan.script,
        imports: plan.statements,
        preamble: plan.preamble,
        facet,
      })
    : generateWorkerCode({
        testRunner: testService ? 'rpc' : 'embedded',
        module: plan.module,
        script: plan.script,
        imports: plan.statements,
        preamble: plan.preamble,
        facet,
        ...(options.tests !== undefined && { tests: options.tests }),
        ...(options.sdk !== undefined && { sdk: withoutTokens(options.sdk) }),
      })
  // capnweb is a module so the worker can import it (full template only)
  const siblings: Record<string, string> = useSimpleWorker ? {} : { 'capnweb.js': CAPNWEB_SOURCE }
  const packageJson = hasDependencies
    ? { [PACKAGE_JSON_MODULE]: packageJsonModule(plan.dependencies) }
    : {}
  // Cloudflare Dynamic Workers' loader field is `env`, not `bindings`. The
  // loaded worker reads `env.TEST` (see worker-template/core.ts) only in
  // 'rpc' mode, so the binding is passed through only when present - and
  // never to the simple worker, which has no tests to run on it.
  const loaderEnv: Record<string, unknown> =
    testService && !useSimpleWorker ? { ...env, [TEST_BINDING_KEY]: testService } : { ...env }

  const assemble = (
    entryModule: string,
    entrySiblings: Record<string, string>
  ): Promise<{ mainModule: string; modules: Record<string, string | WorkerModule> }> =>
    assembleWorker(entryModule, {
      dependencies: plan.dependencies,
      bundler: hasDependencies && options.bundler !== false,
      externalModules,
      extraModules,
      siblings: entrySiblings,
      warnings,
      signal,
    })
  const resolved = await assemble(entry, siblings)
  // The facet worker: the same module and imports, exporting the class; no
  // script, no capnweb. Built here so a resolution failure is reported before
  // anything is attached or loaded.
  const facetEntry = facetOptions
    ? generateFacetWorkerCode({
        module: plan.module,
        className: facetOptions.class,
        imports: plan.statements,
        preamble: plan.preamble,
      })
    : null
  const facetResolved = facetEntry ? await assemble(facetEntry, {}) : null

  // The outbound policy: registering the interceptor is the one side effect
  // of this build; the facet block below runs after it and releases the
  // registration if it throws.
  let globalOutbound: null | unknown = null
  let facetOutbound: null | unknown = null
  let outboundModule: Record<string, WorkerModule> = {}
  let facetOutboundModule: Record<string, WorkerModule> = {}
  let release = (): void => {}
  let interceptor: string | undefined
  if (policy && gateway) {
    const props: OutboundGatewayProps = { allowlist: policy.allowlist }
    // The facet outlives the evaluation, so it has an ID that stays the same with the same function
    const { outboundRpc } = options
    const facetId =
      facetOptions && outboundRpc
        ? facetInterceptorId(options.sandboxId ?? '', facetOptions.class, outboundRpc)
        : undefined
    const facetProps: OutboundGatewayProps = {
      allowlist: policy.allowlist,
      ...(facetId !== undefined && { facet: facetId }),
    }
    facetOutbound = gateway({ props: facetProps })
    facetOutboundModule = { [OUTBOUND_JSON_MODULE]: { json: facetProps } }
    if (outboundRpc) {
      const id = registerInterceptor(outboundRpc)
      props.interceptor = interceptor = id
      const giveBack = facetId === undefined ? undefined : lendInterceptor(facetId, outboundRpc)
      release = () => {
        giveBack?.()
        releaseInterceptor(id)
      }
    }
    globalOutbound = gateway({ props })
    outboundModule = { [OUTBOUND_JSON_MODULE]: { json: props } }
  } else if (options.fetch !== false && options.fetch !== null) {
    globalOutbound = undefined
    facetOutbound = undefined
  }
  if (credential && gateway) {
    // A binding of its own, under the same policy: the global fetch() never adds the token
    const blocked = options.fetch === false || options.fetch === null
    const binding = gateway({
      props: {
        allowlist: policy ? policy.allowlist : null,
        ...(blocked && { off: true }),
        ...(interceptor !== undefined && { interceptor }),
        credential,
      },
    }) as object
    noteToken(binding, credential.token)
    loaderEnv[SDK_BINDING_KEY] = binding
  }

  let built: BuiltWorkerCode['facet']
  let scriptEnv: Record<string, unknown> = loaderEnv
  let sandboxModule: Record<string, WorkerModule> = {}
  try {
    if (facetOptions && sandboxHosts && facetResolved) {
      // `sandboxId` is required with `facet` by validateOptions
      const sandboxId = options.sandboxId ?? ''
      const host = sandboxHosts.getByName(sandboxId)
      const facetCode: WorkerCode = {
        mainModule: facetResolved.mainModule,
        // sandbox.json here too: the facet worker is always loader.get(codeId)
        // and its env is not hashed, so without it the isolate loaded for the
        // first sandbox - with that sandbox's env and bindings - would serve every
        // later sandbox attaching the same module (aip-lrjh.5). One facet
        // isolate per sandbox, hot across its evaluations while only the script
        // changes.
        modules: {
          ...facetResolved.modules,
          ...packageJson,
          ...facetOutboundModule,
          [SANDBOX_JSON_MODULE]: {
            json: { sandboxId, facet: facetOptions.class, env: envFingerprint(env) },
          },
        },
        ...spec,
        globalOutbound: facetOutbound,
        env,
      }
      const codeId = workerCodeId(facetCode)
      // The script can get the stub in its env, so that leads only to a door, which attaches
      // nothing. Its name has the ID of the facet worker, and so the network policy: once another
      // evaluation gives the facet another one, this script cannot use it any more.
      const door = facetDoorName(sandboxId, facetOptions.class, codeId)
      // The sandbox identity goes into the script worker's spec: the host stub
      // is a binding, outside the content-addressed id, and this is what keeps
      // a 'cached' isolate from serving another sandbox (SANDBOX_JSON_MODULE).
      sandboxModule = {
        [SANDBOX_JSON_MODULE]: { json: { sandboxId, facet: facetOptions.class, door } },
      }
      built = {
        host,
        name: facetOptions.class,
        spec: {
          code: facetCode,
          codeId,
          className: facetOptions.class,
          ...(facetOptions.id !== undefined && { id: facetOptions.id }),
        },
      }
      scriptEnv = { ...loaderEnv, [SANDBOX_HOST_BINDING_KEY]: sandboxHosts.getByName(door) }
    }
  } catch (error) {
    release()
    throw error
  }

  return {
    code: {
      mainModule: resolved.mainModule,
      modules: { ...resolved.modules, ...packageJson, ...outboundModule, ...sandboxModule },
      ...spec,
      globalOutbound,
      env: scriptEnv,
    },
    warnings,
    release,
    ...(built !== undefined && { facet: built }),
  }
}

/**
 * The error to report when the bundler failed on the caller's own code, not on a package. Another
 * source for the packages cannot help then. It can help when a package does not have an export that
 * the code imports, because the bundler installs only one version of each package.
 */
function sourceError(error: unknown): Error | undefined {
  const { errors } = Object(error) as {
    errors?: { text: string; location?: { file: string; lineText: string } | null }[]
  }
  const own = errors?.find(
    ({ text, location }) =>
      location &&
      !/(?:^|[:/])node_modules\//.test(location.file) &&
      !/^No matching export in "[^"]*\bnode_modules\//.test(text)
  )
  if (!own?.location) return undefined
  return new Error(`SyntaxError: ${own.text} (${own.location.lineText.trim().slice(0, 200)})`)
}

/**
 * Resolve one worker entry into its module set: through the bundler when
 * there are dependencies to install (and `bundler` allows it), else as plain
 * modules with the esm.sh fallback for dependencies. `siblings` are modules
 * the loader provides next to the entry, which the bundler must leave
 * external (`capnweb.js`).
 */
async function assembleWorker(
  entry: string,
  input: {
    dependencies: Record<string, string>
    bundler: boolean
    externalModules: Record<string, string>
    extraModules: Record<string, string>
    siblings: Record<string, string>
    warnings: string[]
    signal: AbortSignal | null
  }
): Promise<{ mainModule: string; modules: Record<string, string | WorkerModule> }> {
  const { dependencies, externalModules, extraModules, siblings, warnings } = input
  const hasDependencies = Object.keys(dependencies).length > 0
  if (input.bundler) {
    try {
      const bundled = await resolveImports({
        entry,
        dependencies,
        files: { ...externalModules, ...extraModules },
        externals: Object.keys(siblings),
      })
      warnings.push(...bundled.warnings.map((warning) => BUNDLER_WARNING + publicText(warning)))
      return {
        mainModule: bundled.mainModule,
        modules: { ...bundled.modules, ...extraModules, ...siblings },
      }
    } catch (error) {
      const mistake = sourceError(error)
      if (mistake) throw mistake
      const reason = publicText(error instanceof Error ? error.message : String(error))
      warnings.push(
        error instanceof BundlerUnavailableError
          ? `${reason}; dependencies resolved from esm.sh instead`
          : `bundler failed (${reason}); dependencies resolved from esm.sh instead`
      )
    }
  }
  // The bundler cannot be aborted, so this can come late
  input.signal?.throwIfAborted()
  const dependencyModules = hasDependencies
    ? await prefetchDependencies(dependencies, input.signal)
    : {}
  return {
    mainModule: 'worker.js',
    modules: {
      'worker.js': entry,
      ...externalModules,
      ...extraModules,
      ...dependencyModules,
      ...siblings,
    },
  }
}

/**
 * Obtain a worker stub for a spec under the requested isolation policy.
 *
 * - `'fresh'` (default): `loader.load(code)` - a new, uncached isolate;
 *   nothing at module scope survives between evaluations.
 * - `'cached'`: `loader.get(workerCodeId(code), () => code)` - the loader
 *   calls the factory only when no isolate with that id is live, so identical
 *   specs share one isolate (one unique worker per distinct spec) and its
 *   module-scope state.
 */
export function loadWorker(
  loader: WorkerLoader,
  code: WorkerCode,
  isolation: Isolation = DEFAULT_ISOLATION
): WorkerStub {
  if (isolation === 'fresh') {
    // Older runtimes have no `load()`. With an id that no other call has, `get()` does the same.
    return typeof loader.load === 'function'
      ? loader.load(code)
      : loader.get(`fresh-${crypto.randomUUID()}`, () => code)
  }
  return loader.get(workerCodeId(code), () => code)
}

/**
 * The CPU budget the loaded worker's entrypoint runs under: `limits.cpuMs`
 * when given, else `timeout`.
 *
 * CPU time never exceeds wall time, so `cpuMs = timeout` cannot cut off a
 * script the timeout would have let finish, and it is the only thing that
 * stops a CPU-bound loop: `AbortSignal.timeout` is never observed by code
 * that does not yield. An explicit `limits.cpuMs` is the caller's choice and
 * is not overridden by `timeout`.
 */
export function entrypointLimits(options: EvaluateOptions, timeout: number): WorkerLimits {
  return { cpuMs: options.limits?.cpuMs ?? timeout }
}

/**
 * Build, load and run the sandbox worker for one evaluation.
 */
async function runWorker(
  options: EvaluateOptions,
  loader: WorkerLoader,
  testService: unknown,
  start: number,
  warnings: string[],
  before: BeforeScript
): Promise<EvaluateResult> {
  const building = buildWorkerCodeWithWarnings(options, testService, warnings, before.signal)
  const { code, release, facet } = await before.wait(building).catch((error: unknown) => {
    building.then(
      (late) => late.release(),
      () => {}
    )
    throw error
  })
  const timeout = options.timeout ?? DEFAULT_TIMEOUT
  let result: EvaluateResult
  try {
    // The facet is attached to the sandbox's SandboxHost before the script
    // can call it; the facet itself starts on its first call. Attaching is
    // one RPC into the Durable Object, which loads the facet worker through
    // its own `loader` binding (a dynamic worker's class cannot cross RPC).
    if (facet) await before.wait(facet.host.attach(facet.name, facet.spec))
    // Nothing may wait between this and the start of the script
    before.assertMayStart()
    const worker = loadWorker(loader, code, options.isolation)
    // Bind the loaded worker's CPU budget to the wall-clock timeout (or the
    // explicit `limits.cpuMs`, see `entrypointLimits`). Limits set on the
    // entrypoint narrow the spec's own `limits` (the lower wins) without
    // changing its content-addressed id, so the same code with different
    // timeouts is still one cached isolate. Cloudflare enforces the limit;
    // open-source workerd (local) accepts and ignores it.
    const entrypoint = worker.getEntrypoint(undefined, {
      limits: entrypointLimits(options, timeout),
    })
    result = await executeWithTimeout(entrypoint, timeout)
  } finally {
    // The gateway's interceptor lives only as long as the evaluation
    release()
  }

  return {
    ...result,
    logs: [...warningLogs(warnings, start), ...result.logs],
    duration: Date.now() - start,
  }
}

/**
 * Create an evaluate function bound to a specific environment
 *
 * Useful for Cloudflare Workers where env is passed to fetch handler.
 *
 * @example
 * ```ts
 * // In a Cloudflare Worker
 * export default {
 *   async fetch(request, env) {
 *     const sandbox = createEvaluator(env)
 *     const result = await sandbox({ script: 'return 1 + 1' })
 *     return Response.json(result)
 *   }
 * }
 * ```
 */
export function createEvaluator(env: SandboxEnv) {
  return (options: EvaluateOptions) => evaluate(options, env)
}
