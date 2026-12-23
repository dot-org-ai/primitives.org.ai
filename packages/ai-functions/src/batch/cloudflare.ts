/**
 * Cloudflare AI Gateway Adapter
 *
 * Cloudflare's AI Gateway doesn't have a native batch API like OpenAI/Anthropic,
 * so this adapter fakes batch processing via concurrent direct calls through
 * the gateway and tracks state locally (`LocalJobStore` from `./provider.js`).
 *
 * For true async batch processing, consider Cloudflare Queues + Workers.
 *
 * @see https://developers.cloudflare.com/ai-gateway/
 *
 * @packageDocumentation
 */

import {
  DEFAULT_BATCH_MODELS,
  LocalJobStore,
  processConcurrently,
  promptWithSchema,
  registerBatchAdapter,
  checkAnswer,
  joinedText,
  type AnswerPart,
  textOf,
  tryParseJson,
  usageOf,
  type BatchAdapter,
  type BatchItem,
  type BatchJob,
  type BatchQueueOptions,
  type BatchResult,
  type BatchSubmitResult,
} from './provider.js'
import { claudeOutputTokens, DEFAULT_OUTPUT_TOKENS } from './output-tokens.js'

// ============================================================================
// Cloudflare client configuration
// ============================================================================

let accountId: string | undefined
let gatewayId: string | undefined
let apiToken: string | undefined

/** Configure the Cloudflare client. */
export function configureCloudflare(options: {
  accountId?: string
  gatewayId?: string
  apiToken?: string
  /** Reserved for tests / custom hosts; the gateway URL itself is fixed. */
  baseUrl?: string
}): void {
  if (options.accountId) accountId = options.accountId
  if (options.gatewayId) gatewayId = options.gatewayId
  if (options.apiToken) apiToken = options.apiToken
  // baseUrl is accepted for backwards compatibility but unused.
  void options.baseUrl
}

interface CloudflareConfig {
  accountId: string
  gatewayId: string
  apiToken: string
}

function getConfig(): CloudflareConfig {
  const accId = accountId || process.env['CLOUDFLARE_ACCOUNT_ID']
  const gwId = gatewayId || process.env['CLOUDFLARE_AI_GATEWAY_ID'] || process.env['AI_GATEWAY_ID']
  const token = apiToken || process.env['CLOUDFLARE_API_TOKEN']

  if (!accId) {
    throw new Error(
      'Cloudflare account ID not configured. Set CLOUDFLARE_ACCOUNT_ID or call configureCloudflare()'
    )
  }
  if (!gwId) {
    throw new Error(
      'Cloudflare AI Gateway ID not configured. Set CLOUDFLARE_AI_GATEWAY_ID or call configureCloudflare()'
    )
  }
  if (!token) {
    throw new Error(
      'Cloudflare API token not configured. Set CLOUDFLARE_API_TOKEN or call configureCloudflare()'
    )
  }

  return { accountId: accId, gatewayId: gwId, apiToken: token }
}

// ============================================================================
// Local job tracking
// ============================================================================

const jobs = new LocalJobStore('cf_batch')

// ============================================================================
// Cloudflare batch adapter (BatchProvider port)
// ============================================================================

const cloudflareAdapter: BatchAdapter = {
  async submit(items: BatchItem[], options: BatchQueueOptions): Promise<BatchSubmitResult> {
    const config = getConfig()
    const model = options.model || DEFAULT_BATCH_MODELS.cloudflare
    const { id, state } = jobs.create(items, options)

    const completion = (async () => {
      state.status = 'in_progress'
      const results = await processConcurrently(
        items,
        (item) => processCloudflareItem(item, config, model),
        {
          concurrency: 10,
          onWaveComplete: (partial) => {
            state.results = partial
          },
        }
      )
      state.results = results
      state.status = results.every((r) => r.status === 'completed') ? 'completed' : 'failed'
      state.completedAt = new Date()
      return results
    })()

    const job: BatchJob = {
      id,
      provider: 'cloudflare',
      status: 'pending',
      totalItems: items.length,
      completedItems: 0,
      failedItems: 0,
      createdAt: state.createdAt,
      ...(options.webhookUrl !== undefined && { webhookUrl: options.webhookUrl }),
    }

    return { job, completion }
  },

  async getStatus(batchId: string): Promise<BatchJob> {
    return jobs.snapshot(batchId, 'cloudflare')
  },

  async cancel(batchId: string): Promise<void> {
    if (jobs.has(batchId)) {
      jobs.get(batchId).status = 'cancelled'
    }
  },

  async getResults(batchId: string): Promise<BatchResult[]> {
    return jobs.get(batchId).results
  },

  async waitForCompletion(batchId: string, pollInterval = 1000): Promise<BatchResult[]> {
    return jobs.waitForCompletion(batchId, pollInterval)
  },
}

// ============================================================================
// Per-item processing
// ============================================================================

async function processCloudflareItem(
  item: BatchItem,
  config: CloudflareConfig,
  model: string
): Promise<BatchResult> {
  const gatewayUrl = `https://gateway.ai.cloudflare.com/v1/${config.accountId}/${config.gatewayId}`
  const { provider, endpoint } = routeForModel(model)
  const url = `${gatewayUrl}/${provider}${endpoint}`

  // Its API has the system prompt in a field of its own, and no response_format
  const isAnthropic = provider === 'anthropic'
  const system = item.options?.system
  const messages = [
    ...(system && !isAnthropic ? [{ role: 'system', content: system }] : []),
    { role: 'user', content: promptWithSchema(item) },
  ]

  // The default of OpenAI is the limit of the model. That of Workers AI is only 256 tokens.
  const limit =
    item.options?.maxTokens ||
    (isAnthropic
      ? claudeOutputTokens(model)
      : provider === 'openai'
      ? undefined
      : DEFAULT_OUTPUT_TOKENS)
  const body: Record<string, unknown> = {
    model: model.replace(`${provider}/`, ''),
    messages,
    ...(limit !== undefined && { max_tokens: limit }),
    ...(item.options?.temperature !== undefined && { temperature: item.options.temperature }),
    ...(system && isAnthropic && { system }),
    ...(item.schema && !isAnthropic && { response_format: { type: 'json_object' } }),
  }

  const response = await fetch(url, {
    method: 'POST',
    // On a redirect to another host fetch() would send the token along
    redirect: 'manual',
    headers: {
      'cf-aig-authorization': `Bearer ${config.apiToken}`,
      ...(isAnthropic && { 'anthropic-version': '2023-06-01' }),
      ...(provider === 'workers-ai' && { Authorization: `Bearer ${config.apiToken}` }),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Cloudflare Gateway error: ${response.status} ${error}`)
  }

  const data = (await response.json()) as {
    choices?: Array<{
      message?: { content?: string | AnswerPart[] | null; refusal?: string | null }
      finish_reason?: string
    }>
    stop_reason?: string
    content?: AnswerPart[]
    response?: string
    /** Claude has other names than the rest */
    usage?: {
      prompt_tokens?: number
      completion_tokens?: number
      input_tokens?: number
      output_tokens?: number
    }
  }

  // Extract content based on which downstream provider answered.
  const choice = data.choices?.[0]
  const stopReason = choice?.finish_reason ?? data.stop_reason
  const content = textOf(
    joinedText(choice?.message?.content ?? data.content) ?? data.response,
    !!(choice?.message ?? data.content),
    stopReason
  )

  return checkAnswer(
    {
      id: item.id,
      customId: item.id,
      status: 'completed',
      result: tryParseJson(content, !!item.schema),
      ...usageOf(
        data.usage?.prompt_tokens ?? data.usage?.input_tokens,
        data.usage?.completion_tokens ?? data.usage?.output_tokens
      ),
    },
    stopReason,
    { maxTokens: limit, hasSchema: !!item.schema, refusal: choice?.message?.refusal ?? null }
  )
}

/** Map a model id to the AI Gateway provider segment + endpoint path. */
function routeForModel(model: string): { provider: string; endpoint: string } {
  if (model.startsWith('openai/') || model.startsWith('gpt-')) {
    return { provider: 'openai', endpoint: '/chat/completions' }
  }
  if (model.startsWith('anthropic/') || model.startsWith('claude-')) {
    return { provider: 'anthropic', endpoint: '/messages' }
  }
  if (model.startsWith('@cf/') || model.startsWith('workers-ai/')) {
    return { provider: 'workers-ai', endpoint: '/v1/chat/completions' }
  }
  // Default: assume an OpenAI-compatible downstream.
  return { provider: 'openai', endpoint: '/chat/completions' }
}

// ============================================================================
// Register adapter
// ============================================================================

registerBatchAdapter('cloudflare', cloudflareAdapter)

export { cloudflareAdapter }
