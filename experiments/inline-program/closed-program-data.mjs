// Shared data-only boundary for the small independently checked queue profiles.
export function exactProgramData(actual, expected) {
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length &&
    expected.every((item, i) => exactProgramData(actual[i], item))
  if (expected && typeof expected === 'object') return actual && typeof actual === 'object' && !Array.isArray(actual) &&
    Object.keys(actual).length === Object.keys(expected).length &&
    Object.keys(expected).every(key => Object.hasOwn(actual, key) && exactProgramData(actual[key], expected[key]))
  return Object.is(actual, expected)
}
export const boundedProgramNumber = value => Number.isInteger(value) && value >= 0 && value <= 9999 && !Object.is(value, -0)
export function decodeCompactProgram(bytes, fail, limit = 4096) {
  if (!ArrayBuffer.isView(bytes) || !(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > limit) fail('byte bound')
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    const packet = JSON.parse(text)
    if (JSON.stringify(packet) !== text) fail('non-compact JSON')
    return packet
  } catch { fail('expected compact UTF-8 JSON') }
}
