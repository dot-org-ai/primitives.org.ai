/**
 * Gives every provider the same count of input tokens: the whole prompt. Anthropic and Bedrock leave out the
 * tokens that they read from their cache or write to it, and their packages for AI SDK 5 pass that on, so a
 * budget counted a small part of a cached prompt.
 *
 * The usage of AI SDK 5 has no field for the other tokens, and AI SDK 6 drops what it does not know there. So
 * they are in `providerMetadata['ai-providers']`, where `cacheTokens()` of ai-functions reads them.
 *
 * @see https://platform.claude.com/docs/en/build-with-claude/prompt-caching#tracking-cache-performance
 * @see https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html#prompt-caching-converse
 * @packageDocumentation
 */

import type { LanguageModelMiddleware } from 'ai'

type Result = Awaited<
  ReturnType<Parameters<NonNullable<LanguageModelMiddleware['wrapGenerate']>>[0]['doGenerate']>
>
type Counted = Pick<Result, 'usage' | 'providerMetadata'>

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

/** The tokens written to a cache. Only these two packages say how many. */
function written(metadata: Counted['providerMetadata']): number {
  const bedrock = metadata?.['bedrock']?.['usage'] as
    | { cacheWriteInputTokens?: unknown }
    | undefined
  return count(
    metadata?.['anthropic']?.['cacheCreationInputTokens'] ?? bedrock?.cacheWriteInputTokens
  )
}

function wholeCount(answer: Counted, isCachePart: boolean): Partial<Counted> {
  const { usage, providerMetadata } = answer
  // A wrapper inside this one has added them already
  if (providerMetadata?.['ai-providers']) return {}
  const cacheReadTokens = count(usage?.cachedInputTokens)
  const cacheWriteTokens = written(providerMetadata)
  const { inputTokens } = usage ?? {}
  if (cacheReadTokens + cacheWriteTokens === 0 || typeof inputTokens !== 'number') return {}

  const cached = cacheReadTokens + cacheWriteTokens
  const noCacheTokens = isCachePart ? Math.max(0, inputTokens - cached) : inputTokens
  const added = isCachePart ? 0 : cached
  return {
    usage: {
      ...usage,
      inputTokens: inputTokens + added,
      totalTokens: usage.totalTokens === undefined ? undefined : usage.totalTokens + added,
    },
    providerMetadata: {
      ...providerMetadata,
      'ai-providers': { inputTokenDetails: { noCacheTokens, cacheReadTokens, cacheWriteTokens } },
    },
  }
}

/** Whether a model of OpenAI has the address of a region, where OpenAI charges more for some models */
function isRegional(model: unknown): boolean {
  const { config } = (model ?? {}) as {
    config?: { url?: (options: { path: string; modelId: string }) => string }
  }
  try {
    const { host } = new URL(config!.url!({ path: '', modelId: '' }))
    return /^[a-z]+\.api\.openai\.com$/.test(host)
  } catch {
    return false
  }
}

function withRegion(answer: Counted, counted: Partial<Counted>, model: unknown): Partial<Counted> {
  if (!isRegional(model)) return counted
  const { providerMetadata = answer.providerMetadata } = counted
  const own = { ...providerMetadata?.['ai-providers'], isRegional: true }
  return { ...counted, providerMetadata: { ...providerMetadata, 'ai-providers': own } }
}

/** @param isCachePart - Whether the provider counts the tokens of its cache in `inputTokens` */
export const wholeUsage = (isCachePart: boolean): LanguageModelMiddleware => ({
  async wrapGenerate({ doGenerate, model }) {
    const result = await doGenerate()
    return { ...result, ...withRegion(result, wholeCount(result, isCachePart), model) }
  },

  async wrapStream({ doStream, model }) {
    const { stream, ...rest } = await doStream()
    type Part = typeof stream extends ReadableStream<infer P> ? P : never
    return {
      ...rest,
      stream: stream.pipeThrough(
        new TransformStream<Part, Part>({
          transform(part, controller) {
            controller.enqueue(
              part.type === 'finish'
                ? { ...part, ...withRegion(part, wholeCount(part, isCachePart), model) }
                : part
            )
          },
        })
      ),
    }
  },
})
