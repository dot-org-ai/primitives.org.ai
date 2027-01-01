/**
 * Nouns on one `$`
 */

import type { DollarExtension } from '@org.ai/types'
import type { NounSchema } from './noun-types.js'

/** The nouns one `$` knows, by name. */
export interface NounSet {
  get(name: string): NounSchema | undefined
  has(name: string): boolean
  list(): NounSchema[]
}

/**
 * Give one `$` a set of nouns, as `$.nouns`. The process-wide noun registry is
 * neither read nor changed. A later schema replaces an earlier one of that name.
 *
 * `defineNoun` builds a schema without registering it. `Noun()` registers.
 *
 * @example
 * ```ts
 * import { $ } from 'business-as-code'
 * import { defineNoun, nouns } from 'digital-objects'
 *
 * const crm = $.extend(nouns([defineNoun('Contact', { name: 'string!' })]))
 * crm.nouns.get('Contact')?.plural // 'contacts'
 * ```
 */
export function nouns(schemas: Iterable<NounSchema>): DollarExtension<{ nouns: NounSet }> {
  const byName = new Map(Array.from(schemas, (schema) => [schema.name, schema]))
  const set: NounSet = {
    get: (name) => byName.get(name),
    has: (name) => byName.has(name),
    list: () => [...byName.values()],
  }
  return { name: 'digital-objects/nouns', members: () => ({ nouns: set }) }
}
