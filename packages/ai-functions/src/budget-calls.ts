/**
 * Records the calls of this package in the budget of `withBudget()`, and stops them at its limit.
 *
 * The limit is checked before each request to a model, so also between the steps of a call with tools. The
 * request that reaches it still gives its answer, which is paid for.
 *
 * @packageDocumentation
 */

import type { LanguageModel } from 'ai'
import { TokenCounter, type BudgetTracker, type ModelPricing, type TokenUsage } from './budget.js'
import {
  currentBudget,
  cover,
  groupsOf,
  openGroup,
  openRequest,
  runInCall,
  type CallGroup,
  type ModelRequest,
} from './budget-context.js'
import { cacheTokens, type CacheTokens } from './cache-tokens.js'
import { surchargedRequest, type AskedRequest } from './surcharge.js'
import { reportedCost } from './reported-cost.js'
import { unreadUsage } from './unread-answer.js'

const counter = new TokenCounter()

/** Keeps the usage of an answer, for the warning when `recordUsage()` gets it again */
function addStep(group: CallGroup, usage: TokenUsage): void {
  for (const { steps } of groupsOf(group)) steps.push(usage)
}

/** Errors with a paid answer, which can pass through more than one model */
const counted = new WeakSet<object>()

/** Counts the answer of a request in each budget that does not have it from `budgetMiddleware()` */
function endRequest(
  tracker: BudgetTracker,
  request: ModelRequest,
  usage: TokenUsage,
  alias?: string
): void {
  const { parent, recorded, answer, pending, isCached } = request
  for (const remove of pending.values()) remove()
  pending.clear()

  const trackers = tracker.withParents()
  for (const each of trackers) cover(parent, each, usage)
  if (isCached) return
  const missing = trackers.filter((each) => !recorded.get(answer)?.has(each))
  for (const each of missing) each.addCall(usage, alias)
  // After all have it, because `onAlert` can throw
  for (const each of missing) each.checkAlerts()
}

/**
 * Counts what code of others says that it used, without what calls inside it have counted already. The sum
 * of these usages must have those calls in it.
 */
function recordRest(
  tracker: BudgetTracker,
  group: CallGroup,
  usages: TokenUsage[],
  pricing?: ModelPricing
): void {
  const trackers = tracker.withParents()
  for (const each of trackers) {
    const rest = { inputTokens: 0, outputTokens: 0, ...group.covered.get(each) }
    for (const usage of usages) {
      const inputTokens = Math.max(0, usage.inputTokens - rest.inputTokens)
      const outputTokens = Math.max(0, usage.outputTokens - rest.outputTokens)
      rest.inputTokens -= usage.inputTokens - inputTokens
      rest.outputTokens -= usage.outputTokens - outputTokens
      if (inputTokens + outputTokens === 0) continue
      const missing = { ...usage, inputTokens, outputTokens }
      if (inputTokens < usage.inputTokens) {
        // Nobody knows which have counted, so the rest has the highest price that is possible: those
        // written to the cache cost the most, and those read from it the least
        delete missing.cachedInputTokens
        missing.cacheWriteInputTokens = Math.min(usage.cacheWriteInputTokens ?? 0, inputTokens)
        missing.cacheWrite1hInputTokens = Math.min(usage.cacheWrite1hInputTokens ?? 0, inputTokens)
      }
      cover(group, each, missing)
      each.addCall(missing, undefined, pricing)
      if (each === tracker) addStep(group, missing)
    }
  }
  for (const each of trackers) each.checkAlerts()
}

/** Usage as batches and `AgenticLoop` have it. A provider can leave out a number. */
interface PlainUsage extends Omit<CacheTokens, 'inputTokens'> {
  promptTokens?: number
  completionTokens?: number
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** Nothing if there is no number in it. If one is missing, it is 0. */
function toTokenUsage(usage: PlainUsage | undefined): TokenUsage | undefined {
  const { promptTokens: input, completionTokens: output } = usage ?? {}
  if (!isCount(input) && !isCount(output)) return undefined
  return {
    inputTokens: isCount(input) ? input : 0,
    cachedInputTokens: usage?.cachedInputTokens,
    cacheWriteInputTokens: usage?.cacheWriteInputTokens,
    cacheWrite1hInputTokens: usage?.cacheWrite1hInputTokens,
    serviceTier: usage?.serviceTier,
    isRegional: usage?.isRegional,
    outputTokens: isCount(output) ? output : 0,
  }
}

const estimateText = (value: unknown): number =>
  typeof value === 'string' ? counter.estimateTokens(value) : estimate(value)

/** What the estimate for a batch reads from its items and results */
interface BatchEntry {
  prompt: string
  options?: { system?: string }
}
interface BatchAnswer {
  id: string
  customId?: string
  status: string
  result?: unknown
  usage?: PlainUsage
}

/**
 * Several requests that code of others can make, such as those of a batch. Throws if the budget has
 * nothing left.
 *
 * @param provider - Who is asked for the model by this very name, so without its aliases
 * @param batchPrice - Gives the price of the model, if it is not the list price
 */
export function countGroup(
  model?: string,
  provider?: string,
  batchPrice?: () => ModelPricing | undefined
) {
  const tracker = currentBudget()
  tracker?.assertSomethingLeft()
  // Before anything is sent: an error of it afterwards would lose answers that are paid for
  const pricing = tracker && batchPrice?.()
  const group = openGroup()
  tracker?.remember(group)
  let isDone = false
  const named = (usage: TokenUsage): TokenUsage =>
    model === undefined ? usage : { ...usage, model, provider }
  return {
    /** Runs what sends the requests */
    run: <T>(fn: () => T): T => (tracker ? runInCall(group, fn) : fn()),
    /**
     * Runs one step and counts its usage, without what calls inside it have counted already. If nobody says
     * what it used, an estimate counts.
     */
    async step<R extends { usage?: PlainUsage; text?: string; toolCalls?: unknown[] }>(
      messages: unknown,
      send: () => Promise<R>
    ): Promise<R> {
      if (!tracker) return send()
      tracker.assertSomethingLeft()
      const step = openGroup(group)
      const response = await runInCall(step, send)
      const { text, toolCalls } = response
      const usage = toTokenUsage(response.usage) ?? {
        inputTokens: estimate(messages),
        outputTokens: estimateText(text ?? '') + (toolCalls?.length ? estimate(toolCalls) : 0),
      }
      recordRest(tracker, step, [named(usage)])
      return response
    },
    /**
     * Counts the results, once, without what calls inside `run()` have counted already. For an answer
     * without usage, an estimate counts.
     */
    record(results: BatchAnswer[], items: Map<string, BatchEntry>) {
      if (!tracker || isDone) return
      isDone = true
      const usages = results.flatMap(({ id, customId = '', status, result, usage: reported }) => {
        const usage = toTokenUsage(reported)
        if (usage) return [named(usage)]
        if (status !== 'completed' && result === undefined) return []
        const { prompt = '', options } = items.get(id) ?? items.get(customId) ?? {}
        const inputTokens = estimateText(prompt) + estimateText(options?.system ?? '')
        return [named({ inputTokens, outputTokens: estimateText(result ?? '') })]
      })
      recordRest(tracker, group, usages, pricing)
    },
  }
}

/** What this file reads from a request or an answer of the interfaces V2 and V3 of the AI SDK */
interface Answer {
  content?: unknown
  usage?: { inputTokens?: Count; outputTokens?: Count } | undefined
  providerMetadata?: unknown
}
type Count = number | { total?: number | undefined } | undefined
interface Part extends Answer {
  type: string
  delta?: unknown
}
interface Model {
  provider?: string
  modelId: string
  doGenerate(options: unknown): PromiseLike<Answer>
  doStream(options: unknown): PromiseLike<{ stream: ReadableStream<Part> }>
}

/** A model of AI SDK 5 has a number, and one of AI SDK 6 an object */
export function countOf(count: Count): number | undefined {
  const value = typeof count === 'object' ? count?.total : count
  return isCount(value) ? value : undefined
}

/** About how many tokens this has, without files */
const estimate = (value: unknown): number =>
  counter.estimateTokens(
    JSON.stringify(value, function (this: { type?: unknown }, key, each: unknown) {
      const isFile = key === 'data' && /file|image|media/.test(String(this.type))
      return isFile || each instanceof Uint8Array ? undefined : each
    }) ?? ''
  )

function estimatePrompt(options: unknown): number {
  const { prompt, tools } = options as { prompt?: unknown; tools?: unknown }
  return estimate(prompt) + (tools ? estimate(tools) : 0)
}

function estimateContent(content: unknown): number {
  const parts = Array.isArray(content) ? (content as Array<Record<string, unknown>>) : []
  return parts.reduce((sum, part) => {
    const text = part['text'] ?? part['input']
    return sum + (typeof text === 'string' ? counter.estimateTokens(text) : 0)
  }, 0)
}

/** The model for one call of this package, which records each of its requests in the budget around it */
export function countRequests(model: LanguageModel, name?: string): LanguageModel {
  const tracker = currentBudget()
  if (!tracker || typeof model === 'string') return model
  // Here too, because the AI SDK does not throw an error that a stream has
  tracker.assertSomethingLeft()
  const group = openGroup()
  tracker.remember(group)
  const target = model as unknown as Model

  async function send<T>(call: ModelRequest, request: () => PromiseLike<T>): Promise<T> {
    tracker!.assertSomethingLeft()
    try {
      return await runInCall(call, request)
    } catch (error) {
      // budgetMiddleware() threw for its own budget after it recorded the answer
      if (call.last) {
        call.answer = call.last.answer
        endRequest(tracker!, call, call.last.usage, name)
      } else if (!counted.has(error as object)) {
        const usage = unreadUsage(error)
        if (usage) {
          counted.add(error as object)
          call.answer = error
          const named = { ...usage, model: target.modelId, provider: target.provider }
          addStep(group, named)
          endRequest(tracker!, call, named, name)
        }
      }
      throw error
    }
  }

  const asked = (options: unknown): AskedRequest => ({
    provider: target.provider,
    providerOptions: (options as { providerOptions?: unknown } | undefined)?.providerOptions,
  })

  const usageOf = (
    answer: Answer,
    options: unknown,
    estimated: () => [number, number]
  ): TokenUsage => {
    const input = countOf(answer.usage?.inputTokens)
    const output = countOf(answer.usage?.outputTokens)
    const [estimatedInput, estimatedOutput] =
      input === undefined || output === undefined ? estimated() : [0, 0]
    return {
      model: target.modelId,
      provider: target.provider,
      inputTokens: input ?? estimatedInput,
      ...cacheTokens(answer, asked(options)),
      outputTokens: output ?? estimatedOutput,
      reportedCost: reportedCost(answer.providerMetadata),
    }
  }

  async function doGenerate(options: unknown): Promise<Answer> {
    const call = openRequest(group)
    const answer = await send(call, () => target.doGenerate(options))
    const usage = usageOf(answer, options, () => [
      estimatePrompt(options),
      estimateContent(answer.content),
    ])
    call.answer = answer.usage
    if (!call.isCached) addStep(group, usage)
    endRequest(tracker!, call, usage, name)
    return answer
  }

  async function doStream(options: unknown): Promise<{ stream: ReadableStream<Part> }> {
    const call = openRequest(group)
    const result = await send(call, () => target.doStream(options))

    // A stream that nobody reads to the end is paid for too, but only its last part has the usage
    const input = estimatePrompt(options)
    let output = 0
    let final: TokenUsage | undefined
    const tier = surchargedRequest(asked(options))
    const current = (): TokenUsage =>
      final ?? {
        model: target.modelId,
        provider: target.provider,
        inputTokens: input,
        outputTokens: Math.ceil(output),
        ...tier,
      }
    if (!call.isCached) {
      for (const each of tracker!.withParents()) {
        call.pending.set(each, each.addPending(current, name))
      }
    }
    let isRecorded = false
    const end = () => {
      if (isRecorded) return
      isRecorded = true
      endRequest(tracker!, call, current(), name)
    }

    const reader = result.stream.getReader()
    const stream = new ReadableStream<Part>(
      {
        async pull(controller) {
          try {
            const { done, value } = await reader.read()
            if (done) {
              end()
              controller.close()
              return
            }
            if (typeof value.delta === 'string') {
              // Not estimateTokens(), which rounds up for each part
              for (const char of value.delta) output += char.charCodeAt(0) > 127 ? 0.5 : 0.25
            }
            if (value.type === 'finish') {
              final = usageOf(value, options, () => [input, Math.ceil(output)])
              // Before the caller gets it in `onFinish`. It is recorded at the end of the stream, because
              // budgetMiddleware() can still do it.
              call.answer = value.usage
              if (!call.isCached) addStep(group, final)
            }
            controller.enqueue(value)
          } catch (error) {
            end()
            controller.error(error)
          }
        },
        cancel(reason) {
          end()
          return reader.cancel(reason)
        },
      },
      { highWaterMark: 0 }
    )
    return { ...result, stream }
  }

  return new Proxy(model, {
    get(object, key) {
      if (key === 'doGenerate') return doGenerate
      if (key === 'doStream') return doStream
      return Reflect.get(object, key, object)
    },
  })
}
