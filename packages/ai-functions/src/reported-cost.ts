/**
 * The amount that a provider says it charged, for everything here that counts costs.
 *
 * @packageDocumentation
 */

const amount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

/**
 * The dollars that one model call cost, as OpenRouter reported them in the `providerMetadata` of the result or
 * of the step. `undefined` if there is no usable amount, and also for 0, so that the list price decides whether
 * the model is free.
 *
 * With your own key at the provider (BYOK), it is the fee of OpenRouter plus what the provider charges you.
 *
 * @example
 * ```ts
 * for (const step of steps) {
 *   tracker.recordUsage({
 *     inputTokens: step.usage.inputTokens ?? 0,
 *     outputTokens: step.usage.outputTokens ?? 0,
 *     ...cacheTokens(step),
 *     model,
 *     reportedCost: reportedCost(step.providerMetadata),
 *   })
 * }
 * ```
 */
export function reportedCost(providerMetadata: unknown): number | undefined {
  const { openrouter } = (providerMetadata ?? {}) as {
    openrouter?: {
      usage?: {
        cost?: unknown
        isByok?: unknown
        costDetails?: { upstreamInferenceCost?: unknown } | null
      } | null
    } | null
  }
  const charged = amount(openrouter?.usage?.cost)
  if (charged === undefined) return undefined

  const upstream = amount(openrouter?.usage?.costDetails?.upstreamInferenceCost) ?? 0
  // OpenRouter takes at most 5% with your own key, so a higher price of the provider shows one too
  const isByok = openrouter?.usage?.isByok ?? upstream > charged
  if (isByok) return upstream > 0 ? charged + upstream : undefined
  return charged > 0 ? charged : undefined
}
