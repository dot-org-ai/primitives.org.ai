// No I/O, clocks, adapters or signing authority. Trust in the inputs is the caller's job.
export function canonical(value, seen = new Set()) {
  if (value === null || ['boolean', 'string'].includes(typeof value)) return value
  // JSON.parse can collapse distinct sequence numbers before comparison.
  if (Number.isInteger(value) && !Number.isSafeInteger(value))
    throw Error('Use a decimal string for an unsafe JSON integer')
  if (Number.isFinite(value)) return value
  if (typeof value !== 'object' || seen.has(value)) throw Error('Expected acyclic JSON data')
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      if (Reflect.ownKeys(value).length !== value.length + 1)
        throw Error('Expected a dense JSON array')
      return Array.from(value, (entry) => canonical(entry, seen))
    }
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) throw Error('Expected a JSON object')
    const keys = Object.keys(value).sort()
    if (keys.length !== Reflect.ownKeys(value).length) throw Error('Expected enumerable JSON keys')
    return Object.fromEntries(keys.map((key) => [key, canonical(value[key], seen)]))
  } finally {
    seen.delete(value)
  }
}

function index(rows, field) {
  if (!Array.isArray(rows)) throw Error('Expected an array of ' + field + ' records')
  const result = new Map()
  for (const row of rows) {
    const id = row?.id
    if (typeof id !== 'string' || !id.trim() || id.trim() !== id || result.has(id)) {
      throw Error('Missing or duplicate ' + field + ' id')
    }
    if (!Object.hasOwn(row, field)) throw Error('Missing ' + field + ' for ' + id)
    result.set(id, canonical(row[field]))
  }
  return result
}

// Keep scoped rows out of the older comparison paths even if the header was removed.
export function scoped(bundle) {
  if (!bundle || typeof bundle !== 'object') return false
  if (Object.hasOwn(bundle, 'scope') || Object.hasOwn(bundle, 'subject')) return true
  return [bundle.claims, bundle.observations].some(
    (rows) => Array.isArray(rows) && rows.some((row) => row && Object.hasOwn(row, 'binding'))
  )
}

/** Exact JSON evidence replay. Unsupported input is an error, never a passing verdict. */
export function verify(bundle) {
  if (scoped(bundle))
    throw Error('Scoped replay requires replaySubject with a trusted subject and profile')
  const { claims, observations } = bundle
  const required = index(claims, 'expected')
  if (!required.size) throw Error('No required claims')
  const actuals = index(observations, 'actual')
  for (const id of actuals.keys()) {
    if (!required.has(id)) throw Error('Unknown observation ' + id)
  }
  const checks = Array.from(required, ([id, expected]) => {
    if (!actuals.has(id)) return { id, expected, status: 'inconclusive' }
    const actual = actuals.get(id)
    return {
      id,
      expected,
      actual,
      status: JSON.stringify(expected) === JSON.stringify(actual) ? 'pass' : 'fail',
    }
  })
  return { ...summarize(checks), checks }
}

// The same precedence applies to individual claims and whole properties.
export function summarize(checks) {
  const status = checks.some((c) => c.status === 'fail')
    ? 'fail'
    : checks.some((c) => c.status === 'inconclusive')
    ? 'inconclusive'
    : 'pass'
  return { attested: false, status, passed: status === 'pass' }
}
