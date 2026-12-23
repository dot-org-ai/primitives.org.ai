/**
 * Reads the options of an evaluation once, at the call.
 *
 * A spread and `JSON.stringify()` miss an option that is inherited, comes from a getter of a class,
 * or is not enumerable, and a `toJSON()` can replace it. A lost `fetch: false` would open the
 * network, and lost `limits` would not limit anything.
 */
import type { EvaluateOptions } from './types.js'

/** Every option. The type makes this fail to compile when one is missing. */
const OPTION_NAMES = Object.keys({
  module: true,
  tests: true,
  script: true,
  jsx: true,
  timeout: true,
  limits: true,
  tails: true,
  compatibilityFlags: true,
  compatibilityDate: true,
  env: true,
  bindings: true,
  fetch: true,
  rpc: true,
  outboundRpc: true,
  sdk: true,
  dependencies: true,
  imports: true,
  bundler: true,
  modules: true,
  isolation: true,
  facet: true,
  sandboxId: true,
} satisfies Record<keyof EvaluateOptions, true>) as (keyof EvaluateOptions)[]

/** A plain list. Anything else stays as it is, for `validateOptions()` to refuse. */
const copyList = (value: unknown): unknown => (Array.isArray(value) ? Array.from(value) : value)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const copyRecord = (value: unknown): unknown => (isRecord(value) ? { ...value } : value)

/** `subrequests` is a wrong name, which `validateOptions()` reports */
const LIMIT_NAMES = ['cpuMs', 'subRequests', 'subrequests']

const copyLimits = (value: unknown): unknown =>
  isRecord(value)
    ? Object.fromEntries(
        LIMIT_NAMES.filter((name) => name in value).map((name) => [name, value[name]])
      )
    : value

/** What a caller could still change after the call, while the evaluation starts */
const COPIES: { [Name in keyof EvaluateOptions]?: (value: unknown) => unknown } = {
  fetch: copyList,
  compatibilityFlags: copyList,
  limits: copyLimits,
  env: copyRecord,
  modules: copyRecord,
}

/** The options as plain data properties. Validate the result, not `options`. */
export function readOptions(options: EvaluateOptions): EvaluateOptions {
  const read: Record<string, unknown> = {}
  for (const name of OPTION_NAMES) {
    const value: unknown = options[name]
    if (value !== undefined) read[name] = COPIES[name]?.(value) ?? value
  }
  return read
}
