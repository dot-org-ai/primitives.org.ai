/**
 * Model aliases - map simple names to full model IDs
 */

/**
 * Aliases whose first model is gone from OpenRouter, with the model that they mean now. To choose
 * another one, change its line here. The last seed of the fallback chains is that of `gemini-pro`.
 */
const REPLACED = {
  o1: 'openai/gpt-6.2-sol', // was openai/o1
  o3: 'openai/gpt-6.2-sol', // was openai/o3
  'o3-mini': 'openai/gpt-6.1-terra', // was openai/o3-mini
  'o4-mini': 'openai/gpt-6.1-terra', // was openai/o4-mini
  gemini: 'google/gemini-3.5-flash-lite', // was google/gemini-2.5-flash
  flash: 'google/gemini-3.5-flash-lite', // was google/gemini-2.5-flash
  'gemini-flash': 'google/gemini-3.5-flash-lite', // was google/gemini-2.5-flash
  'gemini-pro': 'google/gemini-4-carbon', // was google/gemini-2.5-pro
  r1: 'deepseek/deepseek-v4-pro-0813', // was deepseek/deepseek-r1
  mistral: 'mistralai/mistral-large-4-0', // was mistralai/mistral-large-2411
  codestral: 'mistralai/mistral-large-4-0', // was mistralai/codestral-2501
  qwen: 'qwen/qwen3-235b-a22b-2507', // was qwen/qwen3-235b-a22b
  grok: 'x-ai/grok-4.7', // was x-ai/grok-3
}

export const ALIASES: Record<string, string> = {
  ...REPLACED,

  // Claude (Anthropic)
  opus: 'anthropic/claude-opus-4.5',
  sonnet: 'anthropic/claude-sonnet-4.5',
  haiku: 'anthropic/claude-haiku-4.5',
  claude: 'anthropic/claude-sonnet-4.5',

  // GPT (OpenAI)
  gpt: 'openai/gpt-4o',
  'gpt-4o': 'openai/gpt-4o',
  'gpt-4o-mini': 'openai/gpt-4o-mini',
  '4o': 'openai/gpt-4o',
  'gpt-5.6': 'openai/gpt-5.6-sol', // https://developers.openai.com/api/docs/models/gpt-5.6-sol

  // Llama (Meta)
  llama: 'meta-llama/llama-4-maverick',
  'llama-4': 'meta-llama/llama-4-maverick',
  'llama-70b': 'meta-llama/llama-3.3-70b-instruct',

  // DeepSeek
  deepseek: 'deepseek/deepseek-chat',
  'deepseek-flash': 'deepseek/deepseek-v4.1-flash-1214', // https://api-docs.deepseek.com/quick_start/pricing

  // Mistral
  // https://docs.mistral.ai/getting-started/models/models_overview/
  'mistral-medium-latest': 'mistralai/mistral-medium-3-5',
  'codestral-latest': 'mistralai/codestral-2508',

  // Grok
  // https://docs.grok.com/docs/models
  'grok-4.7-latest': 'x-ai/grok-4.7',
  'grok-4.6-latest': 'x-ai/grok-4.6',
  'grok-4.5-latest': 'x-ai/grok-4.5',
  'grok-4.3-latest': 'x-ai/grok-4.3',

  // Perplexity
  sonar: 'perplexity/sonar-pro',
}
