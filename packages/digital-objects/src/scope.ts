/**
 * The partition that a trusted host selects before a caller supplies any ID.
 *
 * Hosts derive a scope from deployment configuration or an authenticated grant.
 * Never build one from request input.
 */
import { validLabel } from './durable-values.js'
import { DigitalObjectsError } from './errors.js'

export interface Scope {
  tenant: string
  env: string
  ns: string
  branch: string
  variant: string
}

/** Authority over one scope, supplied by the host that authenticated the caller. */
export interface ScopeGrant {
  scope: Scope
  /** Report whether access still holds. It runs before every operation. */
  authorize?: () => boolean | Promise<boolean>
}

/** Encode a scope as JSON, so that no label can imitate the boundary between two labels. */
export function scopeKey({ tenant, env, ns, branch, variant }: Scope): string {
  return JSON.stringify([tenant, env, ns, branch, variant])
}

export function validateScope(s: Scope): void {
  if (![s.tenant, s.env, s.ns, s.branch, s.variant].every(validLabel) || /[\s\\?#@]/u.test(s.ns))
    throw Error('invalid_scope')
}

/** Validate an untyped configuration value and name the durable owner for its scope. */
export function scopeName(value: unknown): string {
  if (typeof value !== 'object' || value === null) throw Error('missing_scope')
  const { tenant, env, ns, branch, variant } = value as Scope
  const scope = { tenant, env, ns, branch, variant }
  validateScope(scope)
  return scopeKey(scope)
}

/** Read the grant's access check now. The returned function runs it and accepts only true. */
function bindAccess(authorize: ScopeGrant['authorize']): () => Promise<boolean> {
  if (authorize !== undefined && typeof authorize !== 'function') throw Error('invalid_grant')
  return async () => !authorize || (await authorize()) === true
}

/**
 * Fix the grant's scope now and check its current access before each operation.
 * The returned function resolves to the owner's name or rejects.
 */
export function bindScope(grant: ScopeGrant | undefined): () => Promise<string> {
  const name = scopeName(grant?.scope)
  const allowed = bindAccess(grant?.authorize)
  return async () => {
    if (!(await allowed())) throw Error('scope_denied')
    return name
  }
}

/** A Durable Object binding in which each scope has its own object. */
export interface ScopeOwners<Owner> {
  idFromName(name: string): unknown
  get(id: never): Owner
}

/**
 * Calls the object through one stub, so that calls arrive in order. A stub can stay broken
 * after a failure, for example when the object is reset, so the next call takes a new one.
 * The failed call is not repeated, because it may have had an effect.
 */
function lasting<Owner>(get: () => Owner): Owner {
  let stub: Owner | undefined
  const call = async (method: string, args: unknown[]) => {
    const used = (stub ??= get())
    try {
      return await (used as Record<string, (...args: unknown[]) => unknown>)[method]!(...args)
    } catch (error) {
      if (stub === used) stub = undefined
      throw error
    }
  }
  return new Proxy({} as Owner & object, {
    // It is no promise, though it is resolved from one
    get: (_, method) =>
      typeof method === 'string' && method !== 'then'
        ? (...args: unknown[]) => call(method, args)
        : undefined,
  })
}

/**
 * Like {@link bindScope}, but the returned function resolves to the Durable Object that
 * owns the scope. Only its methods can be used. They stay usable after a call has failed.
 * `binding` tells a host without the binding what to configure.
 */
export function bindOwner<Owner>(
  owners: ScopeOwners<Owner> | undefined,
  grant: ScopeGrant | undefined,
  binding: string
): () => Promise<Owner> {
  const resolve = bindScope(grant)
  if (!owners) throw Error(`missing_owner: bind ${binding}`)
  let owner: Owner | undefined
  return async () => {
    const name = await resolve()
    return (owner ??= lasting(() => owners.get(owners.idFromName(name) as never)))
  }
}

interface EntryWriter {
  put(entries: Record<string, unknown>): Promise<void>
}

/** Whether storage refused a value or a row for its size. The second text is that of objects without SQLite. */
export function isTooLarge(error: unknown): boolean {
  return /SQLITE_TOOBIG|Values cannot be larger than/.test(String(error))
}

/** The error for an entry that is too large. It names the entry, whose key can be long itself. */
export function tooLarge(key: string): Error {
  const name = key.length > 200 ? `${key.slice(0, 200)}…` : key
  return Error(`The stored entry "${name}" would be too large, so nothing was changed`)
}

type Entries = [key: string, value: unknown][]

/**
 * A key for the check below, which leaves nothing stored under it. No host would choose the control
 * character DEL. It has one byte, as local storage limits a key and its value together.
 */
const SIZE_CHECK = '\u007f'
const MAX_KEY_BYTES = 2048

/**
 * Refuse entries that are too large for an object without SQLite. Its storage checks them in a put(),
 * but not within a transaction, which then fails after the caller has heard that it succeeded.
 */
async function checkSizes(owner: object, entries: Entries): Promise<void> {
  const storage = owner as DurableObjectStorage
  try {
    // Only an object without SQLite refuses this. A stand-in for tests has no `sql`.
    void storage.sql?.databaseSize
    return
  } catch {
    // Check below
  }
  for (const [key] of entries)
    if (new TextEncoder().encode(key).length > MAX_KEY_BYTES) throw tooLarge(key)
  // Nothing may wait before the delete. Storage then takes all of this as one write, the delete.
  const checks = Promise.allSettled(entries.map(([, value]) => storage.put(SIZE_CHECK, value)))
  const removed = storage.delete(SIZE_CHECK)
  for (const [i, check] of (await checks).entries()) {
    if (check.status === 'fulfilled') continue
    await removed
    throw isTooLarge(check.reason) ? tooLarge(entries[i]![0]) : check.reason
  }
  await removed
}

/**
 * Write entries within a transaction. If one is too large, the error names it, and the transaction
 * has to end with that error. Pass the `storage` of the transaction too: without it, an object
 * without SQLite does not notice an entry that is too large.
 */
export async function putEntries(
  tx: EntryWriter,
  entries: Entries,
  storage?: object
): Promise<void> {
  if (storage) await checkSizes(storage, entries)
  // One call accepts 128 keys
  for (let i = 0; i < entries.length; i += 128) {
    const some = entries.slice(i, i + 128)
    try {
      await tx.put(Object.fromEntries(some))
    } catch (error) {
      if (!isTooLarge(error)) throw error
      // Storage does not say which one it was
      for (const [key, value] of some) {
        await tx.put({ [key]: value }).catch((cause: unknown) => {
          throw isTooLarge(cause) ? tooLarge(key) : cause
        })
      }
      throw error
    }
  }
}

/**
 * Store all entries or none. Without a transaction, the entries before one that is too
 * large stay written, even within a single `put()`. The error names an entry that is too large.
 */
export async function putAll(
  storage: { transaction(write: (tx: EntryWriter) => Promise<void>): Promise<void> },
  entries: Entries
): Promise<void> {
  await storage.transaction((tx) => putEntries(tx, entries, storage))
}

/**
 * What an owner's method returns when it can refuse. An exception would break the
 * caller's stub, so a refusal travels as data until {@link accepted} throws it.
 */
export type Answer<T> = { value: T } | { denied: string }

export function accepted<T>(answer: Answer<T>): T {
  if ('denied' in answer) throw Error(answer.denied)
  return answer.value
}

/**
 * Authority over one namespace of the NS Durable Object, supplied by the host that
 * authenticated the caller. The namespace is the object's whole name, so two tenants
 * that are granted the same namespace share its data.
 */
export interface NamespaceGrant extends Pick<ScopeGrant, 'authorize'> {
  namespace: string
}

/** A namespace is 1 to 64 letters, digits, hyphens or underscores. */
export function validateNamespaceId(ns: unknown): ns is string {
  return typeof ns === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(ns)
}

const namespaceDenied = () =>
  new DigitalObjectsError('Access to this namespace is denied', 'NAMESPACE_DENIED', 403)

/**
 * Like {@link bindScope}, for a namespace. `variable` names the setting that a host
 * without a namespace is told to supply.
 */
export function bindNamespace(
  grant: NamespaceGrant | undefined,
  variable = 'NS_NAMESPACE'
): () => Promise<string> {
  const namespace = grant?.namespace
  if (!validateNamespaceId(namespace))
    throw new DigitalObjectsError(
      `No valid namespace is configured. Set ${variable} or supply a grant`,
      'NAMESPACE_NOT_CONFIGURED'
    )
  const allowed = bindAccess(grant?.authorize)
  return async () => {
    if (!(await allowed())) throw namespaceDenied()
    return namespace
  }
}

/** Refuse a namespace named by the caller unless it is the granted one. */
export function checkNamespace(granted: string, requested: string): void {
  if (!validateNamespaceId(requested))
    throw new DigitalObjectsError(
      'Invalid namespace ID. Must be 1-64 characters, alphanumeric with hyphens and underscores only.',
      'INVALID_NAMESPACE',
      400
    )
  if (requested !== granted) throw namespaceDenied()
}
