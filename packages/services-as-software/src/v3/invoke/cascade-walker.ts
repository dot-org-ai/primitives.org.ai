/**
 * runCascade — concrete cascade walker that drives a Service's
 * `binding.cascade` step-by-step, emitting {@link InvocationEvent}s as work
 * progresses.
 *
 * Round-8 status: **all four Function kinds dispatch for real.**
 *   - Generative: `ai-functions.generateObject` (round 6).
 *   - Agentic:    `ai-functions.generateText` with the tool-use loop
 *                 (`tools` + `stopWhen`) — round 7. Tools are looked up in
 *                 the `digital-tools` registry by `toolPermissions` name.
 *                 `modelHint` is honoured on the FunctionRef (round 8).
 *   - Code:       inline handler. An `ActionRef` fails the invocation.
 *   - Human:      real clarification gating via {@link ClarificationInbox}
 *                 — emits `clarification-needed`, awaits the matching
 *                 {@link ClarificationResponse} from the handle (round 8),
 *                 carries the response payload forward as the next step's
 *                 `carry`. Dwell capped at 30s in the in-memory walker; ADR-
 *                 0008 caps production at 30 days.
 *
 * The walker is decoupled from the FSM transitions in `runtime.ts`: the
 * caller (`runtime.ts`) emits `state-changed` events around the call, and
 * this module emits the per-step `cascade-progress`, `cost-incurred`,
 * `preview-available`, `clarification-needed`, and `evaluator-signoff`
 * events.
 *
 * **Cost capture is wire-only.** A `cost-incurred` event is emitted with a
 * {@link Money} amount derived from the LLM response (when available);
 * downstream ledger persistence (autonomous-finance Repo writes) lands in
 * round 9+.
 *
 * @packageDocumentation
 */

import { generateObject, generateText } from 'ai-functions'
import { z, type ZodTypeAny } from 'zod'

import type { Money } from 'business-as-code/finance'
import { getTool, type AnyTool, type FunctionRef, type ToolParameter } from 'digital-tools'

import type { ServiceInstance } from '../service.js'
import {
  type ClarificationInbox,
  ClarificationTimeoutError,
  MOCK_CLARIFICATION_DWELL_MS,
} from './clarification-inbox.js'
import { estimateCostFromUsage } from './cost-estimate.js'
import type { InvocationEvent } from './invocation-event.js'

// ============================================================================
// Public surface
// ============================================================================

/**
 * Inputs to {@link runCascade}.
 *
 * `emit` is the producer-side hook into the {@link InvocationHandle}'s
 * subscriber fan-out — the runtime in `runtime.ts` passes `handle.emit`
 * directly. `tenantRef` is forwarded for downstream attribution but is not
 * yet consumed (round 9+ will use it for ledger writes).
 *
 * `inbox` is the per-invocation {@link ClarificationInbox} the runtime
 * shares between this walker and the {@link InvocationHandleImpl}'s
 * `clarify(...)` method — Human FunctionRef steps `register` a request id
 * here and `await` the matching response.
 *
 * `signal` stops the walk: no step or tool starts after it aborts, a running
 * model call and a waiting human step end, and `runCascade` rejects. A running
 * `code` handler or tool does not get the signal, so it runs to its end.
 */
export interface RunCascadeOpts<TIn, TOut> {
  service: ServiceInstance<TIn, TOut>
  input: TIn
  emit: (event: InvocationEvent<TOut>) => void
  inbox: ClarificationInbox
  signal: AbortSignal
  tenantRef?: string
}

/**
 * Walk the Service's `binding.cascade` end-to-end, dispatching each
 * {@link FunctionRef} to its concrete runtime, and return the typed final
 * output.
 *
 * Round-8 dispatch matrix:
 *
 *   - `code`        — calls the inline `handler`; zero-cost emission. An
 *                     `ActionRef` handler fails the invocation.
 *   - `generative`  — real `ai-functions.generateObject` call against the
 *                     declared `modelHint` (or the runtime default), with
 *                     the Service's `schema.output` for the LAST generative
 *                     step and a `z.string()` schema for earlier ones.
 *   - `agentic`     — real `ai-functions.generateText` tool-use loop;
 *                     resolves `toolPermissions` against the `digital-tools`
 *                     registry and stops after 10 model calls. The step
 *                     fails at that limit and without a text at the end.
 *                     Honours `fn.modelHint` (round 8). `mode: 'supervised'`
 *                     additionally emits an `evaluator-signoff` event with
 *                     `verdict: 'advisory'` (UI gate lands round 9).
 *   - `human`       — emits `clarification-needed` and pauses on the
 *                     {@link ClarificationInbox} until the buyer calls
 *                     `handle.clarify(response)`. The response payload
 *                     becomes the next step's `carry`. `mode: 'autonomous'`
 *                     human steps (rare — declared via `oversight.mode`)
 *                     skip the prompt and emit an advisory sign-off
 *                     instead, leaving `carry` unchanged. Dwell capped at
 *                     30s per ADR-0008 (mock walker tunable).
 *
 * Errors throw; `runtime.ts` catches and emits the typed `'failed'` event,
 * with the exception of {@link ClarificationTimeoutError}, which the walker
 * itself converts to a typed `'failed'` event with `reason: 'timeout'`.
 */
export async function runCascade<TIn, TOut>(opts: RunCascadeOpts<TIn, TOut>): Promise<TOut> {
  const { service, input, emit, inbox, signal } = opts
  const cascade = service.binding.cascade

  // Find the index of the LAST generative step — only this step receives the
  // Service's output schema as the fallback; earlier generative steps fall
  // back to `z.string()`. Per-step Function-level output contracts (round-13)
  // override BOTH fallbacks via `GenerativeFunctionRef.outputSchema` — when a
  // step declares its own schema, the walker uses it regardless of position.
  const lastGenerativeIdx = findLastGenerativeIdx(cascade)

  // Carry the value forward through the cascade. Starts as the typed input;
  // the type erodes to `unknown` once we cross any generative/agentic/human
  // step (they don't preserve TIn → TOut composition yet).
  let current: unknown = input

  for (let i = 0; i < cascade.length; i++) {
    signal.throwIfAborted()
    const fn = cascade[i]!
    const pct = ((i + 1) / cascade.length) * 100

    emit({ kind: 'cascade-progress', functionRef: fn.name, pct })

    switch (fn.kind) {
      case 'code': {
        current = await runCodeStep(fn, current)
        emit({
          kind: 'cost-incurred',
          cost: { amount: 0n, currency: 'USD' } satisfies Money,
          functionRef: fn.name,
        })
        break
      }

      case 'generative': {
        const isLast = i === lastGenerativeIdx
        // Per-step opt-in: when the FunctionRef declares its own
        // `outputSchema`, use it; otherwise fall back to the Service's
        // `schema.output` for the LAST generative step and `z.string()` for
        // earlier ones.
        const declaredSchema = fn.outputSchema as ZodTypeAny | undefined
        const stepSchema: ZodTypeAny =
          declaredSchema ?? (isLast ? (service.schema.output as unknown as ZodTypeAny) : z.string())
        const { value, costUsd, model } = await runGenerativeStep<TIn>({
          fn,
          service,
          input,
          carry: current,
          schema: stepSchema,
          signal,
        })
        current = value
        emit({
          kind: 'cost-incurred',
          cost: { amount: usdToMicroCents(costUsd), currency: 'USD' } satisfies Money,
          functionRef: fn.name,
          ...(model !== undefined && { model }),
        })
        // Emit a partial preview keyed by the Function's name so the
        // customer-runtime can render mid-cascade output.
        emit({
          kind: 'preview-available',
          slot: fn.name,
          payload: isLast ? (value as Partial<TOut>) : ({} as Partial<TOut>),
        })
        break
      }

      case 'agentic': {
        const isLast = i === cascade.length - 1
        const stepSchema: ZodTypeAny = isLast
          ? (service.schema.output as unknown as ZodTypeAny)
          : z.string()
        const { value } = await runAgenticStep<TIn>({
          fn,
          service,
          input,
          carry: current,
          schema: stepSchema,
          emit: (event) => emit(event as InvocationEvent<TOut>),
          stepProgressBase: pct,
          signal,
        })
        current = value
        // Emit a partial preview keyed by the Function's name so the
        // customer-runtime can render mid-cascade output.
        emit({
          kind: 'preview-available',
          slot: fn.name,
          payload: isLast ? (value as Partial<TOut>) : ({} as Partial<TOut>),
        })
        // Supervised mode: emit an advisory sign-off event after the loop
        // completes. Round 8 widened the InvocationEvent union to include
        // `'advisory'` directly; the real supervision UI gate lands round 9.
        if (fn.mode === 'supervised') {
          emit({
            kind: 'evaluator-signoff',
            reviewer: fn.persona ?? fn.name,
            verdict: 'advisory',
            rationale: 'supervised-mode auto-advisory — UI gate lands round 9',
          })
        }
        break
      }

      case 'human': {
        // Autonomous-mode human step (rare, but legal per the FunctionRef
        // shape — `oversight.mode === 'autonomous'`): skip the clarification
        // prompt entirely, emit an advisory sign-off so observers know the
        // step ran, and continue with `carry` unchanged. The semantics
        // mirror agentic supervised-mode: informational only, not load-
        // bearing.
        if (fn.oversight?.mode === 'autonomous') {
          emit({
            kind: 'evaluator-signoff',
            reviewer: fn.name,
            verdict: 'advisory',
            rationale: 'human step in autonomous mode — clarification skipped',
          })
          emit({
            kind: 'cost-incurred',
            cost: { amount: 0n, currency: 'USD' } satisfies Money,
            functionRef: fn.name,
          })
          break
        }

        // Standard path: emit a `clarification-needed` event, register a
        // pending request id with the inbox, and `await` the matching
        // `ClarificationResponse` delivered via `handle.clarify(response)`.
        // The response payload becomes the next step's `carry` value.
        const requestId = `clr:${fn.$id}:${i}`
        const question =
          fn.description ?? `Human step '${fn.name}' requires clarification to proceed.`
        emit({
          kind: 'clarification-needed',
          request: { id: requestId, question },
        })
        try {
          const response = await inbox.register(requestId, MOCK_CLARIFICATION_DWELL_MS, signal)
          // Use the typed payload when present; fall back to `choice` for
          // picker-style responses; preserve `carry` as a last resort so the
          // cascade can still progress on a no-op acknowledgement.
          if (response.payload !== undefined) {
            current = response.payload
          } else if (response.choice !== undefined) {
            current = response.choice
          }
          // else: keep `current` unchanged — the buyer acknowledged without
          // supplying new data.
        } catch (err) {
          if (err instanceof ClarificationTimeoutError) {
            // Convert the dwell-timeout sentinel into a typed `'failed'`
            // event and stop the cascade. `runtime.ts` would also catch the
            // throw and emit a generic external-failure; doing it inline
            // gives us the precise `reason: 'timeout'` discriminator.
            inbox.forget(requestId)
            emit({
              kind: 'failed',
              reason: 'timeout',
              detail: err.message,
            })
            // Re-throw a simple error so `runtime.ts`'s try/catch settles
            // the result Deferred via its existing path. Use a sentinel
            // that runtime.ts can recognise to suppress the duplicate
            // `'failed'` emission.
            throw new CascadeAlreadyFailedError(err.message)
          }
          throw err
        }
        emit({
          kind: 'cost-incurred',
          cost: { amount: 0n, currency: 'USD' } satisfies Money,
          functionRef: fn.name,
        })
        break
      }
    }
  }

  // The cascade's final value is the Service's typed TOut. We trust the LAST
  // generative step (or the LAST code step if no generative is present) to
  // have produced a value matching `service.schema.output`. A future round
  // will validate against the Standard Schema before returning.
  return current as TOut
}

// ============================================================================
// Per-kind dispatchers
// ============================================================================

/**
 * Code Function — invoke the inline handler. An `ActionRef` string is refused,
 * because nothing here can run the action yet.
 */
async function runCodeStep(
  fn: Extract<FunctionRef, { kind: 'code' }>,
  carry: unknown
): Promise<unknown> {
  const handler = fn.handler
  if (typeof handler === 'function') {
    // Inline handler — TInput / TOutput are erased to `unknown` here because
    // the cascade carries a heterogeneous value-stream the compiler can't
    // narrow without per-step types (round 7+ work).
    const fnHandler = handler as (input: unknown) => unknown | Promise<unknown>
    return await fnHandler(carry)
  }
  // Passing the input on would deliver it as the result of work that nobody did
  throw new Error(
    `Code step '${fn.name}' names the action '${handler}', which is not supported. Give a function as its handler.`
  )
}

/**
 * Generative Function — real `ai-functions.generateObject` dispatch.
 *
 * Prompt is naïve concatenation for round 6: `service.name + service.promise
 * + JSON.stringify(input) + fn.name`. Better prompt-templating (Function-
 * level prompts, carry-value injection, system-prompt composition) lands in
 * round 7+ alongside per-step output schemas.
 *
 * `modelHint` is forwarded to `generateObject` as the `model` arg; the
 * default falls back to a published alias (`'sonnet'`) when the Function
 * declares no preference. Model-selection policy (cost/availability/track-
 * record) lands later — for round 6 the hint is honoured verbatim.
 */
async function runGenerativeStep<TIn>(opts: {
  fn: Extract<FunctionRef, { kind: 'generative' }>
  service: ServiceInstance<TIn, unknown>
  input: TIn
  carry: unknown
  schema: ZodTypeAny
  signal: AbortSignal
}): Promise<{ value: unknown; costUsd: number; model: string }> {
  const { fn, service, input, schema, signal } = opts
  const prompt = [
    `Service: ${service.name}`,
    `Promise: ${service.promise}`,
    `Input: ${safeStringify(input)}`,
    `Step: ${fn.name}`,
  ].join('\n\n')
  const model = fn.modelHint ?? 'sonnet'

  const result = await generateObject({
    model,
    schema,
    prompt,
    abortSignal: signal,
  })

  // ai-functions.generateObject returns `usage` as `unknown` —
  // estimateCostFromUsage handles the duck-typing and (round-11) routes
  // through `ai-functions.BudgetTracker` for real per-model pricing.
  const costUsd = estimateCostFromUsage(result.usage, model)
  return { value: result.object, costUsd, model }
}

/**
 * Agentic Function — real `ai-functions.generateText` tool-use loop dispatch.
 *
 * Resolves each name in `fn.toolPermissions` against the global
 * `digital-tools` registry, converts each `Tool` to the AI-SDK tool shape
 * (`{ description, inputSchema: zod, execute }`), then calls
 * `generateText({ tools, stopWhen })`. The AI SDK drives the
 * model→tool→model loop internally; `stopWhen` ends it after 10 model calls.
 * Without `stopWhen` it would end after the first one.
 *
 * It throws when the model still asks for tools at the limit, or ends without
 * a text, because there is no result then. It emits `cost-incurred` for all
 * model calls that ended, also when it throws.
 *
 * The limit is always 10 — round 8 will read this off
 * the {@link AgenticFunctionRef} (e.g. an `iterationLimit` field or a
 * derivation from `concurrency`). The `persona` field is appended to the
 * system prompt when non-empty.
 *
 * Missing tools throw with a `Tool not registered: <name>` message;
 * `runtime.ts` catches and emits the typed `'failed'` event with
 * `reason: 'external-failure'` and that string as `detail`.
 *
 * Per-iteration tracing is currently approximate: `cascade-progress` events
 * are emitted via the `onStepFinish` callback (one per model step); a
 * `preview-available` event with an empty payload is emitted alongside so
 * the customer-runtime knows the loop made forward progress.
 */
async function runAgenticStep<TIn>(opts: {
  fn: Extract<FunctionRef, { kind: 'agentic' }>
  service: ServiceInstance<TIn, unknown>
  input: TIn
  carry: unknown
  schema: ZodTypeAny
  emit: (event: InvocationEvent<unknown>) => void
  stepProgressBase: number
  signal: AbortSignal
}): Promise<{ value: unknown }> {
  const { fn, service, input, carry, schema, emit, stepProgressBase, signal } = opts

  // Round-7 cap. TODO(round 8): read from `fn` (e.g. `fn.iterationLimit`).
  const maxIterations = 10

  // Resolve tools by id from the global digital-tools registry. Missing
  // tools are a hard failure: the cascade can't proceed if a permission
  // resolves to nothing, so we throw with a deterministic message and let
  // runtime.ts emit the typed `'failed'` event.
  const requestedNames = fn.toolPermissions ?? []
  const resolved: AnyTool[] = []
  for (const name of requestedNames) {
    const tool = getTool(name)
    if (!tool) {
      throw new Error(`Tool not registered: ${name}`)
    }
    resolved.push(tool)
  }

  // Convert each digital-tools `Tool` to the AI-SDK tool shape. The SDK
  // expects `{ description, inputSchema: zod, execute }`. We synthesise a
  // permissive Zod schema from the tool's `ToolParameter[]` (each parameter
  // becomes a top-level property; required-ness honoured).
  const sdkTools: Record<
    string,
    { description: string; inputSchema: ZodTypeAny; execute: (args: unknown) => Promise<unknown> }
  > = {}
  for (const tool of resolved) {
    sdkTools[tool.id] = {
      description: tool.description,
      inputSchema: toolParametersToZod(tool.parameters),
      execute: async (args: unknown) => {
        signal.throwIfAborted()
        // The Tool's handler signature varies; pass the args through. The
        // arity-2 (`(input, ctx)`) form receives `undefined` for ctx in
        // this dispatcher — SVO broker integration lands in round 8.
        const handler = tool.handler as (input: unknown) => unknown | Promise<unknown>
        return await handler(args)
      },
    }
  }

  // Build the system + user prompts. Persona becomes part of the system
  // prompt when present so the agent narrates as that role.
  const systemParts = [
    `You are an agentic worker dispatched by service "${service.name}".`,
    `Promise: ${service.promise}`,
  ]
  if (fn.persona) {
    systemParts.push(`Persona: ${fn.persona}`)
  }
  const system = systemParts.join('\n\n')

  const prompt = [
    `Step: ${fn.name}`,
    `Input: ${safeStringify(input)}`,
    `Carry value from previous step: ${safeStringify(carry)}`,
    `Available tools: ${requestedNames.join(', ') || '(none)'}`,
    `Use the tools to complete the step. When you have a final answer that satisfies ` +
      `the schema, return plain text describing it.`,
  ].join('\n\n')

  // Round 8: AgenticFunctionRef now declares `modelHint`, mirroring
  // GenerativeFunctionRef. Honour the hint when present; default to
  // 'sonnet'. Round 9 will route through ModelPolicy for cost/availability/
  // track-record-aware selection.
  const model = fn.modelHint ?? 'sonnet'

  const emitCost = (usage: unknown) =>
    emit({
      kind: 'cost-incurred',
      cost: {
        amount: usdToMicroCents(estimateCostFromUsage(usage, model)),
        currency: 'USD',
      } satisfies Money,
      functionRef: fn.name,
      model,
    })

  type TextResult = Awaited<ReturnType<typeof generateText>>
  const finished: Array<TextResult['steps'][number]> = []
  // `GenerateTextOptions` does not declare these two, but passes them on to the AI SDK
  const loop = {
    stopWhen: ({ steps }: { steps: readonly unknown[] }) => steps.length >= maxIterations,
    // Called after each model call and its tools
    onStepFinish: (step: TextResult['steps'][number]) => {
      finished.push(step)
      emit({
        kind: 'cascade-progress',
        functionRef: fn.name,
        pct: stepProgressBase + (finished.length / maxIterations) * 0.0001,
      })
      emit({
        kind: 'preview-available',
        slot: `${fn.name}:iter:${finished.length}`,
        payload: {},
      })
    },
  }
  let result: TextResult
  try {
    result = await generateText({
      model,
      system,
      prompt,
      tools: sdkTools,
      abortSignal: signal,
      ...loop,
    })
  } catch (error) {
    // The calls before the one that failed were paid for
    if (finished.length > 0) {
      emitCost({
        inputTokens: sum(finished.map(({ usage }) => usage.inputTokens)),
        outputTokens: sum(finished.map(({ usage }) => usage.outputTokens)),
      })
    }
    throw error
  }
  // `usage` has only the last call
  emitCost(result.totalUsage)

  // Not `finishReason`: a provider can give another one with a tool call
  if (result.toolCalls.length > 0) {
    throw new Error(
      `Agentic step '${fn.name}' reached the limit of ${maxIterations} model calls, and the model still asked for tools`
    )
  }
  if (!result.text.trim()) {
    throw new Error(
      `Agentic step '${fn.name}' has no result: the model ended with no text (finish reason '${result.finishReason}')`
    )
  }

  // The final value is either the schema-typed text (when the schema is
  // string-y) or a coerced parse of the text. Round 7 keeps this loose:
  // we trust the model's final text for non-string schemas; round 8 will
  // route through `generateObject` for the final shaping pass.
  const finalText = result.text
  let value: unknown = finalText
  if (schema._def?.typeName !== 'ZodString') {
    // Best-effort coercion — if the model emitted JSON, parse it; else
    // keep the raw text and let the consumer's runtime validate.
    try {
      value = JSON.parse(finalText) as unknown
    } catch {
      value = finalText
    }
  }

  return { value }
}

// ============================================================================
// Helpers
// ============================================================================

/**
 * Convert a digital-tools `ToolParameter[]` into a single Zod object schema
 * suitable for the AI SDK's `tools[name].inputSchema` slot.
 *
 * Round-7 simplification: each parameter becomes a `z.unknown()` field with
 * a description copied across. One with `required: true` must be there: the
 * SDK tells the model about a call without it, and does not run the tool.
 * Round 8 will route through a JSON-Schema → Zod converter so per-field
 * validation kicks in (today the model's tool-call args are passed through
 * to the tool handler unchecked beyond presence/absence).
 */
function toolParametersToZod(params: ReadonlyArray<ToolParameter>): ZodTypeAny {
  const shape: Record<string, ZodTypeAny> = {}
  for (const p of params) {
    // `z.unknown()` alone accepts a missing value, also in the JSON schema that the model gets
    const field: ZodTypeAny = p.required
      ? z.unknown().refine((value) => value !== undefined, 'Required')
      : z.unknown()
    shape[p.name] = field.describe(p.description)
  }
  return z.object(shape)
}

/**
 * Index of the LAST generative cascade step, or `-1` if none. Only this
 * step receives the Service's `schema.output` (round 6 simplification).
 */
function findLastGenerativeIdx(cascade: ReadonlyArray<FunctionRef>): number {
  for (let i = cascade.length - 1; i >= 0; i--) {
    if (cascade[i]!.kind === 'generative') return i
  }
  return -1
}

/** The sum of token counts, in which an unknown one counts as 0 */
function sum(counts: Array<number | undefined>): number {
  return counts.reduce<number>((total, count) => total + (count ?? 0), 0)
}

/** JSON.stringify with bigint coercion (transactions carry bigint amounts). */
function safeStringify(v: unknown): string {
  return JSON.stringify(v, (_k, val) => (typeof val === 'bigint' ? val.toString() : val))
}

/**
 * Convert a USD-denominated dollar float to a `bigint` micro-cent count
 * (1e-6 of a cent). Stays in {@link Money}'s smallest-unit convention while
 * preserving sub-cent precision for cheap LLM calls.
 */
function usdToMicroCents(usd: number): bigint {
  // 1 USD = 100 cents = 100_000_000 micro-cents.
  return BigInt(Math.round(usd * 100_000_000))
}

// ============================================================================
// Sentinel error
// ============================================================================

/**
 * Sentinel thrown by the cascade walker after it has already emitted a
 * typed `'failed'` event (currently only the human-step dwell-timeout path).
 * The runtime in `runtime.ts` recognises this and skips the generic
 * external-failure emission so the consumer sees exactly one failure event.
 */
export class CascadeAlreadyFailedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CascadeAlreadyFailedError'
  }
}
