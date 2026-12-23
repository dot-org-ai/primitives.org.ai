/**
 * The prices of Cloudflare for the text models that Workers AI runs. The catalog lacks most of them, and for
 * some it has the lower price of another host.
 *
 * Its price page also has models that it no longer runs. They are not here, and
 * `packages/config/test/workers-ai-law.test.mjs` has their names.
 *
 * @see https://developers.cloudflare.com/workers-ai/platform/pricing/ (2026-12-23)
 * @packageDocumentation
 */

/** Dollars per million tokens: input, output, and input from the cache if it has a price */
export const WORKERS_AI_PRICES: Array<
  [model: string, input: number, output: number, cached?: number]
> = [
  ['@cf/meta/llama-3.1-8b-instruct-fp8-fast', 0.045, 0.384],
  ['@cf/meta/llama-3.2-11b-vision-instruct', 0.049, 0.676],
  ['@cf/meta/llama-3.1-70b-instruct-fp8-fast', 0.293, 2.253],
  ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', 0.293, 2.253],
  ['@cf/deepseek-ai/deepseek-v4.1-flash-1017', 0.3, 1.2, 0.006],
  ['@cf/deepseek-ai/deepseek-v4.1-flash-1214', 0.3, 1.2, 0.006],
  ['@cf/mistralai/mistral-small-3.1-24b-instruct', 0.351, 0.555],
  ['@cf/meta/llama-guard-3-8b', 0.484, 0.03],
  ['@cf/meta/llama-4-scout-17b-16e-instruct', 0.27, 0.85],
  ['@cf/qwen/qwen2.5-coder-32b-instruct', 0.66, 1],
  ['@cf/qwen/qwen3.8-27b', 0.45, 3.2],
  ['@cf/openai/gpt-oss-120b', 0.35, 0.75],
  ['@cf/openai/gpt-oss-20b', 0.2, 0.3],
  ['@cf/aisingapore/gemma-sea-lion-v4-27b-it', 0.351, 0.555],
  ['@cf/ibm-granite/granite-4.0-h-micro', 0.017, 0.112],
  ['@cf/zai-org/glm-4.7-flash', 0.06, 0.4],
  ['@cf/zai-org/glm-5.3', 1.4, 4.4, 0.26],
  ['@cf/google/gemma-4-26b-a4b-it', 0.1, 0.3],
  ['@cf/daily-co/phonellm-mini-alpha-2', 0.06, 0.24],
  ['@cf/thinkingmachines/inkling-2-small', 0.3, 1, 0.1],
  ['@cf/meta/m2m100-1.2b', 0.342, 0.342],
  ['@cf/ai4bharat/indictrans2-en-indic-1B', 0.342, 0.342],
  ['@cf/moondream/moondream3.1-9B-A2B', 0.3, 1],
]
