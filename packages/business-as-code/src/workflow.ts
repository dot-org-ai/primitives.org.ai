/**
 * Workflow definition (automation sequences)
 */

import { readField, runCondition } from './condition.js'
import type { WorkflowDefinition, WorkflowAction, WorkflowTrigger } from './types.js'

/**
 * Define an automated workflow with triggers and actions
 *
 * @example
 * ```ts
 * const workflow = Workflow({
 *   name: 'New Customer Welcome',
 *   description: 'Automated welcome sequence for new customers',
 *   trigger: {
 *     type: 'event',
 *     event: 'Customer.created',
 *   },
 *   actions: [
 *     {
 *       order: 1,
 *       type: 'send',
 *       description: 'Send welcome email',
 *       params: {
 *         template: 'welcome_email',
 *         to: '{{customer.email}}',
 *       },
 *     },
 *     {
 *       order: 2,
 *       type: 'create',
 *       description: 'Create onboarding task',
 *       params: {
 *         type: 'Task',
 *         title: 'Onboard {{customer.name}}',
 *         assignee: 'customer_success_team',
 *       },
 *     },
 *     {
 *       order: 3,
 *       type: 'wait',
 *       description: 'Wait 24 hours',
 *       params: {
 *         duration: '24 hours',
 *       },
 *     },
 *     {
 *       order: 4,
 *       type: 'notify',
 *       description: 'Send setup reminder',
 *       params: {
 *         channel: 'email',
 *         message: 'Reminder to complete setup',
 *       },
 *       condition: 'customer.setupCompleted === false',
 *     },
 *   ],
 * })
 * ```
 *
 * @deprecated Use `WorkflowBuilder` from `ai-workflows`, which builds a workflow that runs.
 */
export function Workflow(definition: WorkflowDefinition): WorkflowDefinition {
  if (!definition.name) {
    throw new Error('Workflow name is required')
  }

  if (!definition.trigger) {
    throw new Error('Workflow trigger is required')
  }

  return {
    ...definition,
    actions: definition.actions || [],
    metadata: definition.metadata || {},
  }
}

/**
 * Get actions in execution order
 */
export function getActionsInOrder(workflow: WorkflowDefinition): WorkflowAction[] {
  return [...(workflow.actions || [])].sort((a, b) => a.order - b.order)
}

/**
 * Get actions by type
 */
export function getActionsByType(
  workflow: WorkflowDefinition,
  type: WorkflowAction['type']
): WorkflowAction[] {
  return workflow.actions?.filter((action) => action.type === type) || []
}

/**
 * Get conditional actions
 */
export function getConditionalActions(workflow: WorkflowDefinition): WorkflowAction[] {
  return workflow.actions?.filter((action) => action.condition) || []
}

/**
 * Add action to workflow
 */
export function addAction(
  workflow: WorkflowDefinition,
  action: WorkflowAction
): WorkflowDefinition {
  return {
    ...workflow,
    actions: [...(workflow.actions || []), action],
  }
}

/**
 * Remove action from workflow
 */
export function removeAction(workflow: WorkflowDefinition, order: number): WorkflowDefinition {
  const actions = workflow.actions?.filter((a) => a.order !== order)
  const result: WorkflowDefinition = { ...workflow }
  if (actions !== undefined) result.actions = actions
  return result
}

/**
 * Update action in workflow
 */
export function updateAction(
  workflow: WorkflowDefinition,
  order: number,
  updates: Partial<WorkflowAction>
): WorkflowDefinition {
  const actions = workflow.actions?.map((action) =>
    action.order === order ? { ...action, ...updates } : action
  )

  const result: WorkflowDefinition = { ...workflow }
  if (actions !== undefined) result.actions = actions
  return result
}

/**
 * Check if trigger is event-based
 */
export function isEventTrigger(trigger: WorkflowTrigger): boolean {
  return trigger.type === 'event'
}

/**
 * Check if trigger is schedule-based
 */
export function isScheduleTrigger(trigger: WorkflowTrigger): boolean {
  return trigger.type === 'schedule'
}

/**
 * Check if trigger is webhook-based
 */
export function isWebhookTrigger(trigger: WorkflowTrigger): boolean {
  return trigger.type === 'webhook'
}

const WAIT_UNITS = new Map<string, number>(
  (
    [
      [1, 'ms msec msecs millis millisecond milliseconds'],
      [1000, 's sec secs second seconds'],
      [60 * 1000, 'm min mins minute minutes'],
      [60 * 60 * 1000, 'h hr hrs hour hours'],
      [24 * 60 * 60 * 1000, 'd day days'],
      [7 * 24 * 60 * 60 * 1000, 'w wk wks week weeks'],
    ] as const
  ).flatMap(([size, names]) => names.split(' ').map((name) => [name, size] as const))
)

/**
 * Parse wait duration to milliseconds
 *
 * Reads one amount (`5 min`, `1.5 hours`), amounts in a row (`1h30m`) or the upper end of a range
 * (`5-10 minutes`), and ignores the words around them. Text without a number returns 0.
 *
 * @throws {RangeError} If an amount has no unit or an unknown one, such as `2 months`. Returning 0
 * would skip the wait.
 */
export function parseWaitDuration(duration: string): number {
  const text = duration.replace(/(?<!\d)\d+(?:\.\d+)?\s*(?:-|–|to)\s*(?=\.?\d)/g, '')
  const unreadable = () => new RangeError(`Cannot read the wait duration "${duration}"`)
  let total: number | undefined
  let end = 0

  for (const match of text.matchAll(/(\d{1,3}(?:,\d{3})+|\d*\.?\d+)\s*([a-z]*)/gi)) {
    const [whole, amount = '', unit = ''] = match
    // Words end the duration, as in "5 minutes after 2 failures".
    if (total !== undefined && !/^(?:\s|,|and)*$/.test(text.slice(end, match.index))) break
    // A capital M could mean months, so single letters must be lowercase.
    const size = WAIT_UNITS.get(unit.length > 1 ? unit.toLowerCase() : unit)
    if (size === undefined) {
      // A bare number before the duration is not an amount, as in "Step 2: 5 minutes".
      if (unit === '' && total === undefined) continue
      throw unreadable()
    }
    total = (total ?? 0) + Number(amount.replaceAll(',', '')) * size
    end = match.index + whole.length
  }

  if (total === undefined && /[1-9]/.test(text)) throw unreadable()
  return total ?? 0
}

/**
 * Evaluate a workflow condition against context values.
 *
 * A condition may use field paths (`customer.plan` or `{{customer.plan}}`), numbers, quoted
 * strings, `true`, `false`, `null`, `undefined`, the comparisons `===`, `!==`, `==`, `!=`, `>`,
 * `>=`, `<` and `<=`, the operators `&&`, `||` and `!`, and parentheses. Paths read own properties
 * only. The condition is false when the first name or a parent in a path does not exist. A missing
 * last name reads as `undefined`.
 *
 * @throws {SyntaxError} If the condition uses anything else, such as a call or an assignment.
 *
 * @deprecated Use `WorkflowBuilder.when` from `ai-workflows`.
 */
export function evaluateCondition(condition: string, context: Record<string, unknown>): boolean {
  return runCondition(condition, context)
}

/**
 * Fill template with context values
 */
export function fillTemplate(template: string, context: Record<string, unknown>): string {
  // Also takes a name without an end, so that a text with many `{{` is not read again for each of them
  return template.replace(/\{\{([^}]+)(\}\})?/g, (found, path, end) => {
    if (!end) return found
    const value = readField(context, path.trim()).value
    return String(value ?? '')
  })
}

/**
 * Validate workflow definition
 *
 * @deprecated Use `WorkflowBuilder` from `ai-workflows`.
 */
export function validateWorkflow(workflow: WorkflowDefinition): {
  valid: boolean
  errors: string[]
} {
  const errors: string[] = []

  if (!workflow.name) {
    errors.push('Workflow name is required')
  }

  if (!workflow.trigger) {
    errors.push('Workflow trigger is required')
  } else {
    if (workflow.trigger.type === 'event' && !workflow.trigger.event) {
      errors.push('Event trigger must specify an event name')
    }
    if (workflow.trigger.type === 'schedule' && !workflow.trigger.schedule) {
      errors.push('Schedule trigger must specify a schedule expression')
    }
    if (workflow.trigger.type === 'webhook' && !workflow.trigger.webhook) {
      errors.push('Webhook trigger must specify a webhook URL')
    }
  }

  if (workflow.actions) {
    const orders = new Set<number>()
    for (const action of workflow.actions) {
      if (!action.type) {
        errors.push(`Action at order ${action.order} must have a type`)
      }
      if (orders.has(action.order)) {
        errors.push(`Duplicate action order: ${action.order}`)
      }
      orders.add(action.order)

      // Validate action-specific requirements
      if (action.type === 'wait' && !action.params?.['duration']) {
        errors.push(`Wait action at order ${action.order} must specify duration`)
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}
