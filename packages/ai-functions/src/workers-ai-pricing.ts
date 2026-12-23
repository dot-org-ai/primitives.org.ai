/**
 * The prices of Cloudflare for the text models on Workers AI. The catalog lacks most of them, and for some
 * models it has the lower price of another host.
 *
 * @see https://developers.cloudflare.com/workers-ai/platform/pricing/ (2026-12-23)
 * @packageDocumentation
 */

/** Dollars per million tokens: input, output, and input from the cache if it has a price */
export const WORKERS_AI_PRICES: Array<
  [model: string, input: number, output: number, cached?: number]
> = [
  ['@cf/meta/llama-3.2-1b-instruct', 0.027, 0.201],
  ['@cf/meta/llama-3.2-3b-instruct', 0.051, 0.335],
  ['@cf/meta/llama-3.1-8b-instruct-fp8-fast', 0.045, 0.384],
  ['@cf/meta/llama-3.2-11b-vision-instruct', 0.049, 0.676],
  ['@cf/meta/llama-3.1-70b-instruct-fp8-fast', 0.293, 2.253],
  ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', 0.293, 2.253],
  ['@cf/deepseek-ai/deepseek-r1-distill-qwen-32b', 0.497, 4.881],
  ['@cf/deepseek-ai/deepseek-v4-flash-0731', 0.44, 1.32, 0.014],
  ['@cf/deepseek-ai/deepseek-v4.1-flash-1017', 0.3, 1.2, 0.006],
  ['@cf/deepseek-ai/deepseek-v4.1-flash-1214', 0.3, 1.2, 0.006],
  ['@cf/deepseek-ai/deepseek-v4-pro-0813', 1.32, 3.96, 0.044],
  ['@cf/mistral/mistral-7b-instruct-v0.1', 0.11, 0.19],
  ['@cf/mistralai/mistral-small-3.1-24b-instruct', 0.351, 0.555],
  ['@cf/meta/llama-3.1-8b-instruct', 0.282, 0.827],
  ['@cf/meta/llama-3.1-8b-instruct-fp8', 0.152, 0.287],
  ['@cf/meta/llama-3.1-8b-instruct-awq', 0.123, 0.266],
  ['@cf/meta/llama-3-8b-instruct', 0.282, 0.827],
  ['@cf/meta/llama-3-8b-instruct-awq', 0.123, 0.266],
  ['@cf/meta/llama-2-7b-chat-fp16', 0.556, 6.667],
  ['@cf/meta/llama-guard-3-8b', 0.484, 0.03],
  ['@cf/meta/llama-4-scout-17b-16e-instruct', 0.27, 0.85],
  ['@cf/google/gemma-3-12b-it', 0.345, 0.556],
  ['@cf/qwen/qwq-32b', 0.66, 1],
  ['@cf/qwen/qwen2.5-coder-32b-instruct', 0.66, 1],
  ['@cf/qwen/qwen3-30b-a3b-fp8', 0.051, 0.335],
  ['@cf/qwen/qwen3.8-27b', 0.45, 3.2],
  ['@cf/openai/gpt-oss-120b', 0.35, 0.75],
  ['@cf/openai/gpt-oss-20b', 0.2, 0.3],
  ['@cf/aisingapore/gemma-sea-lion-v4-27b-it', 0.351, 0.555],
  ['@cf/ibm-granite/granite-4.0-h-micro', 0.017, 0.112],
  ['@cf/zai-org/glm-4.7-flash', 0.06, 0.4],
  ['@cf/zai-org/glm-5.2', 1.4, 4.4, 0.26],
  ['@cf/zai-org/glm-5.3', 1.4, 4.4, 0.26],
  ['@cf/zai-org/glm-5.3-flash', 0.15, 0.5, 0.03],
  ['@cf/nvidia/nemotron-3-120b-a12b', 0.5, 1.5],
  ['@cf/moonshotai/kimi-k2.5', 0.6, 3, 0.1],
  ['@cf/moonshotai/kimi-k2.6', 0.95, 4, 0.16],
  ['@cf/moonshotai/kimi-k2.7-code', 0.95, 4, 0.19],
  ['@cf/google/gemma-4-26b-a4b-it', 0.1, 0.3],
  ['@cf/daily-co/phonellm-mini-alpha-2', 0.06, 0.24],
  ['@cf/thinkingmachines/inkling-2-small', 0.3, 1, 0.1],
  ['@cf/meta/m2m100-1.2b', 0.342, 0.342],
  ['@cf/ai4bharat/indictrans2-en-indic-1B', 0.342, 0.342],
  ['@cf/moondream/moondream3.1-9B-A2B', 0.3, 1],
]
