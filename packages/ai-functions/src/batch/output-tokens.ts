/**
 * The limit of output tokens for a batch without `maxTokens`.
 *
 * @packageDocumentation
 */

import { list } from 'language-models'

/** For a model whose limit is unknown. Claude needs a limit in each request. */
export const DEFAULT_OUTPUT_TOKENS = 4096

/** `claude-opus-4-5` for each way to write it, such as `us.anthropic.claude-opus-4-5-20251101-v1:0` */
const claudeOf = (model: string): string | undefined =>
  /claude-[a-z0-9.-]+/
    .exec(model.toLowerCase())?.[0]
    .replaceAll('.', '-')
    .replace(/-v\d+$/, '')
    .replace(/-(\d{8}|latest)$/, '')
    .replace(/^(claude-[a-z]+-\d+)-0$/, '$1') // claude-opus-4-0 is claude-opus-4

let limits: Map<string, number> | undefined

/** The most tokens that a Claude model can give, or 4096 for one that `language-models` does not know */
export function claudeOutputTokens(model: string): number {
  limits ??= new Map(
    list().flatMap(({ id, top_provider }) => {
      const name = id.startsWith('anthropic/') && !id.includes(':') && claudeOf(id)
      const limit = top_provider?.max_completion_tokens
      return name && limit ? [[name, limit] as const] : []
    })
  )
  return limits.get(claudeOf(model) ?? '') ?? DEFAULT_OUTPUT_TOKENS
}
