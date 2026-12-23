/**
 * Decision-making functionality for digital workers
 *
 * IMPORTANT: Worker-Assisted Decisions vs LLM Judging
 * ----------------------------------------------------
 * This module provides structured decision-making that can involve human
 * decision-makers, NOT simple LLM-based option selection.
 *
 * - `digital-workers.decide()` - Structured decision-making with criteria
 *   evaluation, confidence scoring, and optional human approval routing.
 *
 * - `ai-functions.decide()` - LLM as judge - compares options and picks
 *   the best one based on criteria (curried function pattern).
 *
 * Use digital-workers when you need:
 * - Multi-criteria decision analysis
 * - Confidence scores and alternative rankings
 * - Human approval for critical decisions
 * - Audit trail of decision reasoning
 *
 * Use ai-functions when you need:
 * - Simple "pick the best" comparison
 * - LLM judging between options
 * - Curried decision function pattern
 *
 * @module
 */

// Not from `ai-functions` itself, which would bring a sandbox and more into a Worker
import { generateObject } from 'ai-functions/generate'
import { CHOICE_INDEX, isIndexOf, numbered, offered, optionAt, textOf } from './options.js'
import type { DeliveryOptions } from './transports.js'
import type {
  ActionTarget,
  ApprovalOptions,
  ApprovalResult,
  ApproveTarget,
  Decision,
  DecideOptions,
  RoleTarget,
  Worker,
} from './types.js'

/**
 * A target for `decide` — concrete `ActionTarget` or `RoleTarget`.
 *
 * The legacy 1-arg form `decide(options)` keeps its LLM-direct behaviour. The
 * 2-arg form `decide(target, options)` routes through the resolved Worker's
 * `dispatch.decide` port. PRD: aip-2q19.
 */
export type DecideTarget = ActionTarget | RoleTarget

/**
 * Make a structured decision with criteria evaluation and optional human routing.
 *
 * **Key Difference from ai-functions.decide():**
 * Unlike `ai-functions.decide()` which is a curried LLM judge function
 * (e.g., `decide\`criteria\`(optionA, optionB)`), this function provides
 * comprehensive decision analysis with:
 * - Multi-criteria scoring
 * - Confidence levels
 * - Alternative rankings
 * - Optional human approval routing via `decide.withApproval()`
 *
 * This is a **decision framework**, not a simple LLM comparison primitive.
 *
 * @param options - Decision options including choices, context, and criteria
 * @returns Promise resolving to decision with choice, reasoning, confidence, and alternatives.
 *   `choice` is the chosen element of `options` itself.
 * @throws If the AI or the worker chooses something that is not one of the options
 *
 * @example
 * ```ts
 * // Structured decision with criteria evaluation
 * const decision = await decide({
 *   options: ['Option A', 'Option B', 'Option C'],
 *   context: 'We need to choose a technology stack for our new project',
 *   criteria: [
 *     'Developer experience',
 *     'Performance',
 *     'Community support',
 *     'Long-term viability',
 *   ],
 * })
 *
 * console.log(`Decision: ${decision.choice}`)
 * console.log(`Reasoning: ${decision.reasoning}`)
 * console.log(`Confidence: ${decision.confidence}`) // 0-1 score
 * console.log(`Alternatives:`, decision.alternatives)
 * ```
 *
 * @example
 * ```ts
 * // Complex decision with structured options
 * const decision = await decide({
 *   options: [
 *     { id: 'migrate', label: 'Migrate to new platform' },
 *     { id: 'refactor', label: 'Refactor existing system' },
 *     { id: 'rebuild', label: 'Rebuild from scratch' },
 *   ],
 *   context: {
 *     budget: '$500k',
 *     timeline: '6 months',
 *     teamSize: 5,
 *     currentSystem: 'Legacy monolith',
 *   },
 *   criteria: ['Cost', 'Time to market', 'Risk', 'Scalability'],
 * })
 * ```
 *
 * @see {@link ai-functions#decide} for LLM-as-judge option comparison
 */
export async function decide<T = string>(options: DecideOptions<T>): Promise<Decision<T>>
export async function decide<T = string>(
  target: DecideTarget,
  options: DecideOptions<T>
): Promise<Decision<T>>
export async function decide<T = string>(
  targetOrOptions: DecideTarget | DecideOptions<T>,
  maybeOptions?: DecideOptions<T>
): Promise<Decision<T>> {
  // Normalize overloads — sniff target vs options.
  let target: DecideTarget | undefined
  let opts: DecideOptions<T>
  if (maybeOptions !== undefined) {
    target = targetOrOptions as DecideTarget
    opts = maybeOptions
  } else {
    target = undefined
    opts = targetOrOptions as DecideOptions<T>
  }

  // If a target is supplied, try its `decide` dispatcher first.
  if (target !== undefined) {
    const resolved = await resolveRoleTarget(target)
    const dispatcher = getDispatcher(resolved)
    if (dispatcher && dispatcher.decide) {
      const out = await dispatcher.decide<T>({
        options: opts.options,
        ...(opts.context !== undefined && { context: opts.context }),
      })
      return {
        choice: offered(opts.options, out.decision, `Worker '${(resolved as Worker).id}'`),
        reasoning: out.reasoning ?? '',
        // Nobody else can say how sure the worker was
        ...(out.confidence !== undefined && { confidence: out.confidence }),
        alternatives: [],
      }
    }
    // No dispatcher available — fall through to the legacy LLM path.
  }

  const { options: choices, context, criteria = [], includeReasoning = true } = opts

  // Format context for the prompt
  const contextStr =
    typeof context === 'string'
      ? context
      : context
      ? JSON.stringify(context, null, 2)
      : 'No additional context provided'

  const choicesStr = numbered(choices)

  const result = await generateObject({
    model: 'sonnet',
    schema: {
      choiceIndex: CHOICE_INDEX,
      reasoning: includeReasoning
        ? 'Detailed reasoning explaining why this choice is best'
        : 'Brief explanation of the choice',
      confidence: 'Confidence level in this decision as a decimal (number)',
      alternatives: [
        {
          index: 'The number in front of an alternative option that was considered (number)',
          score: 'Score for this alternative from 0-100 (number)',
        },
      ],
      criteriaScores:
        criteria.length > 0
          ? 'Scores for each criterion as object mapping criterion name to score (0-100)'
          : undefined,
    },
    system: `You are a decision-making expert. Analyze the options carefully and make the best choice based on the context and criteria provided.

${
  criteria.length > 0
    ? `Evaluation Criteria:\n${criteria.map((c, i) => `${i + 1}. ${c}`).join('\n')}`
    : ''
}`,
    prompt: `Make a decision based on the following:

Context:
${contextStr}

Options:
${choicesStr}

${
  criteria.length > 0
    ? `\nEvaluate each option against these criteria:\n${criteria.join(', ')}`
    : ''
}

Provide your decision with clear reasoning.`,
  })

  const response = result.object as unknown as {
    choiceIndex: unknown
    reasoning: string
    confidence: number
    alternatives?: Array<{ index: unknown; score: number }>
    criteriaScores?: Record<string, number>
  }

  return {
    choice: optionAt(choices, response.choiceIndex, 'The AI'),
    reasoning: response.reasoning,
    ...confidenceOf(response.confidence),
    // What was not offered is no alternative
    alternatives: (response.alternatives ?? []).flatMap(({ index, score }) =>
      isIndexOf(choices, index) ? [{ option: choices[index] as T, score }] : []
    ),
  }
}

/** The confidence of a model, from 0 to 1. Absent if it gave none. */
function confidenceOf(value: unknown): { confidence?: number } {
  return Number.isFinite(value) ? { confidence: Math.min(1, Math.max(0, value as number)) } : {}
}

/**
 * Make a binary (yes/no) decision
 *
 * @param question - The yes/no question
 * @param context - Context for the decision
 * @returns Promise resolving to decision
 *
 * @example
 * ```ts
 * const decision = await decide.yesNo(
 *   'Should we proceed with the deployment?',
 *   {
 *     tests: 'All passing',
 *     codeReview: 'Approved',
 *     loadTests: 'Within acceptable range',
 *   }
 * )
 *
 * if (decision.choice === 'yes') {
 *   // Proceed with deployment
 * }
 * ```
 */
decide.yesNo = async (
  question: string,
  context?: string | Record<string, unknown>
): Promise<Decision<'yes' | 'no'>> => {
  return decide({
    options: ['yes', 'no'] as const,
    context:
      typeof context === 'string'
        ? `${question}\n\n${context}`
        : `${question}\n\n${context ? JSON.stringify(context, null, 2) : ''}`,
  })
}

/**
 * Make a prioritization decision
 *
 * Ranks options by priority instead of choosing one.
 *
 * @param items - Items to prioritize
 * @param context - Context for prioritization
 * @param criteria - Criteria for prioritization
 * @returns Promise resolving to prioritized list. Each `choice` is an element of `items` itself.
 * @throws If the AI does not rank every item exactly once, or gives a rank that is not between 1
 *   and the number of items. Several items can have the same rank.
 *
 * @example
 * ```ts
 * const prioritized = await decide.prioritize(
 *   ['Feature A', 'Bug fix B', 'Tech debt C', 'Feature D'],
 *   'Sprint planning for next 2 weeks',
 *   ['User impact', 'Urgency', 'Effort required']
 * )
 *
 * console.log('Priority order:', prioritized.map(p => p.choice))
 * ```
 */
decide.prioritize = async <T = string>(
  items: T[],
  context?: string | Record<string, unknown>,
  criteria: string[] = []
): Promise<Array<Decision<T> & { rank: number }>> => {
  const contextStr =
    typeof context === 'string'
      ? context
      : context
      ? JSON.stringify(context, null, 2)
      : 'No additional context provided'

  const result = await generateObject({
    model: 'sonnet',
    schema: {
      prioritized: [
        {
          index: 'The number in front of the item (number)',
          rank: 'Priority rank (1 = highest) (number)',
          reasoning: 'Why this priority',
          confidence: 'Confidence in this ranking (number)',
        },
      ],
    },
    system: `You are a prioritization expert. Rank items by priority based on the context and criteria.

${
  criteria.length > 0
    ? `Prioritization Criteria:\n${criteria.map((c, i) => `${i + 1}. ${c}`).join('\n')}`
    : ''
}`,
    prompt: `Prioritize the following items:

Context:
${contextStr}

Items:
${numbered(items)}

${criteria.length > 0 ? `\nConsider these criteria when prioritizing:\n${criteria.join(', ')}` : ''}

Rank all items from highest to lowest priority, each item once.`,
  })

  const { prioritized = [] } = result.object as unknown as {
    prioritized?: Array<{ index: unknown; rank: number; reasoning: string; confidence: number }>
  }
  const ranked = prioritized.map((p) => ({ ...p, choice: optionAt(items, p.index, 'The AI') }))
  if (ranked.length !== items.length || new Set(ranked.map((p) => p.index)).size !== items.length) {
    throw new Error(`The AI did not rank each item once: ${ranked.map((p) => p.index).join(', ')}`)
  }

  const isRank = (rank: unknown) => Number.isInteger(rank) && isIndexOf(items, (rank as number) - 1)
  for (const { rank } of ranked) {
    if (!isRank(rank)) throw new Error(`The AI gave no valid rank: ${String(rank)}`)
  }

  return ranked.map((p) => ({
    choice: p.choice,
    rank: p.rank,
    reasoning: p.reasoning,
    ...confidenceOf(p.confidence),
  }))
}

/**
 * Make a decision with approval required
 *
 * Makes a recommendation but requires human approval before finalizing. While the result
 * has `pending`, nobody has decided, so `approved: false` is no rejection.
 *
 * @param options - Decision options
 * @param approver - Who should approve the decision: a worker, team or role. An ID alone has
 *   no contacts, so nothing can reach it and this throws.
 * @param delivery - How to ask, such as `via` and `transports`
 * @returns Promise resolving to approved decision
 *
 * @example
 * ```ts
 * const decision = await decide.withApproval(
 *   {
 *     options: ['Rollback', 'Fix forward', 'Wait'],
 *     context: 'Production incident - 500 errors on checkout',
 *     criteria: ['User impact', 'Recovery time', 'Risk'],
 *   },
 *   oncallEngineer,
 *   { via: 'slack' }
 * )
 * ```
 */
decide.withApproval = async <T = string>(
  options: DecideOptions<T>,
  approver: string | ApproveTarget,
  delivery: ApprovalOptions & DeliveryOptions = {}
): Promise<
  Decision<T> & Pick<ApprovalResult, 'approved' | 'pending' | 'byDefault'> & { approvedBy?: string }
> => {
  // First, make the decision
  const decision = await decide(options)

  // Then request approval
  const { approve } = await import('./approve.js')
  const approval = await approve(
    `Approve decision: ${textOf(decision.choice)}`,
    typeof approver === 'string' ? { id: approver } : approver,
    {
      ...delivery,
      context: {
        ...delivery.context,
        decision,
        options: options.options,
        context: options.context,
      },
    }
  )

  const { pending } = approval
  // Nobody has decided while it is pending
  const approvedBy = pending ? undefined : approval.approvedBy?.id ?? approval.approvedBy?.name
  return {
    ...decision,
    approved: approval.approved,
    ...(approvedBy !== undefined && { approvedBy }),
    ...(pending && { pending }),
    ...(approval.byDefault && { byDefault: true }),
  }
}

// ============================================================================
// Internal Helpers — Worker dispatch (PRD aip-2q19)
// ============================================================================

function isRoleTarget(target: DecideTarget): target is RoleTarget {
  return (
    typeof target === 'object' &&
    target !== null &&
    (target as { $type?: unknown }).$type === 'Role' &&
    typeof (target as RoleTarget).resolveWorker === 'function'
  )
}

async function resolveRoleTarget(target: DecideTarget): Promise<ActionTarget> {
  if (isRoleTarget(target)) {
    return target.resolveWorker()
  }
  return target as ActionTarget
}

function getDispatcher(target: ActionTarget) {
  if (typeof target === 'object' && target !== null && 'dispatch' in target) {
    return (target as Worker).dispatch
  }
  return undefined
}
