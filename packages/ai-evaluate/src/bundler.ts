/**
 * Dependency resolution for sandbox code
 *
 * Sandboxed `module` / `script` code may `import` npm packages declared in
 * `dependencies` (package.json style). Inside workerd, `@cloudflare/worker-bundler`
 * resolves them against the npm registry and bundles them into the worker's
 * entry module with esbuild-wasm, so the code that reaches the loader has no
 * bare specifiers left. That is the primary path: real packages, real
 * versions, CommonJS interop, no CDN in the loop.
 *
 * The bundler only loads where the module loader resolves packages
 * (a wrangler-bundled deployment, `@cloudflare/vitest-pool-workers`). The
 * local Miniflare host of `ai-evaluate/node` gets the same `evaluate()` as a
 * plain module graph and cannot import it, and Node itself lacks the
 * `WebAssembly.Module` import esbuild-wasm needs. There, and with
 * `bundler: false`, `evaluate()` falls back to fetching each dependency from
 * esm.sh as one bundled module and registering it under its bare name
 * (see `prefetchDependencies` in evaluate.ts), so the same `import` syntax
 * keeps working.
 *
 * Two caches, scoped to the isolate that runs `evaluate()`:
 * - resolved worker modules, keyed by the full input (entry, files,
 *   dependencies), so repeated evaluations of the same code never rebuild;
 * - installed `node_modules`, keyed by the dependencies alone, so a new entry
 *   over the same packages bundles without touching the registry.
 * Every caller of the host shares them, so the keys are SHA-256 of the whole input,
 * and the total size is limited as well as the number of entries. An install that
 * a caller's own `node_modules/` files could have changed is not kept, and neither
 * is anything that came with a warning: a download that failed once would otherwise
 * fail for every later caller. Source maps, Markdown and type declarations are left
 * out of a kept install, because they are more than half of many packages. A program
 * that imports one of them gets a new install, which then keeps that file.
 *
 * Known bundler limits (0.2.x, experimental): flat `node_modules` (one
 * version per package), text-only tarball extraction (no `.wasm` / `.node`),
 * no PAX tar headers (paths over 100 characters are dropped).
 */

import type { WorkerModule } from './types.js'
import { sha256, stableStringify } from './shared.js'

/** The bundler's entry module name; also the `mainModule` it hands back when bundling */
export const BUNDLER_ENTRY = 'index.js'

// The slice of `@cloudflare/worker-bundler` this module uses. Written out here because
// the bundler's own declarations need the global types of Cloudflare Workers.

/** The files the bundler reads and writes */
export interface BundlerFileSystem {
  read(path: string): string | null
  write(path: string, content: string | { data: Uint8Array<ArrayBuffer> }): void
  delete(path: string): void
  list(prefix?: string): string[]
  flush(): Promise<void>
}

/** What `resolveImports` passes to the bundler */
export interface BundlerOptions {
  files: BundlerFileSystem
  entryPoint: string
  bundle: boolean
  externals: string[]
}

/** What `resolveImports` reads from the bundler's result */
export interface BundlerResult {
  mainModule: string
  modules: Record<string, string | WorkerModule>
  warnings?: string[] | undefined
}

export type CreateWorker = (options: BundlerOptions) => Promise<BundlerResult>

/** Input to `resolveImports` */
export interface ResolveImportsOptions {
  /** The worker's entry module, plain JavaScript, importing packages by bare name */
  entry: string
  /** package.json `dependencies`: package name -> version or range */
  dependencies: Record<string, string>
  /**
   * Further source files, bundled with the entry when it imports them by
   * relative path (`./__external_0__.js`).
   */
  files?: Record<string, string> | undefined
  /**
   * Bare specifiers the bundler must leave as they are: sibling modules the
   * loader provides (`capnweb.js`). `cloudflare:*` is always external.
   */
  externals?: readonly string[] | undefined
  /**
   * `false` keeps the module structure (sucrase + naive resolution, no
   * esbuild) instead of bundling into one file. Default: bundle.
   */
  bundle?: boolean | undefined
  /** The bundler to use; default: `@cloudflare/worker-bundler` loaded on demand */
  createWorker?: CreateWorker | undefined
}

/** What `resolveImports` returns: the worker's resolved module map */
export interface ResolvedImports {
  mainModule: string
  modules: Record<string, string | WorkerModule>
  /** Bundler warnings (install failures, unresolved subpaths); surfaced as `warn` logs */
  warnings: string[]
  /** Served from the resolved-modules cache (no bundler call) */
  cached: boolean
}

/** Thrown by `resolveImports` when the bundler cannot be loaded in this runtime */
export class BundlerUnavailableError extends Error {
  constructor(reason: string) {
    super(`@cloudflare/worker-bundler is not available in this runtime: ${reason}`)
    this.name = 'BundlerUnavailableError'
  }
}

/**
 * An in-memory `FileSystem` for the bundler with an optional read-through
 * base. Writes and deletes stay in this layer, so one installed `node_modules`
 * (the base) serves many builds, each writing its own entry on top, without
 * a build seeing another's files.
 */
export class MemoryFiles implements BundlerFileSystem {
  private readonly files = new Map<string, string>()
  private readonly deleted = new Set<string>()
  /** The rarely needed files of packages that a build asked for in this layer, found or not */
  readonly rareReads = new Set<string>()

  constructor(
    private readonly base: MemoryFiles | null = null,
    seed: Record<string, string> = {},
    /** The rarely needed files that were installed and are not kept in this layer */
    readonly leftOut: ReadonlySet<string> = new Set()
  ) {
    for (const [path, content] of Object.entries(seed)) this.files.set(path, content)
  }

  read(path: string): string | null {
    if (isRarelyNeeded(path)) this.rareReads.add(path)
    return this.find(path)
  }

  /** Reads without a record, so that a base that many builds share does not grow */
  private find(path: string): string | null {
    const own = this.files.get(path)
    if (own !== undefined) return own
    if (this.deleted.has(path)) return null
    return this.base?.find(path) ?? null
  }

  write(path: string, content: string | { data: Uint8Array }): void {
    // Binary entries (the bundler never writes them for npm installs) are
    // stored as text; the base contract is `read(): string | null`.
    this.files.set(path, typeof content === 'string' ? content : decodeUtf8(content.data))
    this.deleted.delete(path)
  }

  delete(path: string): void {
    this.files.delete(path)
    if (this.base?.find(path) !== null && this.base !== null) this.deleted.add(path)
  }

  list(prefix?: string): string[] {
    const names = new Set<string>()
    for (const path of this.base?.list(prefix) ?? []) {
      if (!this.deleted.has(path)) names.add(path)
    }
    for (const path of this.files.keys()) {
      if (prefix === undefined || path.startsWith(prefix)) names.add(path)
    }
    return [...names]
  }

  flush(): Promise<void> {
    return Promise.resolve()
  }

  /** The memory this layer (not the base) takes, with two bytes for each character */
  get bytes(): number {
    let characters = 0
    for (const [path, content] of this.files) characters += path.length + content.length
    for (const path of this.leftOut) characters += path.length
    return characters * 2
  }

  /** Whether this layer (not the base) holds this file */
  has(path: string): boolean {
    return this.files.has(path)
  }

  /** Whether this layer (not the base) holds any file under `prefix` */
  hasOwn(prefix: string): boolean {
    for (const path of this.files.keys()) if (path.startsWith(prefix)) return true
    return false
  }

  /**
   * A new, base-less layer holding only this layer's packages: what one build
   * installed, without that build's own sources. It has the rarely needed files
   * that `needed` accepts, and only the names of the others.
   */
  installed(needed: (path: string) => boolean): MemoryFiles {
    const seed: Record<string, string> = {}
    const leftOut = new Set<string>()
    for (const [path, content] of this.files) {
      if (!path.startsWith('node_modules/')) continue
      if (isRarelyNeeded(path) && !needed(path)) leftOut.add(path)
      else seed[path] = content
    }
    return new MemoryFiles(null, seed, leftOut)
  }
}

/** Whether a file of a package is one that programs seldom import: a source map, Markdown or types */
function isRarelyNeeded(path: string): boolean {
  return path.startsWith('node_modules/') && /\.(?:map|md|d\.[cm]?ts)$/i.test(path)
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

/** The memory that text and binary data take, with two bytes for each character */
function sizeOf(value: unknown): number {
  if (typeof value === 'string') return value.length * 2
  if (typeof value !== 'object' || value === null) return 0
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value.byteLength
  if (value instanceof MemoryFiles) return value.bytes
  if (Array.isArray(value)) return value.reduce<number>((total, item) => total + sizeOf(item), 0)
  return Object.entries(value).reduce((total, [key, item]) => total + sizeOf(key) + sizeOf(item), 0)
}

/** A cache that forgets its oldest entries past a number of entries or a total size */
export class BoundedCache<V> {
  private readonly entries = new Map<string, { value: V; bytes: number }>()
  /** The size of all entries */
  bytes = 0

  constructor(private readonly limits: { entries: number; bytes: number }) {}

  get(key: string): V | undefined {
    return this.entries.get(key)?.value
  }

  /** Store a value, unless it is over the limit by itself */
  set(key: string, value: V): void {
    this.delete(key)
    const bytes = sizeOf(value)
    if (bytes > this.limits.bytes) return
    this.entries.set(key, { value, bytes })
    this.bytes += bytes
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.limits.entries && this.bytes <= this.limits.bytes) break
      this.delete(oldest)
    }
  }

  clear(): void {
    this.entries.clear()
    this.bytes = 0
  }

  private delete(key: string): void {
    this.bytes -= this.entries.get(key)?.bytes ?? 0
    this.entries.delete(key)
  }
}

const MiB = 1024 * 1024

/** Resolved module maps by full input; one entry per distinct evaluation code */
const resolvedCache = new BoundedCache<ResolvedImports>({ entries: 64, bytes: 16 * MiB })

/** Installed `node_modules` layers by dependencies. An isolate has 128 MB for everything. */
const installedCache = new BoundedCache<MemoryFiles>({ entries: 8, bytes: 32 * MiB })

/** An id for a set of dependencies, to compare or label them */
export function dependenciesHash(dependencies: Record<string, string>): string {
  return sha256(stableStringify(dependencies))
}

/** Drop both caches (tests) */
export function clearBundlerCache(): void {
  resolvedCache.clear()
  installedCache.clear()
}

/** Whether this runtime is workerd - the only place the bundler's wasm import resolves */
function isWorkersRuntime(): boolean {
  const { navigator } = globalThis as { navigator?: { userAgent?: unknown } }
  return navigator?.userAgent === 'Cloudflare-Workers'
}

let bundlerImport: Promise<CreateWorker> | null = null

/**
 * Load `@cloudflare/worker-bundler` once per isolate.
 *
 * Outside workerd the package installs from the registry and only then fails
 * at esbuild initialisation, so the runtime is checked first and no network
 * is touched. Inside workerd without package resolution (the Miniflare host
 * running a plain module graph) the import itself rejects; that outcome is
 * memoised so every evaluation does not retry it.
 */
export function loadBundler(): Promise<CreateWorker> {
  bundlerImport ??= (async () => {
    if (!isWorkersRuntime()) {
      throw new BundlerUnavailableError('not the Cloudflare Workers runtime (workerd)')
    }
    try {
      const { createWorker } = await import('@cloudflare/worker-bundler')
      return createWorker
    } catch (error) {
      throw new BundlerUnavailableError(
        `the package cannot be imported here (${
          error instanceof Error ? error.message : String(error)
        })`
      )
    }
  })()
  return bundlerImport
}

/**
 * Replace the bundler this isolate uses (tests): a stand-in `createWorker`,
 * or `null` to go back to loading `@cloudflare/worker-bundler` on demand.
 */
export function overrideBundler(createWorker: CreateWorker | null): void {
  bundlerImport = createWorker ? Promise.resolve(createWorker) : null
}

/**
 * Resolve the bare imports of an entry module into loader-ready modules.
 *
 * Writes `package.json` (from `dependencies`), the entry and any extra
 * `files` into an in-memory filesystem layered over the cached install for
 * these dependencies, then runs the bundler with `externals` left unresolved.
 * The result is `{ mainModule, modules }` to merge into a `WorkerCode`, plus
 * the bundler's warnings. Both caches are consulted first (see the module
 * comment).
 *
 * @throws BundlerUnavailableError when the bundler cannot load in this runtime
 * @throws Error from the bundler itself (unresolvable import, registry error)
 */
export async function resolveImports(options: ResolveImportsOptions): Promise<ResolvedImports> {
  const { entry, dependencies, files = {}, externals = [], bundle = true } = options
  const resolvedKey = sha256(stableStringify({ entry, dependencies, files, externals, bundle }))
  const hit = resolvedCache.get(resolvedKey)
  if (hit) return { ...hit, cached: true }

  const createWorker = options.createWorker ?? (await loadBundler())
  const depsKey = dependenciesHash(dependencies)
  const build = async (base: MemoryFiles | null) => {
    const fs = new MemoryFiles(base, {
      ...files,
      'package.json': JSON.stringify({ dependencies }),
      [BUNDLER_ENTRY]: entry,
    })
    const result = await createWorker({
      files: fs,
      entryPoint: BUNDLER_ENTRY,
      bundle,
      externals: ['cloudflare:workers', ...externals],
    })
    return { fs, result }
  }

  const cached = installedCache.get(depsKey) ?? null
  let installed = cached
  let { fs, result } = await build(installed)
  // The bundler leaves an import that it cannot find in the code, without an error. Install again
  // when the file is one that the cache left out.
  if (
    installed &&
    [...fs.rareReads].some((path) => cached?.leftOut.has(path) && fs.read(path) === null)
  ) {
    installed = null
    ;({ fs, result } = await build(installed))
  }

  // First build for these dependencies: keep what it installed - only
  // node_modules, never this build's entry, package.json or `files` - as the
  // base for the next one, which writes its own sources on top.
  const suppliesPackages = Object.keys(files).some((path) => path.startsWith('node_modules/'))
  const warnings = result.warnings ?? []
  if (!installed && !suppliesPackages && warnings.length === 0 && fs.hasOwn('node_modules/')) {
    const { rareReads } = fs
    installedCache.set(
      depsKey,
      fs.installed((path) => rareReads.has(path) || cached?.has(path) === true)
    )
  }

  const resolved: ResolvedImports = {
    mainModule: result.mainModule,
    modules: result.modules,
    warnings,
    cached: false,
  }
  if (warnings.length === 0) resolvedCache.set(resolvedKey, resolved)
  return resolved
}
