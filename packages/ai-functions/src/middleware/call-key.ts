/** The key of a call for the caches of this folder */
import { hashKey } from '../cache.js'

/**
 * Of the headers, only those that turn on a feature change the answer, such as `anthropic-beta`. Others have
 * a token or a version that differs from call to call.
 */
export function callKey(
  answer: object,
  headers: Record<string, string | undefined> | undefined,
  modelId: string,
  provider: string | undefined
): string {
  const features = Object.entries(headers ?? {})
    .map(([name, value]) => [name.toLowerCase(), value] as const)
    .filter(([name, value]) => name.endsWith('-beta') && value !== undefined)
  const given = Object.entries(answer).filter(([, value]) => value !== undefined)
  return hashKey({
    modelId,
    provider,
    call: Object.fromEntries(given),
    features: Object.fromEntries(features),
  })
}
