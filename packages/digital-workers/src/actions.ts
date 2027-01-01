/**
 * Worker Actions - Workflow Integration
 *
 * Worker actions (notify, ask, approve, decide, do) are durable workflow actions
 * that integrate with ai-workflows. They can be invoked via:
 *
 * 1. `$.do('Worker.notify', data)` - Durable action
 * 2. `$.send('Worker.notify', data)` - Fire and forget
 * 3. `$.notify(target, message)` - Convenience method (after `$.extend(workers)`)
 *
 * @packageDocumentation
 */

import type { WorkflowContext } from 'ai-workflows'
import type { DollarExtension } from '@org.ai/types'
import { ask as askWorker } from './ask.js'
import { approve as requestApproval } from './approve.js'
import { decide as decideBy } from './decide.js'
import { doTask } from './do.js'
import { sendNotification, unreachable } from './notify.js'
import type { DeliveryOptions } from './transports.js'
import type {
  WorkerRef,
  ActionTarget,
  NotifyActionData,
  AskActionData,
  ApproveActionData,
  DecideActionData,
  DoActionData,
  NotifyResult,
  AskResult,
  ApprovalResult,
  DecideResult,
  DoResult,
  NotifyOptions,
  AskOptions,
  ApproveOptions,
  DecideOptions,
  RoleTarget,
  Worker,
  WorkerContext,
} from './types.js'

// ============================================================================
// Action Handlers
// ============================================================================

/**
 * Handle Worker.notify action
 *
 * @throws When no transport can reach the target
 */
export async function handleNotify(
  data: NotifyActionData & DeliveryOptions,
  $: WorkflowContext
): Promise<NotifyResult> {
  const { object: target, message, ...options } = data
  const result = await notify(target, message, options)
  if (result.sent) await announce($, 'Worker.notified', data, result)
  return result
}

/**
 * Handle Worker.ask action
 *
 * On a channel such as Slack, the result has `pending` and no answer, and no event follows.
 *
 * @throws When no transport can reach the target
 */
export async function handleAsk<T = string>(
  data: AskActionData & DeliveryOptions,
  $: WorkflowContext
): Promise<AskResult<T>> {
  const { object: target, question, ...options } = data
  const result = await ask<T>(target, question, options)
  if (!result.pending) await announce($, 'Worker.answered', data, result)
  return result
}

/**
 * Handle Worker.approve action
 *
 * On a channel such as Slack, the result has `pending` and no approver, and no event follows.
 *
 * @throws When no transport can reach the target
 */
export async function handleApprove(
  data: ApproveActionData & DeliveryOptions,
  $: WorkflowContext
): Promise<ApprovalResult> {
  const { object: target, request, ...options } = data
  const result = await approve(request, target, options)
  if (!result.pending) {
    await announce($, result.approved ? 'Worker.approved' : 'Worker.rejected', data, result)
  }
  return result
}

/**
 * Handle Worker.decide action
 *
 * @throws When the target is a worker that cannot decide. The AI never decides in its place.
 */
export async function handleDecide<T = string>(
  data: DecideActionData,
  $: WorkflowContext
): Promise<DecideResult<T>> {
  const { object, ...rest } = data
  const options = rest as DecideOptions<T>
  let result: DecideResult<T>
  if (typeof object === 'string') {
    result = await decide(options)
  } else {
    const worker = await resolveWorker(object)
    if (!dispatcherOf(worker)?.decide) {
      throw new Error(`Worker '${object.id}' cannot decide: it has no \`decide\` dispatcher.`)
    }
    needOption(options)
    result = await decideBy(worker, options)
  }
  await announce($, 'Worker.decided', data, result)
  return result
}

/**
 * Handle Worker.do action
 *
 * The task is given to the worker once, because a repeat could do half-finished work twice.
 *
 * @throws When the target cannot do tasks. A language model alone would only describe the work.
 */
export async function handleDo<T = unknown>(
  data: DoActionData,
  $: WorkflowContext
): Promise<DoResult<T>> {
  const { object, instruction, timeout } = data
  const worker = await resolveWorker(object)
  if (!dispatcherOf(worker)?.do) {
    const id = typeof object === 'string' ? object : object.id
    throw new Error(`'${id}' cannot do tasks: it has no \`do\` dispatcher. Nothing was done.`)
  }
  const result = await doTask<T>(worker, instruction, { ...(timeout !== undefined && { timeout }) })
  await announce($, result.success ? 'Worker.done' : 'Worker.failed', data, result)
  return result
}

/**
 * Send the event of an action that has happened. If that fails, the action still succeeds,
 * because a caller that tries again would ask the person twice.
 */
async function announce(
  $: WorkflowContext,
  event: string,
  data: object,
  result: unknown
): Promise<void> {
  // An event may be stored, and functions cannot be
  const { transports: _transports, ...details } = data as DeliveryOptions
  try {
    await $.send(event, { ...details, result })
  } catch (error) {
    $.log(`[digital-workers] Could not send ${event}`, {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

// ============================================================================
// Workflow Extension
// ============================================================================

/** Register the handlers that the worker verbs dispatch to. */
function registerHandlers($: WorkflowContext): void {
  // Register action handlers using the proxy pattern
  // The $ context provides event registration via $.on[Namespace][event]
  const on = $.on as Record<string, Record<string, (handler: unknown) => void>>

  if (on['Worker']) {
    on['Worker']['notify']?.(handleNotify)
    on['Worker']['ask']?.(handleAsk)
    on['Worker']['approve']?.(handleApprove)
    on['Worker']['decide']?.(handleDecide)
    on['Worker']['do']?.(handleDo)
  }
}

/** The worker verbs, each dispatched through `$.do` so the call is durable. */
function workerMembers($: Pick<WorkflowContext, 'do'>): WorkerContext {
  return {
    async notify(
      target: ActionTarget,
      message: string,
      options: NotifyOptions & DeliveryOptions = {}
    ): Promise<NotifyResult> {
      // Workflow handler returns NotifyResult; $.do passes through the result
      return $.do<NotifyResult>('Worker.notify', {
        actor: 'system',
        object: target,
        action: 'notify',
        message,
        ...options,
      } as NotifyActionData)
    },

    async ask<T = string>(
      target: ActionTarget,
      question: string,
      options: AskOptions & DeliveryOptions = {}
    ): Promise<AskResult<T>> {
      return $.do<AskResult<T>>('Worker.ask', {
        actor: 'system',
        object: target,
        action: 'ask',
        question,
        ...options,
      } as AskActionData)
    },

    async approve(
      request: string,
      target: ActionTarget,
      options: ApproveOptions & DeliveryOptions = {}
    ): Promise<ApprovalResult> {
      // Convert ActionTarget to a suitable actor reference
      const actor: string | WorkerRef =
        typeof target === 'string'
          ? target
          : 'id' in target
          ? {
              id: target.id,
              ...('type' in target && target.type !== undefined && { type: target.type }),
              ...('name' in target && target.name !== undefined && { name: target.name }),
            }
          : 'system'

      return $.do<ApprovalResult>('Worker.approve', {
        actor,
        object: target,
        action: 'approve',
        request,
        ...options,
      } as ApproveActionData)
    },

    async decide<T = string>(options: DecideOptions<T>): Promise<DecideResult<T>> {
      return $.do<DecideResult<T>>('Worker.decide', {
        actor: 'ai',
        object: 'decision',
        action: 'decide',
        ...options,
      } as DecideActionData)
    },
  }
}

/**
 * Extends `$` with worker actions: `$.notify`, `$.ask`, `$.approve` and `$.decide`.
 * Adding it also registers the `Worker.*` handlers those verbs dispatch to.
 *
 * @example
 * ```ts
 * import { Workflow } from 'ai-workflows'
 * import { createDollar } from 'business-as-code'
 * import { workers } from 'digital-workers'
 *
 * Workflow((workflow) => {
 *   const $ = createDollar({ workflow }).extend(workers)
 *
 *   $.on.Expense.submitted<Expense>(async (expense, $) => {
 *     const approval = await $.approve(expense.description, manager, { via: 'slack' })
 *     if (approval.pending) return // Sent. Nobody has decided yet.
 *     await $.notify(expense.submitter, approval.approved ? 'Approved' : 'Rejected')
 *   })
 * })
 * ```
 */
export const workers: DollarExtension<WorkerContext, WorkflowContext> = {
  name: 'digital-workers',
  members: workerMembers,
  install: registerHandlers,
}

// ============================================================================
// Standalone Functions (for use outside workflows)
// ============================================================================

/**
 * Send a notification (standalone, non-durable)
 *
 * @throws When no transport can reach the target. `notify()` of this package
 *   returns `sent: false` instead.
 */
export async function notify(
  target: ActionTarget,
  message: string,
  options: NotifyOptions & DeliveryOptions = {}
): Promise<NotifyResult> {
  return sendNotification(target, message, options, true)
}

/**
 * Ask a question (standalone, non-durable)
 *
 * On a channel such as Slack, this returns when the question is sent. The result then has
 * `pending`, `answer` is `undefined`, and nobody is named.
 *
 * @throws When no transport can reach the target
 */
export async function ask<T = string>(
  target: ActionTarget,
  question: string,
  options: AskOptions & DeliveryOptions = {}
): Promise<AskResult<T>> {
  const result = await askWorker<T>(target, question, options)
  const { pending, via } = result
  if (!pending) return result
  if (!pending.sent) throw new Error(unreachable('ask', target, pending.reason ?? 'no channel'))
  return { answer: undefined as T, pending, ...(via && { via }) }
}

/**
 * Request approval (standalone, non-durable)
 *
 * On a channel such as Slack, this returns when the request is sent. The result then has
 * `pending`, `approved` is `false`, and nobody is named.
 *
 * @throws When no transport can reach the target
 */
export async function approve(
  request: string,
  target: ActionTarget,
  options: ApproveOptions & DeliveryOptions = {}
): Promise<ApprovalResult> {
  const result = await requestApproval(request, target, options)
  const { pending, via, notes } = result
  if (!pending) return result
  if (!pending.sent)
    throw new Error(unreachable('get approval from', target, pending.reason ?? 'no channel'))
  return { approved: false, pending, ...(notes && { notes }), ...(via && { via }) }
}

/**
 * Make a decision with the AI (standalone, non-durable)
 */
export async function decide<T = string>(options: DecideOptions<T>): Promise<DecideResult<T>> {
  needOption(options)
  return decideBy(options)
}

// ============================================================================
// Internal Helpers
// ============================================================================

function needOption({ options }: Pick<DecideOptions<unknown>, 'options'>): void {
  if (options.length === 0) throw new Error('At least one option is required for a decision')
}

/** The worker that fills a role now, or the target itself */
async function resolveWorker(target: ActionTarget | RoleTarget): Promise<ActionTarget> {
  return typeof target === 'object' && 'resolveWorker' in target ? target.resolveWorker() : target
}

function dispatcherOf(target: ActionTarget): Worker['dispatch'] {
  return typeof target === 'object' && 'dispatch' in target ? target.dispatch : undefined
}
