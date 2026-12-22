/**
 * Types for the extensible `$`.
 */

import type {
  DependencyConfig,
  EveryProxy,
  EventHandler,
  OnProxy,
  WorkflowContext,
} from 'ai-workflows'
import type { DollarExtension } from '@org.ai/types'
import type { BusinessContext, BusinessOperations } from './types.js'

export type { DollarExtension } from '@org.ai/types'

/** Event registration where handlers receive the same `$` they were registered on. */
export type DollarOn<Self> = {
  [Noun in keyof OnProxy]: {
    [event: string]: <T = unknown>(
      handler: EventHandler<unknown, T, Self>,
      dependencies?: DependencyConfig
    ) => void
  }
}

/** The workflow half of `$`, with handlers typed to receive `Self`. */
export interface DollarWorkflow<Self> extends Omit<WorkflowContext, 'on' | 'every'> {
  /** Register an event handler: `$.on.Customer.created((customer, $) => ...)` */
  on: DollarOn<Self>
  /** Register a schedule: `$.every.Monday.at9am($ => ...)` */
  every: EveryProxy<Self>
}

/**
 * `$` without a workflow: the money members, the extension point and `Members`.
 * `$.on`, `$.send` and the other workflow members are absent, not stubbed.
 */
export type Dollar<Members = unknown> = BusinessOperations & {
  /**
   * Return a new `$` with the extension's members added. The receiver is unchanged.
   * The new `$` starts from a shallow copy of the business context.
   */
  extend<Added extends object>(
    extension: DollarExtension<Added, Dollar<Members>>
  ): Dollar<Members & Added>
} & Members

/** `$` bound to a workflow: money, `.do/.try/.send/.on/.every` and `Members` on one object. */
export type WorkflowDollar<Members = unknown> = BusinessOperations &
  DollarWorkflow<WorkflowDollar<Members>> & {
    /** See {@link Dollar}. Handlers registered on the result receive the result. */
    extend<Added extends object>(
      extension: DollarExtension<Added, WorkflowDollar<Members>>
    ): WorkflowDollar<Members & Added>
  } & Members

/** Dispatch by runtime-computed name over an injected remote client. */
export type RemoteActions = Pick<WorkflowContext, 'do' | 'try'>

/**
 * An untyped remote, for callers without a generated or declared API type:
 * `createDollar<UntypedRemote>({ remote })`.
 */
export interface UntypedRemote {
  readonly [name: string]: RemotePath
}

/** A callable path that can always be extended by another property. */
export interface RemotePath {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (...args: any[]): any
  readonly [name: string]: RemotePath
}

export interface DollarOptions {
  /** Business data for `$.context`. Held by reference, as `createBusinessOperations` does. */
  context?: BusinessContext
}
