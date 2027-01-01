/**
 * Tools and providers on one `$`
 *
 * @packageDocumentation
 */

import type { DollarExtension } from '@org.ai/types'
import { createProviderRegistry, type ProviderDefinition } from './providers/registry.js'
import type { ProviderRegistry } from './providers/types.js'
import { createRegistry, executeTool } from './registry.js'
import type { AnyTool, ToolRegistry } from './types.js'

/** The tools one `$` can use. Pass it to `createToolExecutor` or `listMCPTools`. */
export interface ToolSet
  extends Pick<ToolRegistry, 'get' | 'has' | 'list' | 'query' | 'byCategory'> {
  /** Run a tool by ID. Rejects when this `$` has no such tool. */
  execute<TInput, TOutput>(id: string, input: TInput): Promise<TOutput>
}

/** The providers one `$` can create. */
export type ProviderSet = Pick<ProviderRegistry, 'get' | 'has' | 'list' | 'create'>

/**
 * Give one `$` a set of tools, as `$.tools`. The process-wide registry is
 * neither read nor changed.
 *
 * @example
 * ```ts
 * import { $ } from 'business-as-code'
 * import { tools, webTools } from 'digital-tools'
 *
 * const research = $.extend(tools([...webTools, lookup]))
 * await research.tools.execute('lookup', { id: '42' })
 * ```
 */
export function tools(list: Iterable<AnyTool>): DollarExtension<{ tools: ToolSet }> {
  const registry = createRegistry()
  for (const tool of list) registry.register(tool)
  const set: ToolSet = {
    get: (id) => registry.get(id),
    has: (id) => registry.has(id),
    list: () => registry.list(),
    query: (options) => registry.query(options),
    byCategory: (category) => registry.byCategory(category),
    execute: (id, input) => executeTool(id, input, registry),
  }
  return { name: 'digital-tools/tools', members: () => ({ tools: set }) }
}

/**
 * Give one `$` a set of providers, as `$.providers`. The process-wide registry is
 * neither read nor changed. Listing one provider ID twice throws.
 *
 * @example
 * ```ts
 * import { $ } from 'business-as-code'
 * import { emailProviders, providers } from 'digital-tools'
 *
 * const mail = $.extend(providers(emailProviders))
 * const resend = await mail.providers.create('email.resend', { apiKey })
 * ```
 */
export function providers(
  definitions: Iterable<ProviderDefinition>
): DollarExtension<{ providers: ProviderSet }> {
  const registry = createProviderRegistry()
  for (const { info, factory } of definitions) registry.register(info, factory)
  const { get, has, list, create } = registry
  return {
    name: 'digital-tools/providers',
    members: () => ({ providers: { get, has, list, create } }),
  }
}
