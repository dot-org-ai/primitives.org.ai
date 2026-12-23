/**
 * runCascade — concrete cascade walker that drives a Service's
 * `binding.cascade` step-by-step, emitting {@link InvocationEvent}s as work
 * progresses.
 *
 * Round-8 status: **all four Function kinds dispatch for real.**
 *   - Generative: `ai-functions.generateObject` (round 6).
 *   - Agentic:    `ai-functions.generateText` with the tool-use loop
 *                 (`tools` + `maxSteps`) — round 7. Tools are looked up in
 *                 the `digital-tools` registry by `toolPermissions` name.
 *                 `modelHint` is honoured on the FunctionRef (round 8).
 *   - Code:       inline handler. An `ActionRef` fails the invocation.
 *   - Human:      real clarification gating via {@link ClarificationInbox}
 *                 — emits `clarification-needed`, awaits the matching
 *                 {@link ClarificationResponse} from the handle (round 8),
 *                 carries the response payload forward as the next step's
 *                 `carry`. It waits `clarificationTimeout`, by default 30s;
 *                 ADR-0008 caps production at 30 days.
 *
 * The walker is decoupled from the FSM transitions in `runtime.ts`: the
 * caller (`runtime.ts`) emits `state-changed` events around the call, and
 * this module emits the per-step `cascade-progress`, `cost-incurred`,
 * `preview-available` and `clarification-needed` events.
 *
 * **Cost capture is wire-only.** A `cost-incurred` event is emitted with a
 * {@link Money} amount derived from the LLM response (when available);
 * downstream ledger persistence (autonomous-finance Repo writes) lands in
 * round 9+.
 *
 * @packageDocumentation
 */

import {
  cutOffReason,
  generateObject,
  generateText,
  toolInputForModel,
  toolNamesForModel,
} from 'ai-functions'
import { z, type ZodTypeAny } from 'zod'

import type { Money } from 'business-as-code/finance'
import { getTool, toolInputSchema, type AnyTool, type FunctionRef } from 'digital-tools'

import type { ServiceInstance } from '../service.js'
import {
  type ClarificationInbox,
  ClarificationTimeoutError,
  NoReaderError,
  MOCK_CLARIFICATION_DWELL_MS,
} from './clarification-inbox.js'
import { estimateCostFromSteps, estimateCostFromUsage, isEstimated } from './cost-estimate.js'
import type {
  ClarificationRequest,
  ClarificationResponse,
  InvocationEvent,
} from './invocation-event.js'
import { copyOutput, tryCopy } from './copy-output.js'
import { READER_WAIT_MS } from './handle.js'
import { asksApproval, isApproval, isRefusal, needsSignOff, SIGN_OFF_CHOICES } from './sign-off.js'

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
  /** How long a human step or a sign-off waits for an answer. By default 30 seconds. */
  clarificationTimeout?: number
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
 *                     Honours `fn.modelHint` (round 8).
 *   - `human`       — emits `clarification-needed` and pauses on the
 *                     {@link ClarificationInbox} until the buyer calls
 *                     `handle.clarify(response)`. With the rationale
 *                     `'approval'` or `'regulatory'` it asks for an approval
 *                     of its `carry`, as a sign-off does (see below). With
 *                     another one, the response payload or choice becomes the
 *                     next step's `carry`, and the choice `'reject'` ends the
 *                     invocation like a refused sign-off. `mode: 'autonomous'`
 *                     human steps (rare — declared via `oversight.mode`)
 *                     are skipped: nobody is asked, `carry` is unchanged and
 *                     the `cascade-progress` event has `skipped: true`. The wait
 *                     for an answer is limited by `clarificationTimeout`.
 *
 * **Sign-off.** An agentic step in `manual` or `supervised` mode or with
 * `signOff: 'human'`, and a code or generative step with such an `oversight`,
 * asks a person after its work: a `clarification-needed` event with the output
 * and the choices `'approve'` and `'reject'`. No preview and no later step gets
 * the output before the approval. The output is copied for the question, and
 * that copy goes on, so it has to be plain data. The invocation fails after a refusal
 * (`'evaluator-blocked'`), without an answer in time (`'timeout'`), after an
 * answer that is neither, and when nobody reads the events for five seconds.
 *
 * Errors throw; `runtime.ts` catches and emits the typed `'failed'` event. Its
 * reason is that of a {@link CascadeFailedError}, or else `'external-failure'`.
 */
export async function runCascade<TIn, TOut>(opts: RunCascadeOpts<TIn, TOut>): Promise<TOut> {
  const { service, input, emit, inbox, signal } = opts
  const { clarificationTimeout = MOCK_CLARIFICATION_DWELL_MS } = opts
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

  /** Emit `clarification-needed` and wait for the answer from `handle.clarify()` */
  async function ask(
    name: string,
    request: ClarificationRequest<TOut>
  ): Promise<ClarificationResponse> {
    emit({ kind: 'clarification-needed', request })
    try {
      return await inbox.register(request.id, clarificationTimeout, signal)
    } catch (err) {
      if (err instanceof NoReaderError) {
        throw new Error(
          `Step '${name}' asks a person, but nobody read handle.events for ${
            READER_WAIT_MS / 1000
          } seconds. Read them, and answer the 'clarification-needed' event with handle.clarify()`
        )
      }
      if (!(err instanceof ClarificationTimeoutError)) throw err
      inbox.forget(request.id)
      throw new CascadeFailedError('timeout', err.message)
    }
  }

  /**
   * The preview of a step. If the service asks for an approval, a change of it does not change what
   * is delivered, unless the value cannot be copied, which only one without an approval can be.
   */
  const copiesPreview = cascade.some((fn) => asksApproval(fn, service))
  function preview(value: unknown): Partial<TOut> {
    const copied = copiesPreview ? tryCopy(value) : undefined
    return (copied ? copied.copy : value) as Partial<TOut>
  }

  /** End the invocation, because a person refused. A text in the answer is the reason. */
  function refuse(what: string, { payload }: ClarificationResponse): never {
    const rationale = typeof payload === 'string' && payload ? `: ${payload}` : ''
    throw new CascadeFailedError('evaluator-blocked', `${what} was refused${rationale}`)
  }

  /**
   * Return the output only if a person approved it. Only the choice `'approve'` does that. The
   * result is a copy from before the question, so a later change of the output has no effect.
   */
  async function askApproval(
    name: string,
    request: { id: string; question: string; output: unknown }
  ): Promise<unknown> {
    signal.throwIfAborted()
    let output: unknown
    try {
      output = copyOutput(request.output)
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      throw new Error(
        `Step '${name}' cannot ask for an approval, because ${why}. A person can approve only plain data`
      )
    }
    const response = await ask(name, { ...request, output, choices: [...SIGN_OFF_CHOICES] })
    if (response.choice === 'approve') return output
    if (isRefusal(response)) refuse(`The output of the step '${name}'`, response)
    throw new Error(
      `Step '${name}' has no approval: the answer has to have the choice 'approve' or 'reject'`
    )
  }

  /** Return the output if a person approved it, or if the step needs no person */
  async function signOff(fn: FunctionRef, index: number, output: unknown): Promise<unknown> {
    if (!needsSignOff(fn, service)) return output
    const question = `Do you approve the output of the step '${fn.name}'?`
    return askApproval(fn.name, { id: `sgn:${fn.$id}:${index}`, question, output })
  }

  for (let i = 0; i < cascade.length; i++) {
    signal.throwIfAborted()
    const fn = cascade[i]!
    const pct = ((i + 1) / cascade.length) * 100

    // A human step in autonomous mode asks nobody, so there is no review to report
    const skipped = fn.kind === 'human' && fn.oversight?.mode === 'autonomous'
    emit({ kind: 'cascade-progress', functionRef: fn.name, pct, ...(skipped && { skipped }) })

    switch (fn.kind) {
      case 'code': {
        current = await runCodeStep(fn, current)
        emit({
          kind: 'cost-incurred',
          cost: { amount: 0n, currency: 'USD' } satisfies Money,
          functionRef: fn.name,
        })
        current = await signOff(fn, i, current)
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
        const { value } = await runGenerativeStep<TIn>({
          fn,
          service,
          input,
          carry: current,
          schema: stepSchema,
          emit: emit as (event: InvocationEvent<unknown>) => void,
          signal,
        })
        current = await signOff(fn, i, value)
        // Emit a partial preview keyed by the Function's name so the
        // customer-runtime can render mid-cascade output.
        emit({
          kind: 'preview-available',
          slot: fn.name,
          payload: isLast ? preview(current) : ({} as Partial<TOut>),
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
        current = await signOff(fn, i, value)
        // Emit a partial preview keyed by the Function's name so the
        // customer-runtime can render mid-cascade output.
        emit({
          kind: 'preview-available',
          slot: fn.name,
          payload: isLast ? preview(current) : ({} as Partial<TOut>),
        })
        break
      }

      case 'human': {
        // Its `cascade-progress` event says that it was skipped. `current` stays unchanged.
        if (skipped) {
          emit({
            kind: 'cost-incurred',
            cost: { amount: 0n, currency: 'USD' } satisfies Money,
            functionRef: fn.name,
          })
          break
        }

        // Emit a `clarification-needed` event and wait for the matching
        // `ClarificationResponse` from `handle.clarify(response)`.
        const requestId = `clr:${fn.$id}:${i}`
        const question =
          fn.description ?? `Human step '${fn.name}' requires clarification to proceed.`
        if (isApproval(fn)) {
          // The answer is not the result: it is what the person approved
          current = await askApproval(fn.name, { id: requestId, question, output: current })
        } else {
          const response = await ask(fn.name, { id: requestId, question, refuseWith: 'reject' })
          if (isRefusal(response)) refuse(`The step '${fn.name}'`, response)
          // The payload is the work of the person, or else the choice is. With
          // `'approve'` or neither, the person passes on what the step got.
          if (response.payload !== undefined) current = response.payload
          else if (response.choice !== undefined && response.choice !== 'approve') {
            current = response.choice
          }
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
 *
 * It emits `cost-incurred` for the answer, also when it throws because the
 * answer was cut off or does not fit the schema.
 */
async function runGenerativeStep<TIn>(opts: {
  fn: Extract<FunctionRef, { kind: 'generative' }>
  service: ServiceInstance<TIn, unknown>
  input: TIn
  carry: unknown
  schema: ZodTypeAny
  emit: (event: InvocationEvent<unknown>) => void
  signal: AbortSignal
}): Promise<{ value: unknown }> {
  const { fn, service, input, schema, emit, signal } = opts
  const prompt = [
    `Service: ${service.name}`,
    `Promise: ${service.promise}`,
    `Input: ${safeStringify(input)}`,
    `Step: ${fn.name}`,
  ].join('\n\n')
  const model = fn.modelHint ?? 'sonnet'

  // ai-functions.generateObject returns `usage` as `unknown` —
  // estimateCostFromUsage handles the duck-typing and (round-11) routes
  // through `ai-functions.BudgetTracker` for real per-model pricing.
  const emitCost = (paid: { usage?: unknown; providerMetadata?: unknown }) => {
    const costUsd = estimateCostFromUsage(paid.usage, model, paid.providerMetadata)
    emit({
      kind: 'cost-incurred',
      cost: { amount: usdToMicroCents(costUsd), currency: 'USD' } satisfies Money,
      functionRef: fn.name,
      model,
      ...(isEstimated(paid) && { estimated: true as const }),
    })
  }

  let result: Awaited<ReturnType<typeof generateObject>>
  try {
    result = await generateObject({
      model,
      schema,
      prompt,
      abortSignal: signal,
    })
  } catch (error) {
    // An error about an answer has its usage. Without an answer, nothing was paid for.
    if (error instanceof Error && 'usage' in error) emitCost(error)
    throw error
  }
  emitCost(result)
  return { value: result.object }
}

/**
 * Agentic Function — real `ai-functions.generateText` tool-use loop dispatch.
 *
 * Resolves each name in `fn.toolPermissions` against the global
 * `digital-tools` registry, converts each `Tool` to the AI-SDK tool shape
 * (`{ description, inputSchema, execute }`), then calls
 * `generateText({ tools, maxSteps })`. The AI SDK drives the
 * model→tool→model loop internally; `maxSteps` ends it after 10 model calls.
 * Without `maxSteps` it would end after the first one.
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
  // expects `{ description, inputSchema, execute }`. The key is a name that
  // every provider accepts; the ID of a tool can have dots, which they refuse.
  const names = toolNamesForModel(requestedNames)
  const sdkTools: Record<
    string,
    {
      description: string
      inputSchema: ReturnType<typeof toolInputForModel>
      execute: (args: unknown) => Promise<unknown>
    }
  > = {}
  for (const tool of resolved) {
    sdkTools[names.toModel(tool.id)] = {
      description: tool.description,
      inputSchema: toolInputForModel(toolInputSchema(tool)),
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
    `Available tools: ${requestedNames.map(names.toModel).join(', ') || '(none)'}`,
    `Use the tools to complete the step. When you have a final answer that satisfies ` +
      `the schema, return plain text describing it.`,
  ].join('\n\n')

  // Round 8: AgenticFunctionRef now declares `modelHint`, mirroring
  // GenerativeFunctionRef. Honour the hint when present; default to
  // 'sonnet'. Round 9 will route through ModelPolicy for cost/availability/
  // track-record-aware selection.
  const model = fn.modelHint ?? 'sonnet'

  type TextResult = Awaited<ReturnType<typeof generateText>>
  const finished: Array<TextResult['steps'][number]> = []
  // Called after each model call and its tools
  const onStepFinish = (step: TextResult['steps'][number]) => {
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
  }
  let result: TextResult
  try {
    result = await generateText({
      model,
      system,
      prompt,
      tools: sdkTools,
      abortSignal: signal,
      maxSteps: maxIterations,
      onStepFinish,
    })
  } finally {
    // Also if a call failed, because those before it were paid for
    if (finished.length > 0) {
      emit({
        kind: 'cost-incurred',
        cost: {
          amount: usdToMicroCents(estimateCostFromSteps(finished, model)),
          currency: 'USD',
        } satisfies Money,
        functionRef: fn.name,
        model,
        ...(finished.some(isEstimated) && { estimated: true as const }),
      })
    }
  }

  const reason = cutOffReason(result)
  if (reason) {
    const limit =
      reason === 'length' ? 'its limit of output tokens' : 'the end of its context window'
    throw new Error(
      `Agentic step '${fn.name}' has no complete result: the answer was cut off when the model reached ${limit}`
    )
  }
  // Not `finishReason`: a provider can give another one with a tool call
  if (result.toolCalls.length > 0) {
    const wanted = result.toolCalls.map(({ toolName }) => names.toOriginal(toolName)).join(', ')
    throw new Error(
      `Agentic step '${fn.name}' reached the limit of ${maxIterations} model calls, and the model still asked for tools: ${wanted}`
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
 * Index of the LAST generative cascade step, or `-1` if none. Only this
 * step receives the Service's `schema.output` (round 6 simplification).
 */
function findLastGenerativeIdx(cascade: ReadonlyArray<FunctionRef>): number {
  for (let i = cascade.length - 1; i >= 0; i--) {
    if (cascade[i]!.kind === 'generative') return i
  }
  return -1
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
// Failure with a reason
// ============================================================================

/** Ends the invocation with this reason in its `'failed'` event, and not `'external-failure'` */
export class CascadeFailedError extends Error {
  constructor(readonly reason: 'timeout' | 'evaluator-blocked', message: string) {
    super(message)
    this.name = 'CascadeFailedError'
  }
}
