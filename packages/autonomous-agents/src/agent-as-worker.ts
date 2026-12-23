/**
 * Wraps an `Agent` of this package as a `Worker` of `digital-workers`. Exported from
 * `autonomous-agents/worker`.
 *
 * @packageDocumentation
 */

import type {
  Worker as DigitalWorker,
  WorkerStatus,
  Contacts,
  ContactPreferences,
  IdentityRef,
  WorkerDispatcher,
  WorkerAskInput,
  WorkerAskOutput,
  WorkerApproveInput,
  WorkerApproveOutput,
  WorkerNotifyInput,
  WorkerNotifyOutput,
  WorkerDoInput,
  WorkerDoOutput,
  WorkerDecideInput,
  WorkerDecideOutput,
  WorkerGenerateInput,
  WorkerGenerateOutput,
  WorkerIsInput,
  WorkerIsOutput,
} from 'digital-workers'
import type { Agent as AutonomousAgent } from './types.js'
import type { AIGenerateOptions, JSONSchema, SimpleSchema } from 'ai-functions'
// Not from `ai-functions` itself, which would bring a sandbox and more into a Worker
import { generateObject } from 'ai-functions/generate'
import { runAsk, runDo, runDecide, runDecideByNumber, runGenerate, runIs } from './ask-dispatch.js'

/**
 * Options for adapting an `Agent` to a `Worker`.
 *
 * The `Agent` returned by `Agent({ ... })` carries a name and a role but does
 * not by itself carry the fields a `Worker` needs (id, contacts, identity).
 * The adapter accepts those here so the same agent runtime can be presented
 * as different Workers in different deployments (e.g. distinct identities or
 * channels per environment).
 */
export interface AgentWorkerAdapterOptions {
  /** Stable Worker id. If omitted, derived from the agent name (slugified). */
  id?: string
  /** Override the Worker `name`. Defaults to `agent.config.name`. */
  name?: string
  /** Initial Worker status. Defaults to `'available'`. */
  status?: WorkerStatus
  /**
   * Contact channels through which this agent can be reached. Empty by
   * default — most autonomous agents have no human-facing channel and are
   * invoked programmatically. Callers wire this up when the agent should
   * receive notifications via email/slack/etc.
   */
  contacts?: Contacts
  /** Optional contact-routing preferences. */
  preferences?: ContactPreferences
  /** Reference to this Worker's `id.org.ai` Identity record. */
  identity?: IdentityRef
  /** Override skills. Defaults to `agent.config.role.skills`. */
  skills?: string[]
  /** Free-form metadata stored on the Worker. */
  metadata?: Record<string, unknown>
  /**
   * Default generation options applied by the attached `dispatch.ask` port
   * (model / system / temperature / schema). Per-call `schema` and `context`
   * from `WorkerAskInput` take precedence over these. Defaults fall back to
   * the agent's own `config.model` / `config.temperature` / `config.system`,
   * preserving parity with the prior `autonomous-agents.ask` semantics.
   */
  askOptions?: AIGenerateOptions
  /**
   * Policy governing the agent's autonomous approve decisions.
   *
   * Agents are NOT the primary approver in most flows (the canonical filler
   * is a Person). When this option is omitted the dispatcher does NOT
   * implement the `approve` verb, and `digital-workers.approve(agent, …)`
   * falls back to channel routing — the safe default, since granting an
   * agent unconstrained approve authority is a governance hazard.
   *
   * When supplied, the dispatcher uses `ai-functions.generateObject` with a
   * structured `{ approved, notes }` schema and a system prompt that
   * embeds the policy text verbatim, so the auto-decision is constrained by
   * an EXPLICIT, AUDITABLE policy. If the LLM renders no
   * verdict, `approve` throws, unless you set `defaultApproved`.
   *
   * Example:
   * ```ts
   * approvePolicy: {
   *   instructions: 'Approve only refunds under $50 with > 90% confidence.',
   *   defaultApproved: false,
   * }
   * ```
   */
  approvePolicy?: AgentApprovePolicy
  /**
   * Optional handler invoked when a notification is delivered to this agent.
   * Defaults to a structured `console.log` in the form
   * `[autonomous-agents] notify(<agent name>): <message>`. Notify is
   * fire-and-forget for agents — they have no human-style attention surface
   * and pulling them into a long LLM "acknowledgement" loop would be
   * wasteful. Callers that need an LLM acknowledge can wire one here.
   */
  notifyHandler?: AgentNotifyHandler
}

/**
 * Explicit policy gating an Agent filler's autonomous approve decisions.
 *
 * Approve authority for an autonomous agent is a governance concern — this
 * type names the seam. The dispatcher embeds `instructions` verbatim into the
 * LLM system prompt so the policy is the SOLE authority shaping the
 * verdict.
 */
export interface AgentApprovePolicy {
  /**
   * Policy text injected as the system prompt for the auto-decision. Should
   * describe what the agent IS and IS NOT allowed to approve, plus any
   * confidence thresholds.
   */
  instructions: string
  /**
   * What to answer when the LLM call fails or returns no verdict. This is your choice
   * and not a decision of the agent, so the result has `byDefault` and no `approvedBy`.
   * Without it, `approve` throws then.
   */
  defaultApproved?: boolean
  /** Model to use. Defaults to `'sonnet'`. */
  model?: string
  /** Temperature. Defaults to `0` so the policy decision is deterministic. */
  temperature?: number
}

/**
 * Handler for a notify delivered to an Agent filler. Receives the message
 * plus the agent for attribution. If it returns, the message counts
 * as sent. The default only logs it, and says that nothing was sent.
 */
export type AgentNotifyHandler = (
  message: string,
  agent: AutonomousAgent,
  options?: { priority?: 'low' | 'normal' | 'high' | 'urgent'; metadata?: Record<string, unknown> }
) => void | Promise<void>

/**
 * `agentAsWorker` — adapt an autonomous `Agent` to the kind-agnostic `Worker`
 * interface from `digital-workers`.
 *
 * This is the **adapter port** of the `autonomous-agents` package. Use it
 * when you want a `Worker` over an agent and don't care that the underlying
 * runtime happens to be an autonomous agent (vs. a human, vs. some future
 * worker kind). For agent-specific operations (`do`, `decide`, `approve`,
 * goal/memory management, etc.), import the `Agent` from
 * `autonomous-agents` directly.
 *
 * The returned object satisfies `Worker` AND carries a `dispatch` port so
 * `digital-workers.ask(worker, question, …)` routes through
 * `ai-functions.generateObject` with parity-preserving prompt + schema
 * construction (see `ask-dispatch.ts`). This is what makes the agent the
 * **Agent filler** of the Worker port. PRD: route Layer 5 through
 * digital-workers (aip-qozi).
 *
 * Other runtime methods on `Worker` from the SVO co-design
 * (`resolve()`/`assign()`) are intentionally NOT synthesized here — those
 * depend on broker integration and digital-tools dispatch, which are out of
 * scope for this adapter (see the SVO plan).
 *
 * @example
 * ```ts
 * import { Agent } from 'autonomous-agents'
 * import { agentAsWorker } from 'autonomous-agents/worker'
 * import { ask } from 'digital-workers'
 *
 * const reviewer = Agent({ name: 'CodeReviewer', role: seniorEng })
 * const worker = agentAsWorker(reviewer, {
 *   id: 'agent_reviewer',
 *   identity: 'did:web:example.com:agents:reviewer',
 * })
 * // Routes through generateObject (no channel needed):
 * const { answer } = await ask(worker, 'Is this PR safe to merge?')
 * ```
 */
export function agentAsWorker(
  agent: AutonomousAgent,
  options: AgentWorkerAdapterOptions = {}
): DigitalWorker {
  const name = options.name ?? agent.config.name
  const id = options.id ?? slugifyId(name)

  const worker: DigitalWorker = {
    id,
    name,
    type: 'agent',
    status: options.status ?? 'available',
    contacts: options.contacts ?? {},
    skills: options.skills ?? agent.config.role.skills,
    dispatch: agentDispatcher(agent, id, name, options),
  }

  if (options.preferences !== undefined) worker.preferences = options.preferences
  if (options.identity !== undefined) worker.identity = options.identity
  if (options.metadata !== undefined) worker.metadata = options.metadata

  return worker
}

/**
 * Build the `WorkerDispatcher` for an Agent filler.
 *
 * The `ask` verb routes through the shared {@link runAsk} builder so its
 * `generateObject` call is byte-for-byte identical to the prior
 * `autonomous-agents.ask`. Per-call `schema` / `context` from the
 * `WorkerAskInput` take precedence over the adapter's default `askOptions`,
 * which themselves default to the agent's own `config.model` /
 * `config.temperature` / `config.system`.
 *
 * The `approve` verb is **only attached when an explicit `approvePolicy` is
 * provided**. Granting an autonomous agent unconstrained approve authority is
 * a governance hazard; the policy is the SOLE authority shaping the verdict
 * (embedded verbatim in the system prompt, deterministic temperature=0 by
 * default). When the policy is omitted, `digital-workers.approve(agent, …)`
 * falls back to channel routing.
 *
 * The `notify` verb is always attached for an Agent filler and defaults to a
 * structured `console.log`, which does not count as sent. Agents have no human-style attention surface, so
 * notify is intentionally lightweight (no LLM round-trip). Callers wanting an
 * LLM acknowledgement wire their own `notifyHandler`.
 */
function agentDispatcher(
  agent: AutonomousAgent,
  id: string,
  name: string,
  options: AgentWorkerAdapterOptions
): WorkerDispatcher {
  const askOptions = options.askOptions
  const approvePolicy = options.approvePolicy
  const { notifyHandler = defaultAgentNotifyHandler } = options

  /**
   * Compose generation options the way `ask` does: agent config defaults, then
   * explicit adapter askOptions, then per-call schema. Used by all four
   * LLM-shape verbs so they share the same option-precedence rules.
   */
  const composeOptions = (perCallSchema?: unknown): AIGenerateOptions => {
    const merged: AIGenerateOptions = {
      ...(agent.config.model !== undefined && { model: agent.config.model }),
      ...(agent.config.temperature !== undefined && { temperature: agent.config.temperature }),
      ...(agent.config.system !== undefined && { system: agent.config.system }),
      ...askOptions,
    }
    if (perCallSchema !== undefined) {
      merged.schema = perCallSchema as unknown as JSONSchema
    }
    return merged
  }

  const agentRef = { id, type: 'agent' as const, name }

  const dispatcher: WorkerDispatcher = {
    async ask<T = string>(input: WorkerAskInput): Promise<WorkerAskOutput<T>> {
      const opts = composeOptions(input.schema)
      const answer = await runAsk<T>(input.question, input.context, opts)
      return { answer, answeredBy: agentRef }
    },

    // ----- LLM-shape verbs (PRD aip-2q19) -----

    async do<T = unknown>(input: WorkerDoInput): Promise<WorkerDoOutput<T>> {
      const opts = composeOptions(input.schema)
      const result = await runDo<T>(input.task, input.context, opts)
      return { result, doneBy: agentRef }
    },

    async decide<T = string>(input: WorkerDecideInput<T>): Promise<WorkerDecideOutput<T>> {
      const ctx =
        typeof input.context === 'string'
          ? input.context
          : input.context !== undefined
          ? JSON.stringify(input.context)
          : undefined
      const opts = composeOptions()
      const { options } = input
      // The model sees such words as `a | b`. A text that would not come back as it is, or that
      // looks like several options or like a type, needs a number instead.
      const areWords =
        options.every(
          (option) => typeof option === 'string' && !/[\r\n]| \| |^[\s|]|[\s|]$/.test(option)
        ) &&
        !(options.length === 1 && /\((number|integer|boolean|date)\)$/i.test(String(options[0])))
      const decision = areWords
        ? ((await runDecide<string>(options as string[], ctx, opts)) as T)
        : await runDecideByNumber(options, ctx, opts)
      return { decision, decidedBy: agentRef }
    },

    async generate<T = unknown>(input: WorkerGenerateInput): Promise<WorkerGenerateOutput<T>> {
      // Forward the whole shape; per-call schema/system overrides take precedence.
      const merged: AIGenerateOptions = {
        ...composeOptions(input.schema),
        prompt: input.prompt,
        ...(input.system !== undefined && { system: input.system }),
      }
      const content = await runGenerate<T>(merged)
      return { content, generatedBy: agentRef }
    },

    async is(input: WorkerIsInput): Promise<WorkerIsOutput> {
      const valid = await runIs(input.value, input.type)
      return { valid, checkedBy: agentRef }
    },
  }

  if (approvePolicy) {
    dispatcher.approve = async (input: WorkerApproveInput): Promise<WorkerApproveOutput> => {
      const schema: SimpleSchema = {
        approved: 'Whether the request should be approved (boolean)',
        notes: 'Reason for the decision, referencing the governing policy',
      }
      try {
        const result = await generateObject({
          model: approvePolicy.model ?? 'sonnet',
          schema,
          system:
            `You are an autonomous approval authority acting under this policy ` +
            `— DO NOT deviate from it under any circumstances:\n\n${approvePolicy.instructions}`,
          prompt:
            `Approval request: ${input.request}\n\n` +
            `Context: ${JSON.stringify(input.context ?? {})}\n\n` +
            `Render a verdict ('approved': true|false) and notes citing the policy.`,
          temperature: approvePolicy.temperature ?? 0,
        })
        const decision = result.object as unknown as { approved: unknown; notes: string }
        if (typeof decision.approved !== 'boolean') throw new Error('the model gave no verdict')
        return {
          approved: decision.approved,
          notes: decision.notes,
          approvedBy: { id, type: 'agent', name },
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err)
        const { defaultApproved } = approvePolicy
        if (defaultApproved === undefined) {
          throw new Error(`The agent "${name}" did not decide: ${reason}`, { cause: err })
        }
        return {
          approved: defaultApproved,
          notes: `The agent did not decide (${reason}); defaultApproved=${defaultApproved}`,
          byDefault: true,
        }
      }
    }
  }

  dispatcher.notify = async (input: WorkerNotifyInput): Promise<WorkerNotifyOutput> => {
    try {
      await notifyHandler(input.message, agent, {
        ...(input.priority !== undefined && { priority: input.priority }),
        ...(input.metadata !== undefined && { metadata: input.metadata }),
      })
      if (!options.notifyHandler) {
        return { sent: false, notes: 'no notifyHandler, so the message was only logged' }
      }
      return { sent: true }
    } catch (err) {
      return {
        sent: false,
        notes: `notifyHandler threw: ${err instanceof Error ? err.message : String(err)}`,
      }
    }
  }

  return dispatcher
}

/**
 * Default `notifyHandler` for Agent fillers — a structured `console.log` that
 * records the message + agent name. Agents have no human-style attention
 * surface; the default is lightweight and synchronous.
 */
function defaultAgentNotifyHandler(
  message: string,
  agent: AutonomousAgent,
  options?: { priority?: string; metadata?: Record<string, unknown> }
): void {
  console.log(
    `[autonomous-agents] notify(${agent.config.name}):`,
    message,
    options?.priority ? `[priority=${options.priority}]` : ''
  )
}

/**
 * Slugify an agent name into a deterministic Worker id.
 *
 * Lowercases, replaces non-alphanumerics with `-`, collapses runs, trims
 * leading/trailing dashes, and prefixes with `agent_` so the resulting id is
 * easy to recognise in logs. If the name is empty after slugification, falls
 * back to a stable random suffix.
 */
function slugifyId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (slug.length > 0) return `agent_${slug}`
  return `agent_${Math.random().toString(36).slice(2, 10)}`
}
