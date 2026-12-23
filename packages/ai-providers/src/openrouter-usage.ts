/**
 * Keeps the amount that OpenRouter charged. OpenRouter has it in `usage` of every answer, but `@ai-sdk/openai`
 * reads only the tokens there. It goes to `providerMetadata.openrouter.usage`, in the form of OpenRouter's own
 * provider package.
 *
 * @see https://openrouter.ai/docs/cookbook/administration/usage-accounting
 * @packageDocumentation
 */

import type { LanguageModelMiddleware } from 'ai'

type Metadata = { openrouter: { usage: Record<string, number | boolean | Record<string, number>> } }

const isNumber = (value: unknown): value is number => typeof value === 'number'

/** The metadata for the body of an answer of the Responses API, or nothing if it has no amount */
function usageMetadata(body: unknown): Metadata | undefined {
  const { usage } = (body ?? {}) as {
    usage?: {
      input_tokens?: unknown
      output_tokens?: unknown
      cost?: unknown
      is_byok?: unknown
      cost_details?: Record<string, unknown> | null
    } | null
  }
  if (!isNumber(usage?.cost)) return undefined

  const { input_tokens: input, output_tokens: output, is_byok: isByok } = usage
  const {
    upstream_inference_cost: total,
    upstream_inference_input_cost: inputCost,
    upstream_inference_output_cost: outputCost,
    upstream_inference_request_cost: requestCost,
  } = usage.cost_details ?? {}
  // The total can be missing while its parts are there. Only some hosts have a fee per request.
  const parts =
    isNumber(inputCost) && isNumber(outputCost)
      ? inputCost + outputCost + (isNumber(requestCost) ? requestCost : 0)
      : undefined
  const upstream = total ?? parts
  return {
    openrouter: {
      usage: {
        ...(isNumber(input) && { promptTokens: input }),
        ...(isNumber(output) && { completionTokens: output }),
        ...(isNumber(input) && isNumber(output) && { totalTokens: input + output }),
        cost: usage.cost,
        ...(typeof isByok === 'boolean' && { isByok }),
        ...(isNumber(upstream) && { costDetails: { upstreamInferenceCost: upstream } }),
      },
    },
  }
}

export const openRouterUsage: LanguageModelMiddleware = {
  async wrapGenerate({ doGenerate }) {
    const result = await doGenerate()
    const metadata = usageMetadata(result.response?.body)
    return metadata
      ? { ...result, providerMetadata: { ...result.providerMetadata, ...metadata } }
      : result
  },

  async wrapStream({ params, model }) {
    // Only the raw events of a stream have the amount
    const { stream, ...rest } = await model.doStream({ ...params, includeRawChunks: true })
    let metadata: Metadata | undefined
    type Part = typeof stream extends ReadableStream<infer P> ? P : never
    return {
      ...rest,
      stream: stream.pipeThrough(
        new TransformStream<Part, Part>({
          transform(part, controller) {
            if (part.type === 'raw') {
              const event = part.rawValue as { response?: unknown } | null | undefined
              metadata = usageMetadata(event?.response) ?? metadata
              if (!params.includeRawChunks) return
            }
            controller.enqueue(
              part.type === 'finish' && metadata
                ? { ...part, providerMetadata: { ...part.providerMetadata, ...metadata } }
                : part
            )
          },
        })
      ),
    }
  },
}
