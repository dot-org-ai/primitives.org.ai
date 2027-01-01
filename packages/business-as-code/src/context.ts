import { createBusinessOperations } from './dollar.js'
import type { BusinessContext, BusinessOperations } from './types.js'

type BusinessExtension<Binding> = {
  readonly id: 'business-as-code'
  readonly members: { readonly business: Binding }
}

/**
 * Bind calculations to a private copy of the supplied business data. The input
 * must be structured-cloneable. Only an explicit resolver enables $.business(key).
 */
export function businessContext(initial?: BusinessContext): BusinessExtension<BusinessOperations>
export function businessContext<Result>(
  initial: BusinessContext,
  resolve: (key: string) => Result
): BusinessExtension<BusinessOperations & ((key: string) => Result)>
export function businessContext(initial: BusinessContext = {}, resolve?: (key: string) => unknown) {
  const operations = createBusinessOperations(structuredClone(initial))
  const business =
    resolve === undefined ? operations : Object.assign((key: string) => resolve(key), operations)
  return { id: 'business-as-code', members: { business } } as const
}
