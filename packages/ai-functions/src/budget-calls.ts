/**
 * Records the calls of this package in the budget of `withBudget()`, and stops them at its limit.
 *
 * The limit is checked before each request to a model, so also between the steps of a call with tools. The
 * request that reaches it still gives its answer, which is paid for.
 *
 * @packageDocumentation
 */

import type { LanguageModel } from 'ai'
import { TokenCounter, type BudgetTracker, type TokenUsage } from './budget.js'
import {
  currentBudget,
  markCounted,
  openCall,
  runInCall,
  type BudgetCall,
} from './budget-context.js'
import { reportedCost } from './reported-cost.js'

const counter = new TokenCounter()

/** Keeps the usage of an answer, to know it again in `recordUsage()` */
function addStep(call: BudgetCall, usage: TokenUsage): void {
  const step = { ...usage }
  for (let each: BudgetCall | undefined = call; each; each = each.parent) each.steps.push(step)
}

/** Counts an answer in each budget that does not have it yet */
function record(tracker: BudgetTracker, call: BudgetCall, usage: TokenUsage, alias?: string): void {
  if (call.steps.length === 0) addStep(call, usage)
  const missing = tracker.withParents().filter((each) => !call.counted.has(each))
  for (const each of missing) {
    markCounted(call, each)
    each.addCall(usage, alias)
  }
  // After all have it, because `onAlert` can throw
  for (const each of missing) each.checkAlerts()
}

/** Usage as batches and `AgenticLoop` have it */
interface PlainUsage {
  promptTokens: number
  completionTokens: number
}

const toTokenUsage = (usage: PlainUsage, model: string | undefined): TokenUsage => ({
  inputTokens: usage.promptTokens,
  outputTokens: usage.completionTokens,
  ...(model !== undefined && { model }),
})

/**
 * Several requests that code of others can make, such as those of a batch. Throws if the budget has
 * nothing left.
 */
export function countGroup(model?: string) {
  const tracker = currentBudget()
  tracker?.assertSomethingLeft()
  const group = openCall(false)
  tracker?.remember(group)
  let isDone = false
  return {
    /** Runs what sends the requests. If it uses calls that record by themselves, `record()` does nothing. */
    run: <T>(fn: () => T): T => (tracker ? runInCall(group, fn) : fn()),
    /** One more request, as a part of this group, that is recorded if it did not record by itself */
    async request<R extends { usage?: PlainUsage }>(send: () => Promise<R>): Promise<R> {
      if (!tracker) return send()
      tracker.assertSomethingLeft()
      const call = openCall(false, group)
      const response = await runInCall(call, send)
      if (response.usage) record(tracker, call, toTokenUsage(response.usage, model))
      return response
    },
    /** Counts the results, once */
    record(results: Array<{ usage?: PlainUsage }>, nameOf: (index: number) => string | undefined) {
      if (!tracker || isDone) return
      isDone = true
      if (group.counted.size > 0) return
      for (const [i, { usage }] of results.entries()) {
        if (usage) record(tracker, openCall(false, group), toTokenUsage(usage, nameOf(i)))
      }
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
  modelId: string
  doGenerate(options: unknown): PromiseLike<Answer>
  doStream(options: unknown): PromiseLike<{ stream: ReadableStream<Part> }>
}

const countOf = (count: Count): number | undefined =>
  typeof count === 'object' ? count.total : count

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
  const group = openCall(false)
  tracker.remember(group)
  const target = model as unknown as Model

  async function send<T>(call: BudgetCall, request: () => PromiseLike<T>): Promise<T> {
    tracker!.assertSomethingLeft()
    try {
      return await runInCall(call, request)
    } catch (error) {
      // budgetMiddleware() threw for its own budget after it recorded the answer
      if (call.usage) record(tracker!, call, call.usage, name)
      throw error
    }
  }

  const usageOf = (answer: Answer, estimated: () => [number, number]): TokenUsage => {
    const input = countOf(answer.usage?.inputTokens)
    const output = countOf(answer.usage?.outputTokens)
    const [estimatedInput, estimatedOutput] =
      input === undefined || output === undefined ? estimated() : [0, 0]
    return {
      model: target.modelId,
      inputTokens: input ?? estimatedInput,
      outputTokens: output ?? estimatedOutput,
      reportedCost: reportedCost(answer.providerMetadata),
    }
  }

  async function doGenerate(options: unknown): Promise<Answer> {
    const call = openCall(true, group)
    const answer = await send(call, () => target.doGenerate(options))
    if (!call.isCached) {
      const estimated = (): [number, number] => [
        estimatePrompt(options),
        estimateContent(answer.content),
      ]
      record(tracker!, call, usageOf(answer, estimated), name)
    }
    return answer
  }

  async function doStream(options: unknown): Promise<{ stream: ReadableStream<Part> }> {
    const call = openCall(true, group)
    const result = await send(call, () => target.doStream(options))
    if (call.isCached) return result

    // A stream that nobody reads to the end is paid for too, but only its last part has the usage
    const input = estimatePrompt(options)
    let output = 0
    let final: TokenUsage | undefined
    const current = (): TokenUsage =>
      final ?? { model: target.modelId, inputTokens: input, outputTokens: Math.ceil(output) }
    for (const each of tracker!.withParents()) {
      if (!call.counted.has(each)) call.pending.set(each, each.addPending(current, name))
    }
    let isRecorded = false
    const end = () => {
      if (isRecorded) return
      isRecorded = true
      record(tracker!, call, current(), name)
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
              final = usageOf(value, () => [input, Math.ceil(output)])
              // Before the caller gets it in `onFinish`. It is recorded at the end of the stream, because
              // budgetMiddleware() can still do it.
              addStep(call, final)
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
