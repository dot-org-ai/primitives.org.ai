/**
 * The names of the models on Cloudflare Workers AI. This file has no list of models, so a Worker can
 * import it for its size.
 *
 * @packageDocumentation
 */

import { checkModelName } from './addresses.js'

/**
 * The name by which Workers AI knows a model: `workers-ai/@cf/meta/x` of the AI Gateway is
 * `@cf/meta/x`. Undefined for a model of any other provider.
 *
 * Throws for a name such as `workers-ai/meta/x`. It could mean `@cf/meta/x` or `@hf/meta/x`, and
 * Workers AI has neither under the short name. It also throws for a name that could change the
 * address of a request.
 *
 * @example
 * workersAIName('@hf/nousresearch/x')        // '@hf/nousresearch/x'
 * workersAIName('workers-ai/@cf/meta/x')     // '@cf/meta/x'
 * workersAIName('cloudflare:@cf/meta/x')     // '@cf/meta/x'
 * workersAIName('meta-llama/x')              // undefined
 */
export function workersAIName(model: string): string | undefined {
  const [, prefix, name] = /^(?:(workers-ai|cloudflare)[/:])?(.*)$/s.exec(model.trim())!
  if (/^@(cf|hf)\/./.test(name!)) return checkModelName(name!)
  if (prefix !== 'workers-ai') return undefined
  throw new Error(
    `'${model}' is not the name of a model on Workers AI. It must have @cf/ or @hf/, such as workers-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast.`
  )
}
