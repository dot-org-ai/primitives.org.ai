/**
 * Products on one `$`
 */

import type { DollarExtension } from '@org.ai/types'
import { createRegistry } from './registry.js'
import type { ProductDefinition, ProductRegistry } from './types.js'

/** The products one `$` offers. */
export type ProductSet = Pick<ProductRegistry, 'get' | 'list' | 'listByType'>

/**
 * Give one `$` a catalog of products, as `$.products`. The process-wide registry
 * is neither read nor changed. A later product replaces an earlier one of that ID.
 *
 * Pass plain definitions to keep them off the process-wide registry. `App()`,
 * `API()` and the other typed builders register there as they build.
 *
 * @example
 * ```ts
 * import { $ } from 'business-as-code'
 * import { products } from 'digital-products'
 *
 * const shop = $.extend(products([{ type: 'app', id: 'editor', ...details }]))
 * shop.products.listByType('app')
 * ```
 */
export function products(
  definitions: Iterable<ProductDefinition>
): DollarExtension<{ products: ProductSet }> {
  const registry = createRegistry()
  for (const product of definitions) registry.register(product)
  const set: ProductSet = {
    get: (id) => registry.get(id),
    list: () => registry.list(),
    listByType: (type) => registry.listByType(type),
  }
  return { name: 'digital-products', members: () => ({ products: set }) }
}
