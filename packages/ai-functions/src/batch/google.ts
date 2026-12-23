/**
 * Google GenAI (Gemini) Adapter
 *
 * Google doesn't have a native batch API like OpenAI/Anthropic, so this
 * adapter fakes batch processing via concurrent direct calls and tracks the
 * job state locally (see `LocalJobStore` in `./provider.js`).
 *
 * For true async batch processing, consider Google Cloud Batch with Vertex AI.
 *
 * @see https://ai.google.dev/gemini-api/docs
 *
 * @packageDocumentation
 */

import { checkAddress } from 'language-models/addresses'
import {
  DEFAULT_BATCH_MODELS,
  modelOf,
  checkGatewayToken,
  LocalJobStore,
  processConcurrently,
  promptWithSchema,
  registerBatchAdapter,
  registerFlexAdapter,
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
  type FlexAdapter,
} from './provider.js'

// ============================================================================
// Provider-specific types
// ============================================================================

interface GeminiMessage {
  role: 'user' | 'model'
  parts: Array<{ text: string }>
}

interface GeminiResponse {
  candidates: Array<{
    content?: {
      parts?: AnswerPart[]
      role: string
    }
    finishReason: string
    safetyRatings?: Array<{ category: string; probability: string }>
  }>
  /** Why there is no candidate, if Google blocked the prompt */
  promptFeedback?: { blockReason?: string }
  usageMetadata?: {
    promptTokenCount?: number
    candidatesTokenCount?: number
    /** Thinking, which is paid as output but is not in `candidatesTokenCount` */
    thoughtsTokenCount?: number
    totalTokenCount?: number
  }
}

// ============================================================================
// Google GenAI client configuration
// ============================================================================

let googleApiKey: string | undefined
let googleBaseUrl = 'https://generativelanguage.googleapis.com/v1beta'

// AI Gateway configuration (optional - for routing through Cloudflare AI Gateway)
let gatewayUrl: string | undefined
let gatewayToken: string | undefined

/** Configure the Google GenAI client. */
export function configureGoogleGenAI(options: {
  apiKey?: string
  baseUrl?: string
  /** Optional: Cloudflare AI Gateway URL for routing requests */
  gatewayUrl?: string
  /** Optional: Cloudflare AI Gateway token */
  gatewayToken?: string
}): void {
  if (options.apiKey) googleApiKey = options.apiKey
  if (options.baseUrl) googleBaseUrl = options.baseUrl
  if (options.gatewayUrl) gatewayUrl = options.gatewayUrl
  if (options.gatewayToken) gatewayToken = options.gatewayToken
}

interface GoogleConfig {
  apiKey: string
  baseUrl: string
  gatewayUrl?: string
  gatewayToken?: string
}

function getConfig(): GoogleConfig {
  const gwUrl = gatewayUrl || process.env['AI_GATEWAY_URL']
  const gwToken = gatewayToken || process.env['AI_GATEWAY_TOKEN']

  if (gwUrl && gwToken) {
    return {
      apiKey: '',
      baseUrl: googleBaseUrl,
      gatewayUrl: gwUrl,
      gatewayToken: gwToken,
    }
  }

  const key = googleApiKey || process.env['GOOGLE_API_KEY'] || process.env['GEMINI_API_KEY']
  if (!key) {
    throw new Error(
      'Google API key not configured. Set GOOGLE_API_KEY or GEMINI_API_KEY, or use AI_GATEWAY_URL and AI_GATEWAY_TOKEN'
    )
  }
  return { apiKey: key, baseUrl: googleBaseUrl }
}

// ============================================================================
// Local job tracking
// ============================================================================

const jobs = new LocalJobStore('google_batch')

// ============================================================================
// Google GenAI batch adapter (BatchProvider port)
// ============================================================================

const googleAdapter: BatchAdapter = {
  async submit(items: BatchItem[], options: BatchQueueOptions): Promise<BatchSubmitResult> {
    const model = modelOf(options, DEFAULT_BATCH_MODELS.google)
    const { id, state } = jobs.create(items, options)

    // Drive the job state machine in the background; `waitForCompletion`
    // will poll the in-memory state.
    const completion = (async () => {
      state.status = 'in_progress'
      const results = await processConcurrently(items, (item) => processGoogleItem(item, model), {
        concurrency: 10,
        onWaveComplete: (partial) => {
          state.results = partial
        },
      })
      state.results = results
      state.status = results.every((r) => r.status === 'completed') ? 'completed' : 'failed'
      state.completedAt = new Date()
      return results
    })()

    const job: BatchJob = {
      id,
      provider: 'google',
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
    return jobs.snapshot(batchId, 'google')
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
// Google GenAI flex adapter (FlexAdapter port)
// ============================================================================

const googleFlexAdapter: FlexAdapter = {
  async submitFlex(items: BatchItem[], options: { model?: string }): Promise<BatchResult[]> {
    const model = modelOf(options, DEFAULT_BATCH_MODELS.google)
    return processConcurrently(items, (item) => processGoogleItem(item, model), {
      concurrency: 10,
    })
  },
}

// ============================================================================
// Per-item processing
// ============================================================================

async function processGoogleItem(item: BatchItem, model: string): Promise<BatchResult> {
  const config = getConfig()
  if (config.gatewayUrl && config.gatewayToken) {
    return processGoogleItemViaGateway(item, config, model)
  }

  const modelName = model.startsWith('models/') ? model : `models/${model}`
  const url = `${config.baseUrl}/${modelName}:generateContent`
  checkAddress(config.baseUrl, url)

  const response = await fetch(url, {
    method: 'POST',
    // On a redirect to another host fetch() would send the key along
    redirect: 'manual',
    // Not in the address, which is in logs and in some errors of fetch()
    headers: { 'x-goog-api-key': config.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(buildGeminiBody(item)),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Google GenAI API error: ${response.status} ${error}`)
  }

  return parseGeminiResponse(item, (await response.json()) as GeminiResponse)
}

/**
 * Process a Google GenAI item via Cloudflare AI Gateway.
 * Gateway URL format: {gateway_url}/google-ai-studio/v1beta/models/{model}:generateContent
 */
async function processGoogleItemViaGateway(
  item: BatchItem,
  config: GoogleConfig,
  model: string
): Promise<BatchResult> {
  checkGatewayToken(config.gatewayToken)
  const modelName = model.startsWith('models/') ? model.replace('models/', '') : model
  const base = `${config.gatewayUrl}/google-ai-studio/v1beta/models`
  const url = `${base}/${modelName}:generateContent`
  checkAddress(base, url)

  const response = await fetch(url, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'cf-aig-authorization': `Bearer ${config.gatewayToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(buildGeminiBody(item)),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Google GenAI via Gateway error: ${response.status} ${error}`)
  }

  return parseGeminiResponse(item, (await response.json()) as GeminiResponse)
}

function geminiUsage(usage: GeminiResponse['usageMetadata'] = {}): Pick<BatchResult, 'usage'> {
  const { promptTokenCount, candidatesTokenCount: answer, thoughtsTokenCount: thoughts } = usage
  return usageOf(promptTokenCount, answer === undefined ? thoughts : answer + (thoughts ?? 0))
}

function buildGeminiBody(item: BatchItem): Record<string, unknown> {
  const prompt = promptWithSchema(item)
  // Gemini handles system instructions as part of the user message.
  const userText = item.options?.system
    ? `System instruction: ${item.options.system}\n\nUser request: ${prompt}`
    : prompt

  const contents: GeminiMessage[] = [{ role: 'user', parts: [{ text: userText }] }]

  const generationConfig: Record<string, unknown> = {
    ...(item.options?.maxTokens && { maxOutputTokens: item.options.maxTokens }),
    ...(item.options?.temperature !== undefined && { temperature: item.options.temperature }),
    ...(item.schema && { responseMimeType: 'application/json' }),
  }

  return { contents, generationConfig }
}

function parseGeminiResponse(item: BatchItem, data: GeminiResponse): BatchResult {
  const candidate = data.candidates?.[0]
  const stopReason = candidate?.finishReason ?? data.promptFeedback?.blockReason
  const content = textOf(joinedText(candidate?.content?.parts), !!candidate, stopReason)

  return checkAnswer(
    {
      id: item.id,
      customId: item.id,
      status: 'completed',
      result: tryParseJson(content, !!item.schema),
      ...geminiUsage(data.usageMetadata),
    },
    stopReason,
    { maxTokens: item.options?.maxTokens, hasSchema: !!item.schema }
  )
}

// ============================================================================
// Register adapters
// ============================================================================

registerBatchAdapter('google', googleAdapter)
registerFlexAdapter('google', googleFlexAdapter)

export { googleAdapter, googleFlexAdapter }
