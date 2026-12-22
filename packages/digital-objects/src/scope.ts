/**
 * The partition that a trusted host selects before a caller supplies any ID.
 *
 * Hosts derive a scope from deployment configuration or an authenticated grant.
 * Never build one from request input.
 */
import { validLabel } from './durable-values.js'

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

/**
 * Fix the grant's scope now and check its current access before each operation.
 * The returned function resolves to the owner's name or rejects.
 */
export function bindScope(grant: ScopeGrant | undefined): () => Promise<string> {
  const name = scopeName(grant?.scope)
  const authorize = grant?.authorize
  if (authorize !== undefined && typeof authorize !== 'function') throw Error('invalid_grant')
  return async () => {
    if (authorize && (await authorize()) !== true) throw Error('scope_denied')
    return name
  }
}
