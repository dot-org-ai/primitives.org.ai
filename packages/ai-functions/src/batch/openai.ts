/**
 * OpenAI Batch API Adapter
 *
 * Implements batch processing using OpenAI's Batch API:
 * - 50% cost discount
 * - 24-hour turnaround
 * - Up to 50,000 requests per batch
 *
 * Plus a flex adapter that processes items concurrently for faster turnaround,
 * at the full price.
 *
 * This file is a small adapter on top of the BatchProvider port (`./provider.js`).
 *
 * @see https://platform.openai.com/docs/guides/batch
 *
 * @packageDocumentation
 */

import { schema as convertSchema } from '../schema.js'
import {
  DEFAULT_BATCH_MODELS,
  checkBatchId,
  failedResult,
  pollUntilComplete,
  processConcurrently,
  registerBatchAdapter,
  registerFlexAdapter,
  checkAnswer,
  jsonLines,
  joinedText,
  type AnswerPart,
  textOf,
  tryParseJson,
  usageWithCache,
  zodToJsonSchema,
  type BatchAdapter,
  type BatchItem,
  type BatchJob,
  type BatchQueueOptions,
  type BatchResult,
  type BatchStatus,
  type BatchSubmitResult,
  type FlexAdapter,
} from './provider.js'
import { batchPricing } from '../model-pricing.js'
import { surchargedAnswer } from '../surcharge.js'

// ============================================================================
// Provider-specific types
// ============================================================================

interface OpenAIBatchRequest {
  custom_id: string
  method: 'POST'
  url: '/v1/chat/completions'
  body: {
    model: string
    messages: Array<{ role: string; content: string }>
    response_format?: { type: 'json_schema'; json_schema: { name: string; schema: unknown } }
    max_tokens?: number
    temperature?: number
  }
}

interface OpenAIUsage {
  prompt_tokens?: number
  completion_tokens?: number
}

interface OpenAIChoice {
  message?: { content?: string | AnswerPart[] | null; refusal?: string | null }
  finish_reason?: string
}

interface OpenAIBatchResponse {
  id: string
  custom_id: string
  response: {
    status_code: number
    body: {
      id: string
      choices?: OpenAIChoice[]
      usage?: OpenAIUsage
      /** Instead of the other fields, if the status is not 200 */
      error?: { message?: string }
    } | null
  } | null
  error: {
    code: string
    message: string
  } | null
}

interface OpenAIBatch {
  id: string
  object: 'batch'
  endpoint: string
  errors: null | {
    object: string
    data: Array<{ code?: string; message?: string; line?: number | null }>
  }
  input_file_id: string
  completion_window: string
  status: string
  output_file_id?: string | null
  error_file_id?: string | null
  created_at: number
  in_progress_at: number | null
  expires_at: number | null
  finalizing_at: number | null
  completed_at: number | null
  failed_at: number | null
  expired_at: number | null
  cancelling_at: number | null
  cancelled_at: number | null
  request_counts: {
    total: number
    completed: number
    failed: number
  }
  metadata: Record<string, string> | null
}

// ============================================================================
// OpenAI client
// ============================================================================

let openaiApiKey: string | undefined
let openaiBaseUrl = 'https://api.openai.com/v1'

/** Configure the OpenAI client. */
export function configureOpenAI(options: { apiKey?: string; baseUrl?: string }): void {
  if (options.apiKey) openaiApiKey = options.apiKey
  if (options.baseUrl) openaiBaseUrl = options.baseUrl
}

function getApiKey(): string {
  const key = openaiApiKey || process.env['OPENAI_API_KEY']
  if (!key) {
    throw new Error('OpenAI API key not configured. Set OPENAI_API_KEY or call configureOpenAI()')
  }
  return key
}

async function openaiRequest<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${openaiBaseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${getApiKey()}`,
      'Content-Type': 'application/json',
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`OpenAI API error: ${response.status} ${error}`)
  }

  return response.json()
}

async function uploadFile(content: string, purpose: string): Promise<{ id: string }> {
  const formData = new FormData()
  formData.append('purpose', purpose)
  formData.append('file', new Blob([content], { type: 'application/jsonl' }), 'batch.jsonl')

  const response = await fetch(`${openaiBaseUrl}/files`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${getApiKey()}` },
    body: formData,
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`OpenAI file upload error: ${response.status} ${error}`)
  }

  return response.json()
}

async function downloadFile(fileId: string): Promise<string> {
  const response = await fetch(`${openaiBaseUrl}/files/${fileId}/content`, {
    headers: { Authorization: `Bearer ${getApiKey()}` },
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`OpenAI file download error: ${response.status} ${error}`)
  }

  return response.text()
}

function mapStatus(status: string): BatchStatus {
  const statusMap: Record<string, BatchStatus> = {
    validating: 'validating',
    in_progress: 'in_progress',
    finalizing: 'finalizing',
    completed: 'completed',
    failed: 'failed',
    expired: 'expired',
    cancelling: 'cancelling',
    cancelled: 'cancelled',
  }
  return statusMap[status] || 'pending'
}

// ============================================================================
// OpenAI batch adapter (BatchProvider port)
// ============================================================================

const TERMINAL_FOR_OPENAI: ReadonlySet<BatchStatus> = new Set([
  'completed',
  'failed',
  'expired',
  'cancelled',
])

/** The result of one line of the output or the error file. Both can have failed requests. */
function parseOpenAIResult(line: string): BatchResult {
  const { custom_id: id, response, error }: OpenAIBatchResponse = JSON.parse(line)
  const body = response?.body
  if (error || !response || response.status_code >= 400 || !body?.choices) {
    const status = response ? ` with status ${response.status_code}` : ''
    return {
      id,
      customId: id,
      status: 'failed',
      error: error?.message || body?.error?.message || `The request failed${status}`,
    }
  }
  const choice = body.choices[0]
  const content = textOf(
    joinedText(choice?.message?.content),
    !!choice?.message,
    choice?.finish_reason
  )
  return checkAnswer(
    {
      id,
      customId: id,
      status: 'completed',
      result: tryParseJson(content),
      ...usageWithCache(body.usage, body.usage?.completion_tokens),
    },
    choice?.finish_reason,
    { refusal: choice?.message?.refusal ?? null }
  )
}

/** Why there is no result at all, such as the lines of the input that OpenAI refused */
function batchFailure(batch: OpenAIBatch): string {
  const reasons = (batch.errors?.data ?? []).flatMap(({ code, message, line }) => {
    const reason = message || code
    if (typeof line !== 'number') return reason ? [reason] : []
    return [reason ? `${reason} (line ${line})` : `line ${line}`]
  })
  return `Batch ${batch.status}${reasons.length > 0 ? `: ${reasons.join('; ')}` : ''}`
}

const openaiAdapter: BatchAdapter = {
  // Another address can be another host, or a region, which costs more
  pricing: (model) =>
    new URL(openaiBaseUrl).origin === 'https://api.openai.com'
      ? batchPricing('openai', model)
      : undefined,

  async submit(items: BatchItem[], options: BatchQueueOptions): Promise<BatchSubmitResult> {
    const model = options.model || DEFAULT_BATCH_MODELS.openai

    const requests: OpenAIBatchRequest[] = items.map((item) => {
      const request: OpenAIBatchRequest = {
        custom_id: item.id,
        method: 'POST',
        url: '/v1/chat/completions',
        body: {
          model,
          messages: [
            ...(item.options?.system ? [{ role: 'system', content: item.options.system }] : []),
            { role: 'user', content: item.prompt },
          ],
          ...(item.options?.maxTokens !== undefined && { max_tokens: item.options.maxTokens }),
          ...(item.options?.temperature !== undefined && {
            temperature: item.options.temperature,
          }),
        },
      }

      if (item.schema) {
        const zodSchema = convertSchema(item.schema)
        request.body.response_format = {
          type: 'json_schema',
          json_schema: { name: 'response', schema: zodToJsonSchema(zodSchema) },
        }
      }

      return request
    })

    const jsonlContent = requests.map((r) => JSON.stringify(r)).join('\n')
    const inputFile = await uploadFile(jsonlContent, 'batch')

    const batch = await openaiRequest<OpenAIBatch>('POST', '/batches', {
      input_file_id: inputFile.id,
      endpoint: '/v1/chat/completions',
      completion_window: '24h',
      metadata: options.metadata,
    })

    const job: BatchJob = {
      id: batch.id,
      provider: 'openai',
      status: mapStatus(batch.status),
      totalItems: items.length,
      completedItems: 0,
      failedItems: 0,
      createdAt: new Date(batch.created_at * 1000),
      ...(batch.expires_at && { expiresAt: new Date(batch.expires_at * 1000) }),
      ...(options.webhookUrl !== undefined && { webhookUrl: options.webhookUrl }),
      inputFileId: batch.input_file_id,
    }

    const completion = this.waitForCompletion(batch.id)
    return { job, completion }
  },

  async getStatus(batchId: string): Promise<BatchJob> {
    const batch = await openaiRequest<OpenAIBatch>('GET', `/batches/${checkBatchId(batchId)}`)
    return {
      id: batch.id,
      provider: 'openai',
      status: mapStatus(batch.status),
      totalItems: batch.request_counts.total,
      completedItems: batch.request_counts.completed,
      failedItems: batch.request_counts.failed,
      createdAt: new Date(batch.created_at * 1000),
      ...(batch.in_progress_at && { startedAt: new Date(batch.in_progress_at * 1000) }),
      ...(batch.completed_at && { completedAt: new Date(batch.completed_at * 1000) }),
      ...(batch.expires_at && { expiresAt: new Date(batch.expires_at * 1000) }),
      inputFileId: batch.input_file_id,
      ...(batch.output_file_id && { outputFileId: batch.output_file_id }),
      ...(batch.error_file_id && { errorFileId: batch.error_file_id }),
    }
  },

  async cancel(batchId: string): Promise<void> {
    await openaiRequest('POST', `/batches/${checkBatchId(batchId)}/cancel`)
  },

  async getResults(batchId: string): Promise<BatchResult[]> {
    const batch = await openaiRequest<OpenAIBatch>('GET', `/batches/${checkBatchId(batchId)}`)
    const status = mapStatus(batch.status)
    if (!TERMINAL_FOR_OPENAI.has(status)) {
      throw new Error(`Batch not complete. Status: ${status}`)
    }

    // A batch that expired or was cancelled has the results of the requests that were done
    const files = [batch.output_file_id, batch.error_file_id].filter((id) => !!id) as string[]
    if (files.length === 0 && status !== 'completed') throw new Error(batchFailure(batch))
    const contents = await Promise.all(files.map(downloadFile))
    return contents.flatMap((content) => jsonLines(content).map(parseOpenAIResult))
  },

  async waitForCompletion(batchId: string, pollInterval = 5000): Promise<BatchResult[]> {
    return pollUntilComplete(this, batchId, { pollInterval, fetchResultsOn: TERMINAL_FOR_OPENAI })
  },
}

// ============================================================================
// OpenAI flex adapter (FlexAdapter port)
// ============================================================================

/**
 * Flex processing uses concurrent requests for faster turnaround than batch
 * (minutes vs 24h). Ideal for 5–500 items.
 *
 * They are ordinary chat completions at the full price. OpenAI has a flex tier at half the price for some
 * models (`service_tier: 'flex'`), which this adapter does not ask for.
 *
 * @see https://developers.openai.com/api/docs/guides/flex-processing
 */
const openaiFlexAdapter: FlexAdapter = {
  async submitFlex(items: BatchItem[], options: { model?: string }): Promise<BatchResult[]> {
    const model = options.model || DEFAULT_BATCH_MODELS.openai
    return processConcurrently(items, (item) => processOpenAIItem(item, model), {
      concurrency: 10,
    })
  },
}

/** Process a single item via OpenAI Chat Completions API. */
async function processOpenAIItem(item: BatchItem, model: string): Promise<BatchResult> {
  const messages: Array<{ role: string; content: string }> = []
  if (item.options?.system) {
    messages.push({ role: 'system', content: item.options.system })
  }
  messages.push({ role: 'user', content: item.prompt })

  const body: Record<string, unknown> = {
    model,
    messages,
    max_tokens: item.options?.maxTokens,
    temperature: item.options?.temperature,
  }

  if (item.schema) {
    const zodSchema = convertSchema(item.schema)
    body['response_format'] = {
      type: 'json_schema',
      json_schema: { name: 'response', schema: zodToJsonSchema(zodSchema) },
    }
  }

  const response = await fetch(`${openaiBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getApiKey()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`OpenAI API error: ${response.status} ${error}`)
  }

  const data = (await response.json()) as {
    choices?: OpenAIChoice[]
    usage?: OpenAIUsage
  }

  const choice = data.choices?.[0]
  const { usage } = usageWithCache(data.usage, data.usage?.completion_tokens)
  const isRegional = /^[a-z]+\.api\.openai\.com$/.test(new URL(openaiBaseUrl).host)
  const content = textOf(
    joinedText(choice?.message?.content),
    !!choice?.message,
    choice?.finish_reason
  )

  return checkAnswer(
    {
      id: item.id,
      customId: item.id,
      status: 'completed',
      result: tryParseJson(content, !!item.schema),
      ...(usage && {
        usage: { ...usage, ...surchargedAnswer(data), ...(isRegional && { isRegional }) },
      }),
    },
    choice?.finish_reason,
    {
      maxTokens: item.options?.maxTokens,
      hasSchema: !!item.schema,
      refusal: choice?.message?.refusal ?? null,
    }
  )
}

// `failedResult` re-imported only to keep the import surface stable for tests
// that may use it. The processConcurrently helper handles failures internally.
void failedResult

// ============================================================================
// Register adapters
// ============================================================================

registerBatchAdapter('openai', openaiAdapter)
registerFlexAdapter('openai', openaiFlexAdapter)

export { openaiAdapter, openaiFlexAdapter }
