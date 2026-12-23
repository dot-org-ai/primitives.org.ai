/**
 * AI Generation functions with automatic model resolution and routing
 *
 * Wraps AI SDK generateObject and generateText with smart model routing:
 * - Simple aliases: 'opus', 'sonnet', 'gpt-4o'
 * - Full IDs: 'anthropic/claude-sonnet-4.5'
 * - Auto-routes to native SDKs for openai/anthropic/google
 *
 * @packageDocumentation
 */

import {
  createTextStreamResponse,
  generateText as sdkGenerateText,
  streamText as sdkStreamText,
  Output,
  type LanguageModel,
} from 'ai'
import { schema as convertSchema, type SimpleSchema, type ValueOfSchema } from './schema.js'
import { isZodSchema } from './type-guards.js'
import { assertFilled } from './prompt.js'
import { withToolNames } from './model-tools.js'
import { BrokenStreamError, requireFinish, textOrError } from './broken-stream.js'
import { BudgetExceededError } from './budget.js'
import { countRequests } from './budget-calls.js'
import { BlockedAnswerError, type SentEnd } from './blocked-answer.js'
import {
  blockedErrorOf,
  completeText,
  cutOffMessage,
  cutOffReason,
  limitErrorOf,
  OutputLimitError,
  requestErrorOf,
  streamEnd,
  type End,
} from './output-limit.js'
import type { ZodTypeAny } from 'zod'

// For code that uses only `ai-functions/generate`
export {
  BlockedAnswerError,
  BrokenStreamError,
  BudgetExceededError,
  cutOffReason,
  OutputLimitError,
}

type ModelArg = string | LanguageModel
type SchemaArg = ZodTypeAny | SimpleSchema

/** The texts of a message, whose content can also be a list of parts */
const textsOf = (content: unknown): unknown[] =>
  Array.isArray(content)
    ? content.map((part: { text?: unknown } | null | undefined) => part?.text)
    : [content]

/** Never send a prompt that still has a placeholder for the value of a promise */
const checkPrompts = ({
  prompt,
  system,
  messages = [],
}: Pick<GenerateTextOptions, 'prompt' | 'system' | 'messages'>): void =>
  assertFilled(prompt, system, ...messages.flatMap(({ content }) => textsOf(content)))

type SdkOptions = Parameters<typeof sdkGenerateText>[0]
type SdkStreamOptions = Parameters<typeof sdkStreamText>[0]

/** The settings of a call that the AI SDK reads under the same name */
type CallSettings = Pick<
  SdkOptions,
  | 'maxOutputTokens'
  | 'temperature'
  | 'topP'
  | 'topK'
  | 'presencePenalty'
  | 'frequencyPenalty'
  | 'stopSequences'
  | 'seed'
  | 'maxRetries'
  | 'abortSignal'
  | 'timeout'
  | 'headers'
  | 'providerOptions'
  | 'experimental_telemetry'
>

interface GenerateOptions extends CallSettings {
  model: ModelArg
  prompt?: string
  messages?: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>
  system?: string
  /**
   * The most tokens that the model may generate in one call. Without it, the default of the provider
   * counts, which can be far below what the model can do. Thinking counts too, so a low limit
   * can leave no room for the answer. The same as `maxOutputTokens`, which wins if both are there.
   */
  maxTokens?: number
}

interface GenerateObjectOptions<T> extends GenerateOptions {
  schema: T
  /** Has no effect: the provider chooses how it makes an object */
  mode?: 'auto' | 'json' | 'tool'
}

interface GenerateTextOptions
  extends GenerateOptions,
    Pick<SdkOptions, 'stopWhen' | 'onStepFinish'> {
  /** A name that providers refuse, such as `email.send`, gets another one for the model only */
  tools?: Record<string, unknown>
  toolChoice?: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string }
  /**
   * The most calls of the model, for `tools` whose results go back to the model. Without this and
   * `stopWhen` there is one call: tools run, but the model does not see their results. With more
   * than one call, `usage` of the result is that of the last call, and `totalUsage` that of all.
   */
  maxSteps?: number
}

/** The options under the names that the AI SDK reads */
function toSdkOptions<T extends { maxTokens?: number; maxSteps?: number } & CallSettings>({
  maxTokens,
  maxSteps,
  ...options
}: T) {
  const { stopWhen } = options as Pick<GenerateTextOptions, 'stopWhen'>
  const limit = options.maxOutputTokens ?? maxTokens
  return {
    ...options,
    ...(limit !== undefined && { maxOutputTokens: limit }),
    ...(maxSteps !== undefined &&
      stopWhen === undefined && {
        stopWhen: ({ steps }: { steps: unknown[] }) => !(steps.length < maxSteps),
      }),
  }
}

/** The limit that the caller gave, for an error */
const limitOf = ({ maxOutputTokens, maxTokens }: GenerateOptions) => maxOutputTokens ?? maxTokens

/** Throws if the text is no answer, but leaves one that was cut off */
function assertNotBlocked(end: End, text: string): void {
  const error = cutOffReason(end) ? undefined : blockedErrorOf(end, text)
  if (error) throw error
}

function warnIfCutOff(result: End, options: GenerateOptions): void {
  const reason = cutOffReason(result)
  if (reason) console.warn(cutOffMessage(limitOf(options), reason))
}

/**
 * Also what a stream looks like when its connection closed too early, if the package of its provider says
 * in any case that the answer is done. requireFinish() finds that out for those that we know.
 */
function warnIfNoReason({ finishReason, rawFinishReason }: End): void {
  if (finishReason !== 'other' || rawFinishReason !== undefined) return
  console.warn('We do not know why the answer ended, so it may not be complete.')
}

/**
 * Resolve model string to LanguageModel instance
 * Uses ai-providers for model routing with Cloudflare AI Gateway support. Inside `withBudget()`, the
 * model records in that budget, so resolve it once for each call.
 */
async function resolveModel(modelArg: ModelArg): Promise<LanguageModel> {
  // Already a LanguageModel instance
  if (typeof modelArg !== 'string') {
    return countRequests(modelArg)
  }

  // Use ai-providers for model resolution
  const { model } = await import('ai-providers')
  return countRequests(await model(modelArg), modelArg)
}

/**
 * Convert schema to Zod if needed
 */
function resolveSchema(schemaArg: SchemaArg): ZodTypeAny {
  if (isZodSchema(schemaArg)) {
    return schemaArg
  }
  return convertSchema(schemaArg as SimpleSchema)
}

/**
 * Generate a typed object from a prompt using AI
 *
 * Automatically resolves model aliases and routes to the best provider.
 * Supports both Zod schemas and simplified schema syntax.
 *
 * Throws an `OutputLimitError` if the model reached its limit of output tokens, and a `BlockedAnswerError`
 * if a filter or a guardrail blocked the answer or the model refused. An error about an answer,
 * which is paid for, has the `usage` of all steps, and the `providerMetadata` of the last step only.
 *
 * @example
 * ```ts
 * import { generateObject } from 'ai-functions'
 *
 * // Simplified schema syntax
 * const { object } = await generateObject({
 *   model: 'sonnet',
 *   schema: {
 *     recipe: {
 *       name: 'What is the recipe name?',
 *       type: 'food | drink | dessert',
 *       ingredients: ['List all ingredients'],
 *       steps: ['List all cooking steps'],
 *     },
 *   },
 *   prompt: 'Generate a lasagna recipe.',
 * })
 *
 * // Zod schema also works
 * import { z } from 'zod'
 * const { object } = await generateObject({
 *   model: 'sonnet',
 *   schema: z.object({
 *     name: z.string(),
 *     ingredients: z.array(z.string()),
 *   }),
 *   prompt: 'Generate a lasagna recipe.',
 * })
 * ```
 */
export async function generateObject<const T>(options: GenerateObjectOptions<T>): Promise<{
  /** With the types of the schema, also of `(number)`, `(boolean)` and `'low | high'` in a text */
  object: ValueOfSchema<T>
  usage?: unknown
  warnings?: unknown[] | undefined
  /** With the amount that OpenRouter charged, for `reportedCost()` */
  providerMetadata?: unknown
}> {
  checkPrompts(options)
  const model = await resolveModel(options.model)
  const schema = resolveSchema(options.schema as SchemaArg)
  const { schema: _schema, mode: _mode, ...rest } = toSdkOptions(options)
  let end: (End & { providerMetadata?: unknown }) | undefined
  // Using unknown cast for SDK compatibility - the AI SDK has complex type unions
  const sdkOptions = {
    ...rest,
    model,
    output: Output.object({ schema }),
  } as unknown as SdkOptions
  try {
    const result = await sdkGenerateText({
      ...sdkOptions,
      // An error of the SDK has neither the usage of all steps nor the raw reason, which alone tells of
      // a full context window. This comes before the error.
      onFinish: (event) => {
        end = event
        return sdkOptions.onFinish?.(event)
      },
    })
    completeText(result, limitOf(options))
    const { usage, warnings, providerMetadata } = result
    return { object: result.output as ValueOfSchema<T>, usage, warnings, providerMetadata }
  } catch (error) {
    const thrown = limitErrorOf(error, end, limitOf(options))
    if (end && thrown instanceof Error && Object.isExtensible(thrown)) {
      const { totalUsage, usage, providerMetadata } = end
      Object.assign(thrown, { usage: totalUsage ?? usage, providerMetadata })
    }
    throw thrown
  }
}

/**
 * Generate text from a prompt using AI
 *
 * Automatically resolves model aliases and routes to the best provider.
 *
 * If the model reached its limit of output tokens, `finishReason` is `'length'`, the text is cut
 * off, and a warning goes to the console. If a filter or a guardrail blocked the answer, or the model
 * refused, it throws a `BlockedAnswerError`, which has the `text` that there is.
 *
 * @example
 * ```ts
 * import { generateText } from 'ai-functions'
 *
 * const { text } = await generateText({
 *   model: 'opus',  // → anthropic/claude-opus-4.5
 *   prompt: 'Write a haiku about programming.',
 * })
 *
 * // With tools: at most 5 calls of the model. For another condition, use `stopWhen`.
 * const { text, steps } = await generateText({
 *   model: 'gpt-4o',  // → openai/gpt-4o
 *   prompt: 'What is the weather in San Francisco?',
 *   tools: { ... },
 *   maxSteps: 5,
 * })
 * ```
 */
export async function generateText(
  options: GenerateTextOptions
): Promise<Awaited<ReturnType<typeof sdkGenerateText>>> {
  checkPrompts(options)
  const resolved = await resolveModel(options.model)
  const model = options.tools ? withToolNames(resolved) : resolved
  const result = await sdkGenerateText({
    ...toSdkOptions(options),
    model,
  } as Parameters<typeof sdkGenerateText>[0]).catch((error) => {
    throw requestErrorOf(error)
  })
  assertNotBlocked(result, result.text)
  warnIfCutOff(result, options)
  return result
}

/**
 * Stream a typed object from a prompt using AI
 *
 * The stream ends with an `OutputLimitError` if the model reached its limit of output tokens, and
 * with a `BrokenStreamError` if it broke off, or a `BlockedAnswerError` if the answer was blocked or
 * refused. All have the text until then. A stream that you abort
 * ends without an error.
 *
 * @example
 * ```ts
 * import { streamObject } from 'ai-functions'
 *
 * const { partialObjectStream } = streamObject({
 *   model: 'sonnet',
 *   schema: { story: 'Write a creative story' },
 *   prompt: 'Write a short story.',
 * })
 *
 * for await (const partial of partialObjectStream) {
 *   console.log(partial.story)
 * }
 * ```
 */
export async function streamObject<const T>(
  options: GenerateObjectOptions<T>
): Promise<{ partialObjectStream: AsyncIterable<ValueOfSchema<T>> }> {
  checkPrompts(options)
  const last: { sent?: SentEnd } = {}
  const model = requireFinish(await resolveModel(options.model), last)
  const schema = resolveSchema(options.schema as SchemaArg)
  const { schema: _schema, mode: _mode, ...rest } = toSdkOptions(options)
  // Using unknown cast for SDK compatibility - the AI SDK has complex type unions
  const sdkOptions = {
    ...rest,
    model,
    output: Output.object({ schema }),
  } as unknown as SdkStreamOptions
  let text = ''
  let failure: { cause: unknown } | undefined
  const result = sdkStreamText({
    ...sdkOptions,
    onChunk: (event) => {
      if (event.chunk.type === 'text-delta') text += event.chunk.text
      return sdkOptions.onChunk?.(event)
    },
    onError: (event) => {
      failure ??= { cause: event.error }
      return sdkOptions.onError?.(event)
    },
    onAbort: (event) => {
      // If the caller did not abort it, a time limit did
      failure ??= { cause: new Error('The time limit was reached') }
      return sdkOptions.onAbort?.(event)
    },
    onFinish: (event) => {
      warnIfNoReason(event)
      return sdkOptions.onFinish?.(event)
    },
  })
  async function* partialObjectStream(): AsyncGenerator<ValueOfSchema<T>> {
    try {
      yield* result.partialOutputStream as AsyncIterable<ValueOfSchema<T>>
      if (failure) throw failure.cause
    } catch (error) {
      if (!options.abortSignal?.aborted) throw new BrokenStreamError(error, text)
      // As the AI SDK does: only what is not the abort itself is an error
      if (!failure) throw error
    }
    completeText({ text, ...(await streamEnd(result)), ...last }, limitOf(options))
  }
  return { partialObjectStream: partialObjectStream() }
}

/**
 * Stream text from a prompt using AI
 *
 * If the model reached its limit of output tokens, `finishReason` is `'length'` and a warning goes
 * to the console. If the stream broke off, `textStream` ends with a `BrokenStreamError`, which has
 * the text until then. If a filter or a guardrail blocked the answer, or the model refused, `textStream`
 * ends with a `BlockedAnswerError` after the text that there is, and `text` rejects with it. A stream that
 * you abort ends without an error.
 *
 * The body of `toTextStreamResponse()` fails in the same way, so an HTTP client sees that the text is not
 * the answer. `fullStream` and the other methods, such as `toUIMessageStreamResponse()`, are those of the AI
 * SDK and end normally: look at `finishReason`. For a blocked answer, `text` rejects.
 *
 * @example
 * ```ts
 * import { streamText } from 'ai-functions'
 *
 * const { textStream } = streamText({
 *   model: 'gemini',  // → google/gemini-2.5-flash
 *   prompt: 'Explain quantum computing.',
 * })
 *
 * for await (const chunk of textStream) {
 *   process.stdout.write(chunk)
 * }
 * ```
 */
export async function streamText(
  options: GenerateTextOptions
): Promise<ReturnType<typeof sdkStreamText>> {
  checkPrompts(options)
  const last: { sent?: SentEnd } = {}
  const resolved = requireFinish(await resolveModel(options.model), last)
  const model = options.tools ? withToolNames(resolved) : resolved
  const sdkOptions = { ...toSdkOptions(options), model } as SdkStreamOptions
  const result = sdkStreamText({
    ...sdkOptions,
    onFinish: (event) => {
      warnIfCutOff(event, options)
      warnIfNoReason(event)
      return sdkOptions.onFinish?.(event)
    },
  })
  const check = async (text: string): Promise<string> => {
    if (!options.abortSignal?.aborted) {
      assertNotBlocked({ ...(await streamEnd(result)), ...last }, text)
    }
    return text
  }
  const textStream = () => textOrError(result.fullStream, options.abortSignal, check)
  // The other methods of the SDK keep its own `textStream`: they start work that nobody can catch
  return new Proxy(result, {
    get(target, key) {
      if (key === 'textStream') return textStream()
      if (key === 'toTextStreamResponse') {
        return (init?: ResponseInit) =>
          createTextStreamResponse({ textStream: textStream(), ...init })
      }
      if (key === 'text') {
        const text = Promise.resolve(target.text).then(check)
        // Who reads the stream gets the error there, and may never look at this
        text.catch(() => {})
        return text
      }
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
