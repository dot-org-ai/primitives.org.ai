/**
 * $ - the one business object
 *
 * Money members, workflow members and extensions meet on it. See `createDollar`
 * for binding a workflow or a remote, and `$.extend` for adding members.
 */

import { createDollar } from './create-dollar.js'
import type { Dollar } from './dollar-types.js'
import type { BusinessContext } from './types.js'

export { createBusinessOperations } from './business-operations.js'
export { createDollar } from './create-dollar.js'
export type {
  Dollar,
  DollarExtension,
  DollarOn,
  DollarOptions,
  DollarWorkflow,
  RemoteActions,
  RemotePath,
  UntypedRemote,
  WorkflowDollar,
} from './dollar-types.js'

/**
 * The default `$`: money members and `extend`, with no workflow or remote bound.
 *
 * It is shared by every importer, so it is never extended in place. `$.extend()`
 * returns a new `$`, and `createDollar({ workflow })` binds one to a workflow.
 */
export const $: Dollar = createDollar()

/**
 * Update business context
 *
 * @deprecated Use `createDollar({ context })`. Every importer shares this context.
 */
export function updateContext(updates: Partial<BusinessContext>): void {
  Object.assign($.context, updates)
}

/**
 * Get current business context
 *
 * @deprecated Use `createDollar({ context })`. Every importer shares this context.
 */
export function getContext(): BusinessContext {
  return $.context
}

/**
 * Reset business context
 *
 * @deprecated Use `createDollar({ context })`. Every importer shares this context.
 */
export function resetContext(): void {
  Object.keys($.context).forEach((key) => {
    delete $.context[key]
  })
}
