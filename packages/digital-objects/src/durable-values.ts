import type { Head, Route } from './durable-contract.js'

// SQLite stores strings as UTF-8. An unpaired surrogate would alias U+FFFD.
export function validText(value: unknown): value is string {
  return typeof value === 'string' && !/[\uD800-\uDFFF]/u.test(value)
}

export function validKey(value: unknown): value is string {
  return validText(value) && value.length > 0 && !value.includes('\0')
}

// Journal positions are canonical decimal UInt64 strings, including over RPC.
export function validSequence(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value) && BigInt(value) < 1n << 64n
}

export function validDocument(text: unknown): boolean {
  if (!validText(text)) return false
  try {
    const data: unknown = JSON.parse(text)
    return !!data && typeof data === 'object' && !Array.isArray(data)
  } catch {
    // JSON.parse diagnostics may contain private document data.
    return false
  }
}

// A receipt or a version can serve as a head. Keep only the pinned fields.
export function headAt(route: Route, seq: string, digest: string): Head {
  const { tenant, env, ns, branch, variant, owner, gen, epoch, obj } = route
  return { tenant, env, ns, branch, variant, owner, gen, epoch, obj, seq, digest }
}
