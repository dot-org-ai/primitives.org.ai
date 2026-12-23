/**
 * Reads the options of an evaluation once, at the call.
 *
 * A spread and `JSON.stringify()` miss an option that is inherited, comes from a getter of a class,
 * or is not enumerable, and a `toJSON()` can replace it. A lost `fetch: false` would open the
 * network, and lost `limits` would not limit anything.
 */
import type { EvaluateOptions } from './types.js'
import { assertOptionsObject } from './validation.js'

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

/**
 * A plain list, copied by index because a list can have an iterator of its own. Anything else stays
 * as it is, for `validateOptions()` to refuse.
 */
const copyList = (value: unknown): unknown =>
  Array.isArray(value)
    ? Array.from({ length: value.length }, (_, index): unknown => value[index])
    : value

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const copyRecord = (value: unknown): unknown => (isRecord(value) ? { ...value } : value)

/** Without the entries that are `undefined`, as in `{ lodash: useIt ? '4' : undefined }` */
const copyDefined = (value: unknown): unknown =>
  isRecord(value)
    ? Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined))
    : value

/** `subrequests` is a wrong name, which `validateOptions()` reports */
const LIMIT_NAMES = ['cpuMs', 'subRequests', 'subrequests']

/** The known limits, however they are given, and the unknown names, for the runtime to judge */
const copyLimits = (value: unknown): unknown => {
  if (!isRecord(value)) return value
  const names = [...Object.keys(value), ...LIMIT_NAMES.filter((name) => name in value)]
  return Object.fromEntries(
    [...new Set(names)].filter((name) => name !== 'toJSON').map((name) => [name, value[name]])
  )
}

/** What a caller could still change after the call, while the evaluation starts */
const COPIES: { [Name in keyof EvaluateOptions]?: (value: unknown) => unknown } = {
  fetch: copyList,
  compatibilityFlags: copyList,
  limits: copyLimits,
  env: copyRecord,
  modules: copyDefined,
  dependencies: copyDefined,
}

/** The options as plain data properties. Validate the result, not `options`. */
export function readOptions(options: EvaluateOptions): EvaluateOptions {
  assertOptionsObject(options)
  const read: Record<string, unknown> = {}
  for (const name of OPTION_NAMES) {
    const value: unknown = options[name]
    if (value !== undefined) read[name] = COPIES[name]?.(value) ?? value
  }
  return read
}
