/**
 * Shared utilities for ai-evaluate
 *
 * Contains constants and helper functions used by both
 * evaluate.ts (Workers) and node.ts (Node.js/Miniflare)
 */

import type { EvaluateResult, WorkerCode } from './types.js'

/**
 * The key under which the loaded worker gets the binding that sends the requests of the SDK with
 * their token (see `./sdk-credential.ts`). Reserved, like `TEST`.
 */
export const SDK_BINDING_KEY = '__ai_evaluate_sdk__'

/**
 * What no name of a model has, but what could change the address of a request: `.` or `..` as a
 * part, an empty part, a query, a fragment, a control character, a backslash, or a `%`.
 */
export const NOT_A_MODEL_NAME = /(^|[/:])\s*\.{1,2}\s*($|[/:])|^\s*\/|\/\s*\/|[\\%?#]|\p{Cc}/u

/** The token of each such binding, for the ID of the worker. The binding does not tell it. */
const tokens = new WeakMap<object, string>()

/** Note the token of a binding, so that a `'cached'` worker is never reused with another token */
export function noteToken(binding: object, token: string): void {
  tokens.set(binding, token)
}

/**
 * Compatibility date for dynamic workers (2026)
 */
export const COMPATIBILITY_DATE = '2026-01-01'

/**
 * Normalize an import specifier to a full URL
 *
 * Supports:
 * - Full URLs: https://esm.sh/lodash@4.17.21 (unchanged)
 * - Bare package names: lodash -> https://esm.sh/lodash
 * - Package with version: lodash@4.17.21 -> https://esm.sh/lodash@4.17.21
 * - Scoped packages: @scope/pkg -> https://esm.sh/@scope/pkg
 */
export function normalizeImport(specifier: string): string {
  // Already a URL - return as-is
  if (specifier.includes('://')) {
    return specifier
  }

  // Bare package name or scoped package - prepend esm.sh
  return `https://esm.sh/${specifier}`
}

/**
 * Normalize an array of import specifiers
 */
export function normalizeImports(imports: string[] | undefined): string[] | undefined {
  if (!imports || imports.length === 0) return imports
  return imports.map(normalizeImport)
}

/**
 * An npm package name, optionally scoped: `lodash`, `@scope/pkg`, `pkg.js`.
 * The npm rules, minus length: lowercase, URL-safe, no leading `.` or `_`.
 */
const PACKAGE_NAME_PATTERN = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/

/**
 * A version, range or tag: `4.17.21`, `^4`, `>=1.2||2.x`, `latest`. Only these characters, because
 * the version goes into a URL, where `/`, `?` or `#` would select another file.
 */
const PACKAGE_VERSION_PATTERN = /^[\w.+^~<>=*|-]+$/

/** Whether a string can be the version of a `dependencies` entry */
export function isPackageVersion(version: string): boolean {
  return PACKAGE_VERSION_PATTERN.test(version)
}

/** A bare import specifier split into its package name and version range */
export interface ImportSpecifier {
  /** Package name, scope included: `lodash`, `@scope/pkg` */
  name: string
  /** Version or range after the last `@` (`4.17.21`, `^4`); `'latest'` when absent */
  version: string
}

/**
 * Parse a bare package specifier - `lodash`, `lodash@4.17.21`, `@scope/pkg`,
 * `@scope/pkg@^1.0.0` - into name and version. Returns `null` for anything
 * that is not a bare specifier: URLs, relative paths, empty or malformed
 * names. Subpaths (`lodash/fp`) are not specifiers of a package to install
 * and are rejected too.
 */
export function parseImportSpecifier(specifier: string): ImportSpecifier | null {
  if (!specifier || specifier.includes('://') || specifier.startsWith('.')) return null
  // The version separator is the last `@` that is not the scope marker
  const at = specifier.lastIndexOf('@')
  const [name, version] =
    at > 0 ? [specifier.slice(0, at), specifier.slice(at + 1)] : [specifier, 'latest']
  if (!isPackageName(name) || !isPackageVersion(version)) return null
  return { name, version }
}

/**
 * Whether a string is a valid npm package name (`lodash`, `@scope/pkg`) - the
 * shape of a `dependencies` key.
 */
export function isPackageName(name: string): boolean {
  return PACKAGE_NAME_PATTERN.test(name)
}

/**
 * Split an `imports` list into what the bundler resolves (bare specifiers,
 * as package.json `dependencies`) and what is fetched as-is (URLs). Order is
 * preserved per group; a bare specifier that is also in `dependencies`
 * keeps the explicit dependency's version.
 */
export function partitionImports(
  imports: readonly string[],
  dependencies: Record<string, string> = {}
): { dependencies: Record<string, string>; urls: string[] } {
  const resolved: Record<string, string> = { ...dependencies }
  const urls: string[] = []
  for (const specifier of imports) {
    const parsed = parseImportSpecifier(specifier)
    if (!parsed) {
      urls.push(specifier)
      continue
    }
    resolved[parsed.name] ??= parsed.version
  }
  return { dependencies: resolved, urls }
}

/**
 * The `package.json` module every worker with dependencies carries. A json
 * module the code never imports; it puts the dependency versions into the
 * content-addressed spec so that `lodash@4.17.21` and `lodash@4.17.20` are
 * two workers even when their bundled bytes happen to agree.
 */
export const PACKAGE_JSON_MODULE = 'package.json'

/** The `package.json` module for a set of dependencies (sorted keys) */
export function packageJsonModule(dependencies: Record<string, string>): {
  json: { dependencies: Record<string, string> }
} {
  const sorted: Record<string, string> = {}
  for (const name of Object.keys(dependencies).sort()) sorted[name] = dependencies[name]!
  return { json: { dependencies: sorted } }
}

/**
 * Extract package name from import specifier for variable naming
 * Supports: lodash, lodash@4.17.21, @scope/pkg, https://esm.sh/lodash
 */
export function extractPackageName(specifier: string, index: number): string {
  let name: string | undefined
  if (specifier.includes('://')) {
    // Full URL - the package path segment(s) of an esm.sh-style URL
    name = specifier.match(/esm\.sh\/(@[^@/]+\/[^@/]+|[^@/]+)/)?.[1]
  } else {
    name = parseImportSpecifier(specifier)?.name
  }
  if (!name) return `pkg${index}`
  // `@scope/pkg-name` -> `scope_pkg_name`: a plain identifier for globalThis
  const identifier = name.replace(/^@/, '').replace(/[^A-Za-z0-9_$]/g, '_')
  return /^[A-Za-z_$]/.test(identifier) ? identifier : `_${identifier}`
}

/**
 * Default sandbox URL for worker fetch requests
 */
export const SANDBOX_URL = 'http://sandbox/execute'

/**
 * Route served by the host worker (see host-worker.ts): POST an
 * `EvaluateOptions` body, receive an `EvaluateResult`.
 */
export const EVALUATE_PATH = '/evaluate'

/**
 * Header of a request for `EVALUATE_PATH`: how many milliseconds the work before the script may
 * take. A duration, because the clocks of two processes can differ. Without it there is no limit.
 */
export const START_LIMIT_HEADER = 'x-ai-evaluate-start-limit-ms'

/** Characters that break a line or change how a terminal shows a text */
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu

/** The most characters of a text to show, because a package can choose the text */
const MAX_PUBLIC_TEXT = 2000

/**
 * The start of an address: a scheme with a slash, a scheme of the network also without one, which
 * `new URL()` accepts, or two slashes. All of it can be percent-encoded, more than once. The first
 * part finds a local address, such as `file:///a.js:10:5`, which stays as it is. With a host, as in
 * `file://me:password@host`, it is not local.
 */
const ADDRESS = (() => {
  const colon = '(?::|%(?:25)*3a)'
  const slash = '(?:[\\\\/]|%(?:25)*(?:2f|5c))'
  const network = '[a-z\\d+.-]*(?:https?|ftp|ssh|(?<![a-z])(?:wss?|git))'
  return new RegExp(
    `(?<local>(?<![\\w+.-])(?:file|virtual):(?![\\\\/]{2}[^\\\\/])[\\\\/]*)|` +
      `[a-z][a-z\\d+.-]+${colon}${slash}|${network}${colon}|${slash}{2}(?=\\S)`,
    'gi'
  )
})()

/** The text up to the last `@`, encoded or not, and the rest of its word */
const UP_TO_LAST_AT = /^.*(?:@|%(?:25)*40)\S*/s

/** A colon after the host without a port, so before it there can be a user and after it a password */
const NO_PORT =
  /(?:[\\/]{2}|^(?:[a-z][a-z\d+.-]*:)?[\\/]*)(?:\[[^\]]*\]|[^:\\/?#[]*):(?!\d*(?::\d+)*:?(?:[\\/?#()"'`,.;\]}<>]|$))/i

/**
 * An address of a service that this package calls, without another address in it. A line and column
 * can follow, as in `:10:5:`.
 */
const OWN_ADDRESS =
  /^https:\/\/(?:registry\.npmjs\.org|esm\.sh)\/(?!.*(?:[:\\]|\/\/)(?!(?:\d+(?::\d+)?)?[:),.'"]*$))/s

/**
 * A text that is safe to show: short, on one line, and without the secrets of the addresses in it.
 * A registry can sign the address of a package archive, or have a password in it.
 *
 * An address comes without its query and fragment. If an `@` is in it or anywhere after it, there can
 * be a password up to there, so `(address)` stands for all of that. This hides too much rather than
 * too little. It also stands for an address with a colon after the host and no port. Only the services
 * that this package calls can have an `@` in the path.
 *
 * It cannot recognise a secret in the path of an address without an `@`.
 */
export function publicText(text: string): string {
  // Only what can be shown needs to be clean, and the rest can be long
  let line = ''
  let end = 0
  for (const { index: start, 0: found } of text.matchAll(CONTROL)) {
    line += text.slice(end, start) + ' '
    end = start + found.length
    if (line.length > MAX_PUBLIC_TEXT) break
  }
  line += text.slice(end)
  const lastAt = UP_TO_LAST_AT.exec(line)?.[0].length ?? 0
  let shown = ''
  let index = 0
  for (const { index: start, 0: found, groups } of line
    .slice(0, MAX_PUBLIC_TEXT)
    .matchAll(ADDRESS)) {
    if (start < index || groups?.['local']) continue
    shown += line.slice(index, start)
    const length = line.slice(start).search(/\s|$/)
    index = start + Math.max(length, found.length)
    const address = decoded(line.slice(start, Math.min(index, MAX_PUBLIC_TEXT)))
    const isOwn = OWN_ADDRESS.test(address ?? '') && line.startsWith('https://', start)
    if (!isOwn && start < lastAt) index = Math.max(index, lastAt)
    const isHidden =
      address === undefined ||
      (!isOwn &&
        (start < lastAt ||
          address.includes('@') ||
          NO_PORT.test(address) ||
          index > MAX_PUBLIC_TEXT))
    shown += isHidden ? '(address)' : address.replace(/[?#].*/s, '').replace(CONTROL, ' ')
  }
  shown += line.slice(index, Math.max(index, MAX_PUBLIC_TEXT))
  const isCut = Math.max(line.length, shown.length) > MAX_PUBLIC_TEXT
  return isCut ? shown.slice(0, MAX_PUBLIC_TEXT) + '…' : shown
}

/** Without percent-encoding, however often it was applied, or `undefined` if that is not possible */
function decoded(text: string): string | undefined {
  try {
    for (;;) {
      const once = decodeURIComponent(text)
      if (once === text) return text
      text = once
    }
  } catch {
    return undefined
  }
}

/** The first 32 bits of the fractional parts of `root` of the first `count` primes */
function primeConstants(count: number, root: (prime: number) => number): Uint32Array {
  const primes: number[] = []
  for (let n = 2; primes.length < count; n++) if (primes.every((p) => n % p !== 0)) primes.push(n)
  return Uint32Array.from(primes, (prime) => (root(prime) % 1) * 2 ** 32)
}

const SHA256_START = primeConstants(8, Math.sqrt)
const SHA256_ROUNDS = primeConstants(64, Math.cbrt)

/**
 * SHA-256 of bytes, or of text as UTF-8, in hexadecimal. Written out because the ids that use it are
 * calculated synchronously: `crypto.subtle` is asynchronous, and `node:crypto` needs a compatibility
 * flag on the host worker.
 */
export function sha256(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
  // The message, a 1 bit, zeros, and the length in bits as 64 bits, in blocks of 64 bytes
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor(bytes.length / 2 ** 29))
  view.setUint32(padded.length - 4, bytes.length * 8)

  const rotate = (x: number, by: number) => (x >>> by) | (x << (32 - by))
  const state = SHA256_START.slice()
  const words = new Uint32Array(64)
  for (let block = 0; block < padded.length; block += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(block + i * 4)
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15]!
      const y = words[i - 2]!
      words[i] =
        words[i - 16]! +
        (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) +
        words[i - 7]! +
        (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10))
    }
    let [a, b, c, d, e, f, g, h] = state as unknown as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number
    ]
    for (let i = 0; i < 64; i++) {
      const t1 =
        h +
        (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) +
        ((e & f) ^ (~e & g)) +
        SHA256_ROUNDS[i]! +
        words[i]!
      const t2 = (rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))
      ;[h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0]
    }
    for (const [i, word] of [a, b, c, d, e, f, g, h].entries()) state[i]! += word
  }
  return Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('')
}

/**
 * Serialize a value to JSON with object keys sorted at every depth, so two
 * specs that differ only in property order serialize identically.
 * `undefined` properties are dropped (as `JSON.stringify` does), so an absent
 * field and an explicitly `undefined` one are the same spec.
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return v
    // Binary modules (`data`, `wasm`) would serialize as `{}`; stand in a
    // digest of the bytes so differing binaries get differing ids.
    if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
      const bytes =
        v instanceof ArrayBuffer
          ? new Uint8Array(v)
          : new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
      return { $bytes: bytes.byteLength, $hash: sha256(bytes) }
    }
    // Without a prototype, so that a key named `__proto__` is a key like any other
    const sorted: Record<string, unknown> = Object.create(null)
    for (const key of Object.keys(v as Record<string, unknown>).sort()) {
      sorted[key] = (v as Record<string, unknown>)[key]
    }
    return sorted
  })
}

/**
 * The parts of a `WorkerCode` spec that define a unique worker.
 *
 * Bindings (`env`, the `globalOutbound` service, `tails`) are excluded: they
 * are attached to the isolate at load time, and hashing them would either
 * fail (RPC stubs are not serializable) or split one worker into many for
 * the same code. Whether outbound fetch is blocked (`globalOutbound: null`)
 * is kept, as it changes what the worker can do.
 */
function workerIdentity(spec: WorkerCode) {
  return {
    mainModule: spec.mainModule,
    modules: spec.modules,
    compatibilityDate: spec.compatibilityDate,
    compatibilityFlags: spec.compatibilityFlags,
    allowExperimental: spec.allowExperimental,
    limits: spec.limits,
    outboundBlocked: spec.globalOutbound === null,
  }
}

/**
 * Content-address a `WorkerCode` spec.
 *
 * Deterministic: the same spec (modules, compatibility date and flags,
 * `allowExperimental`, `limits`, whether outbound fetch is blocked) yields the
 * same id, so the Dynamic Workers loader (`loader.get(id, factory)`) reuses the
 * cached isolate instead of minting a fresh one per call. Any change to those
 * fields changes the id; `env`, `globalOutbound` services and `tails` do not
 * (see `workerIdentity`). One id per unique worker is the cost control under
 * Cloudflare's per-unique-worker/day pricing.
 *
 * What must not be shared across callers of the same code goes into
 * `modules` as a json module instead, so it is hashed: the outbound policy as
 * `outbound.json`, and with a facet the sandbox identity as `sandbox.json`
 * (`SANDBOX_JSON_MODULE`) - a `'cached'` isolate whose env holds sandbox A's
 * `SandboxHost` stub is never handed sandbox B's script.
 *
 * The token of `sdk` must not be in `modules`, which the sandbox can read. It counts through the
 * binding that has it (`noteToken`).
 *
 * Uses a stable (sorted-key) JSON serialization hashed with SHA-256.
 */
export const workerCodeId = (spec: WorkerCode): string => {
  const binding = spec.env?.[SDK_BINDING_KEY]
  const token = Object(binding) === binding ? tokens.get(binding as object) : undefined
  return `sandbox-${sha256(stableStringify({ ...workerIdentity(spec), token }))}`
}

/**
 * Create an error result with consistent structure
 */
export function createErrorResult(error: unknown, start: number): EvaluateResult {
  return {
    success: false,
    logs: [],
    error: error instanceof Error ? error.message : String(error),
    duration: Date.now() - start,
  }
}

/**
 * Process a result from worker execution, adding duration
 */
export function processResult(result: EvaluateResult, start: number): EvaluateResult {
  return {
    ...result,
    duration: Date.now() - start,
  }
}

/**
 * Check if a domain matches a pattern (supports wildcards)
 * @param domain - The domain to check (e.g., 'api.example.com')
 * @param pattern - The pattern to match against (e.g., '*.example.com' or 'api.example.com')
 * @returns true if the domain matches the pattern
 */
export function matchesDomainPattern(domain: string, pattern: string): boolean {
  // Normalize both to lowercase
  const normalizedDomain = domain.toLowerCase()
  const normalizedPattern = pattern.toLowerCase()

  // Exact match
  if (normalizedDomain === normalizedPattern) {
    return true
  }

  // Wildcard pattern: *.example.com
  if (normalizedPattern.startsWith('*.')) {
    const suffix = normalizedPattern.slice(2) // Remove '*.'
    // Any subdomain, and the apex itself: 'api.example.com' and
    // 'example.com' both match '*.example.com'; 'example.com.evil.com' does not
    return normalizedDomain.endsWith('.' + suffix) || normalizedDomain === suffix
  }

  return false
}

/**
 * Check if a URL's domain is in the allowed list
 * @param url - The URL to check
 * @param allowedDomains - List of allowed domains (supports wildcards like '*.example.com')
 * @returns true if the URL's domain is allowed
 */
export function isDomainAllowed(url: string, allowedDomains: string[]): boolean {
  try {
    const parsedUrl = new URL(url)
    const hostname = parsedUrl.hostname

    for (const pattern of allowedDomains) {
      if (matchesDomainPattern(hostname, pattern)) {
        return true
      }
    }

    return false
  } catch {
    // Invalid URL - not allowed
    return false
  }
}
