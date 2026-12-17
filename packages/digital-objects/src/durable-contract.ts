/// <reference types="node" />
import { createHash } from 'node:crypto'
import { versionReader } from './version-schema.js'

export interface Scope {
  tenant: string
  env: string
  ns: string
  branch: string
  variant: string
}
export interface Route extends Scope {
  owner: string
  obj: string
  gen: number
  epoch: number
}
export interface Head extends Route {
  seq: string
  digest: string
}
export interface Delta {
  verb: string
  ref: string
  deleted: 0 | 1
}
export interface Command {
  actor: string
  session: string
  act: string
  step: number
  key: string
  type: string
  id: string
  event: string
  data?: string
  content?: string
  rels?: Delta[]
  deleted?: 0 | 1
  expected?: string
  expectedHead?: Head
  reserve?: { order: string }
}
export interface Receipt extends Head {
  act: string
  step: number
  key: string
  inputHash: string
  result: unknown
}
/** Serializable SQLite owner result, portable to Node and Workers. */
export interface OwnerReceipt extends Receipt {
  result: { order: string, print: number } | { type: string, id: string }
}
export interface ReceiptPage {
  pin: Head
  after: string
  next: string | null
  receipts: OwnerReceipt[]
  evidenceHash: string
}
export interface Version extends Head {
  schema: 1
  prev: string
  ts: number
  actor: string
  session: string
  act: string
  step: number
  source: string
  type: string
  id: string
  event: string
  deleted: 0 | 1
  rels: Delta[]
  data: string
  content: string
  h: string
}

export const ZERO = '0'.repeat(64)
export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

/** Sort object keys recursively. Do not parse and reserialize data, which is raw text. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return '{' + Object.keys(record).sort().map(k => JSON.stringify(k) + ':' + canonical(record[k])).join(',') + '}'
  }
  if (value === null || typeof value === 'boolean' || typeof value === 'string' ||
      (typeof value === 'number' && Number.isFinite(value))) return JSON.stringify(value)
  throw Error('invalid_json')
}

export function scopeKey({tenant,env,ns,branch,variant}: Scope): string {
  return JSON.stringify([tenant,env,ns,branch,variant])
}
export function routeKey(r: Route): string {
  return JSON.stringify([scopeKey(r),r.owner,r.gen,r.epoch,r.obj])
}

function validText(s: unknown): s is string {
  return typeof s === 'string' && !/[\uD800-\uDFFF]/u.test(s)
}
function label(s: unknown): s is string {
  // eslint-disable-next-line no-control-regex -- labels exclude ASCII control codes
  return validText(s) && s.length > 0 && s.length <= 4096 && !/[\u0000-\u001f\u007f]/u.test(s)
}
function uint(n: number, max: number) {
  return Number.isSafeInteger(n) && n >= 0 && n <= max
}
export function validateScope(s: Scope): void {
  if (![s.tenant,s.env,s.ns,s.branch,s.variant].every(label) || /[\s\\?#@]/u.test(s.ns)) throw Error('invalid_scope')
}
export function validateRoute(r: Route): void {
  validateScope(r)
  if (!label(r.obj) || !label(r.owner) || !uint(r.epoch,Number.MAX_SAFE_INTEGER) ||
      !uint(r.gen,0xffffffff)) throw Error('invalid_route')
}
export function validateHead(row: Head): void {
  validateRoute(row)
  if (typeof row.seq !== 'string' || !/^(0|[1-9]\d{0,19})$/.test(row.seq) || BigInt(row.seq) >= 1n << 64n ||
      typeof row.digest !== 'string' || !/^[a-f0-9]{64}$/.test(row.digest) ||
      (row.seq === '0') !== (row.digest === ZERO)) throw Error('invalid_head')
}
const versionKeys = 'act actor branch content data deleted digest env epoch event gen h id ns obj owner prev rels schema seq session source step tenant ts type variant'
function validateV1(v: Version) {
  validateHead(v)
  if (v.schema !== 1 || Object.keys(v).sort().join(' ') !== versionKeys ||
      v.seq === '0' || typeof v.prev !== 'string' || !/^[a-f0-9]{64}$/.test(v.prev) ||
      (v.seq === '1') !== (v.prev === ZERO) || !uint(v.ts,Number.MAX_SAFE_INTEGER) ||
      !uint(v.step,65535) || !uint(v.deleted,1) ||
      ![v.actor,v.act,v.type,v.id,v.event,v.source].every(label) || !validText(v.session) ||
      !validText(v.data) || !validText(v.content) || !Array.isArray(v.rels)) throw Error('invalid_version')
  const seen = new Set<string>()
  for (const rel of v.rels) {
    const key = JSON.stringify([rel.verb,rel.ref])
    if (!label(rel.verb) || !label(rel.ref) || !uint(rel.deleted,1) || (v.deleted && !rel.deleted) ||
        Object.keys(rel).sort().join(',') !== 'deleted,ref,verb' || seen.has(key)) throw Error('invalid_delta')
    seen.add(key)
  }
  if (v.data || !v.deleted) {
    let parsed: unknown
    try { parsed = JSON.parse(v.data) } catch { throw Error('invalid_data') }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('invalid_data')
  }
}
function contentHash(data: string, content: string): string {
  return BigInt('0x' + sha256(JSON.stringify([data,content])).slice(0,16)).toString()
}
export function sealVersion(fields: Omit<Version,'digest'|'h'|'schema'>): Version {
  // A foreign wire record must never be silently rewritten as v1.
  if ('schema' in fields && fields.schema !== 1) throw Error('invalid_version')
  const row = {...fields,schema:1 as const,h:contentHash(fields.data,fields.content)}
  const sealed = {...row,digest:sha256(canonical(row))}
  validateV1(sealed)
  return sealed
}
function readV1(value: unknown): Version {
  const row = value as Version
  validateV1(row)
  const {digest,...payload} = row
  if (row.h !== contentHash(row.data,row.content) || digest !== sha256(canonical(payload))) throw Error('digest_mismatch')
  return row
}

/** Validate the original row before deriving any projection. No coercion or resealing. */
export const readVersion = versionReader<Version>(new Map([[1, readV1]]))

/** Keep the original assertion-only interface for existing consumers. */
export function verifyVersion(row: Version): void {
  readVersion(row)
}

function evidenceHead(head: Head): Head {
  const { tenant, env, ns, branch, variant, owner, obj, gen, epoch, seq, digest } = head
  return { tenant, env, ns, branch, variant, owner, obj, gen, epoch, seq, digest }
}

function checked(ok: unknown): asserts ok {
  if (!ok) throw Error('invalid_receipt_evidence')
}

/**
 * Verify a bounded page against a trusted source pin and contiguous journal.
 * The first previous head is (0,ZERO) on that route. Continue until next is
 * null. An unkeyed checksum alone cannot authenticate a receipt or its input.
 */
export function verifyReceiptPage(page: ReceiptPage, pin: Head, previous: Head, rows: Version[]): void {
  validateHead(pin)
  validateHead(previous)
  checked(Object.keys(page).sort().join(',') === 'after,evidenceHash,next,pin,receipts' &&
    canonical(page.pin) === canonical(evidenceHead(pin)) && routeKey(previous) === routeKey(pin) &&
    previous.seq === page.after && BigInt(previous.seq) <= BigInt(pin.seq) &&
    Array.isArray(rows) && Array.isArray(page.receipts) && rows.length === page.receipts.length &&
    rows.length <= 1000 && (rows.length > 0 || previous.seq === pin.seq))
  let prior = previous
  for (const [i, row] of rows.entries()) {
    verifyVersion(row)
    checked(routeKey(row) === routeKey(pin) && BigInt(row.seq) === BigInt(prior.seq) + 1n &&
      BigInt(row.seq) <= BigInt(pin.seq) && row.prev === prior.digest)
    const receipt = page.receipts[i]!
    checked(receipt && validText(receipt.key) && receipt.key.length && !receipt.key.includes('\0') &&
      typeof receipt.inputHash === 'string' && /^[a-f0-9]{64}$/.test(receipt.inputHash) &&
      receipt.result && typeof receipt.result === 'object')
    let result: OwnerReceipt['result'] = { type: row.type, id: row.id }
    if ('print' in receipt.result) {
      const { order, print } = receipt.result
      checked(!row.deleted && uint(print, Number.MAX_SAFE_INTEGER - 1) && row.rels.length === 1 &&
        row.rels[0]!.verb === 'reservedBy' && !row.rels[0]!.deleted && row.rels[0]!.ref === order &&
        JSON.parse(row.data).next === print + 1)
      result = { order, print }
    }
    const expected: OwnerReceipt = { ...evidenceHead(row), act: row.act, step: row.step,
      key: receipt.key, inputHash: receipt.inputHash, result }
    checked(canonical(receipt) === canonical(expected))
    prior = row
  }
  checked(prior.seq === pin.seq ? page.next === null && prior.digest === pin.digest : page.next === prior.seq)
  const { evidenceHash, ...payload } = page
  checked(evidenceHash === sha256(canonical(payload)))
}

/** For a single isolated scope with IDs unique across types, as required by frozen v1 rels. Its views pack gen:24 + seq:40. */
export function frozenV1(row: Version, scope: Scope) {
  verifyVersion(row)
  if (scopeKey(row) !== scopeKey(scope)) throw Error('scope_mismatch')
  if (row.gen >= 2 ** 24 || BigInt(row.seq) >= 1n << 40n) throw Error('legacy_version_overflow')
  const {ns,branch,type,id,event,ts,actor,session,act,step,source,obj,gen,seq,deleted,rels,data,content,h} = row
  return {ns,branch,type,id,event,ts,actor,session,act,step,source,obj,gen,seq,deleted,
    rels:rels.map(({verb,ref,deleted}) => [verb,ref,deleted] as const),data,content,h}
}
