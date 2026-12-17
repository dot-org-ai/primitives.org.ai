import type { Delta, Head, Route } from './durable-contract.js'

// SQLite stores strings as UTF-8. An unpaired surrogate would alias U+FFFD.
export function validText(value: unknown): value is string {
  return typeof value === 'string' && !/[\uD800-\uDFFF]/u.test(value)
}

export function validKey(value: unknown): value is string {
  return validText(value) && value.length > 0 && !value.includes('\0')
}

// Journal labels are bounded. Idempotency keys and free text have separate rules.
export function validLabel(value: unknown): value is string {
  // eslint-disable-next-line no-control-regex -- labels exclude ASCII control codes
  return validText(value) && value.length > 0 && value.length <= 4096 && !/[\u0000-\u001f\u007f]/u.test(value)
}

export function validDeltas(rels: Delta[], deleted: 0 | 1 = 0): boolean {
  const seen = new Set<string>()
  for (const rel of rels) {
    if (!rel || !validLabel(rel.verb) || !validLabel(rel.ref) ||
        (rel.deleted !== 0 && rel.deleted !== 1) || (deleted && !rel.deleted) ||
        Object.keys(rel).sort().join(',') !== 'deleted,ref,verb') return false
    const key = JSON.stringify([rel.verb, rel.ref])
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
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
