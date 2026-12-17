/// <reference types="node" />
import { createHash } from 'node:crypto'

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
function validateVersion(v: Version) {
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
    const parsed = JSON.parse(v.data)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('invalid_data')
  }
}
function contentHash(data: string, content: string): string {
  return BigInt('0x' + sha256(JSON.stringify([data,content])).slice(0,16)).toString()
}
export function sealVersion(fields: Omit<Version,'digest'|'h'|'schema'>): Version {
  const row = {...fields,schema:1 as const,h:contentHash(fields.data,fields.content)}
  const sealed = {...row,digest:sha256(canonical(row))}
  validateVersion(sealed)
  return sealed
}
export function verifyVersion(row: Version): void {
  validateVersion(row)
  const {digest,...payload} = row
  if (row.h !== contentHash(row.data,row.content) || digest !== sha256(canonical(payload))) throw Error('digest_mismatch')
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
