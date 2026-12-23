/**
 * AWS Bedrock Batch Inference Adapter
 *
 * Bedrock has a true batch inference API (S3-driven) and a runtime invoke API.
 * The "batch" adapter here uses concurrent runtime invocations as a fallback
 * (no S3 setup required); `createBedrockBatchJob` is exported separately for
 * callers who want to drive the real S3-based batch flow directly.
 *
 * @see https://docs.aws.amazon.com/bedrock/latest/userguide/batch-inference.html
 *
 * @packageDocumentation
 */

import { getLogger } from '../logger.js'
import { checkAddress, checkModelName } from 'language-models/addresses'
import { thrownError } from '@org.ai/types'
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
import { claudeOutputTokens, DEFAULT_OUTPUT_TOKENS } from './output-tokens.js'
import { sentEnd } from '../blocked-answer.js'

// ============================================================================
// Provider-specific types
// ============================================================================

interface BedrockBatchRequest {
  recordId: string
  /** The same as the body of a single call */
  modelInput: Record<string, unknown>
}

// ============================================================================
// AWS configuration
// ============================================================================

let awsRegion: string | undefined
let awsAccessKeyId: string | undefined
let awsSecretAccessKey: string | undefined
let awsSessionToken: string | undefined
let s3Bucket: string | undefined
let roleArn: string | undefined

let gatewayUrl: string | undefined
let gatewayToken: string | undefined

/** Configure AWS credentials and settings. */
export function configureAWSBedrock(options: {
  region?: string
  accessKeyId?: string
  secretAccessKey?: string
  sessionToken?: string
  s3Bucket?: string
  roleArn?: string
  /** Optional: Cloudflare AI Gateway URL for routing requests */
  gatewayUrl?: string
  /** Optional: Cloudflare AI Gateway token */
  gatewayToken?: string
}): void {
  if (options.region) awsRegion = options.region
  if (options.accessKeyId) awsAccessKeyId = options.accessKeyId
  if (options.secretAccessKey) awsSecretAccessKey = options.secretAccessKey
  if (options.sessionToken) awsSessionToken = options.sessionToken
  if (options.s3Bucket) s3Bucket = options.s3Bucket
  if (options.roleArn) roleArn = options.roleArn
  if (options.gatewayUrl) gatewayUrl = options.gatewayUrl
  if (options.gatewayToken) gatewayToken = options.gatewayToken
}

interface BedrockConfig {
  region: string
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string | undefined
  bucket: string
  role: string | undefined
  gatewayUrl: string | undefined
  gatewayToken: string | undefined
}

function getConfig(): BedrockConfig {
  const region =
    awsRegion || process.env['AWS_REGION'] || process.env['AWS_DEFAULT_REGION'] || 'us-east-1'
  const accessKeyId = awsAccessKeyId || process.env['AWS_ACCESS_KEY_ID']
  const secretAccessKey = awsSecretAccessKey || process.env['AWS_SECRET_ACCESS_KEY']
  const sessionToken = awsSessionToken || process.env['AWS_SESSION_TOKEN']
  const bucket = s3Bucket || process.env['BEDROCK_BATCH_S3_BUCKET']
  const role = roleArn || process.env['BEDROCK_BATCH_ROLE_ARN']

  const gwUrl = gatewayUrl || process.env['AI_GATEWAY_URL']
  const gwToken = gatewayToken || process.env['AI_GATEWAY_TOKEN']

  if (gwUrl && gwToken) {
    return {
      region,
      accessKeyId: accessKeyId || '',
      secretAccessKey: secretAccessKey || '',
      sessionToken,
      bucket: bucket || '',
      role,
      gatewayUrl: gwUrl,
      gatewayToken: gwToken,
    }
  }

  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      'AWS credentials not configured. Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY, or use AI_GATEWAY_URL and AI_GATEWAY_TOKEN'
    )
  }

  if (!bucket) {
    throw new Error('S3 bucket for Bedrock batch not configured. Set BEDROCK_BATCH_S3_BUCKET')
  }

  return {
    region,
    accessKeyId,
    secretAccessKey,
    sessionToken,
    bucket,
    role,
    gatewayUrl: undefined,
    gatewayToken: undefined,
  }
}

// ============================================================================
// AWS SigV4 (delegated to optional @smithy/signature-v4 if available)
// ============================================================================

/** Sign a request to `url`, which must be Amazon's own, even if the request goes through a proxy. */
async function signRequest(
  method: string,
  url: string,
  body: string,
  config: BedrockConfig,
  service: string
): Promise<Headers> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'X-Amz-Date': new Date().toISOString().replace(/[:-]|\.\d{3}/g, ''),
  })

  if (config.sessionToken) {
    headers.set('X-Amz-Security-Token', config.sessionToken)
  }

  try {
    // Optional peer dependencies
    const signatureV4Module = await import('@smithy/signature-v4')
    const sha256Module = await import('@aws-crypto/sha256-js')

    const signer = new signatureV4Module.SignatureV4({
      service,
      region: config.region,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        ...(config.sessionToken !== undefined && { sessionToken: config.sessionToken }),
      },
      sha256: sha256Module.Sha256,
      // S3 signs the path as it is sent; the other services encode it once more
      uriEscapePath: service !== 's3',
    })

    const { protocol, host, hostname, pathname } = new URL(url)
    const signedRequest = await signer.sign({
      method,
      // AWS rejects a signature that leaves out the host
      headers: { ...Object.fromEntries(headers.entries()), host },
      protocol,
      hostname,
      path: pathname,
      body,
    })

    // fetch sets the host itself
    const { host: _host, ...signed } = signedRequest.headers
    return new Headers(signed)
  } catch {
    getLogger().warn(
      'AWS SDK not available for request signing. Install @smithy/signature-v4 and @aws-crypto/sha256-js'
    )
    return headers
  }
}

// ============================================================================
// Local job tracking
// ============================================================================

const jobs = new LocalJobStore('bedrock_batch')

// ============================================================================
// Bedrock batch adapter (BatchProvider port)
// ============================================================================

const bedrockAdapter: BatchAdapter = {
  async submit(items: BatchItem[], options: BatchQueueOptions): Promise<BatchSubmitResult> {
    const config = getConfig()
    const model = modelOf(options, DEFAULT_BATCH_MODELS.bedrock)
    const { id, state } = jobs.create(items, options)

    // Drive the job state machine in the background.
    const completion = (async () => {
      state.status = 'in_progress'
      const results = await processConcurrently(
        items,
        (item) => processBedrockItem(item, config, model),
        {
          concurrency: 5, // Bedrock has stricter rate limits.
          delayBetweenWaves: 1000,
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
      provider: 'bedrock',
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
    return jobs.snapshot(batchId, 'bedrock')
  },

  async cancel(batchId: string): Promise<void> {
    if (!jobs.has(batchId)) return
    const state = jobs.get(batchId)
    state.status = 'cancelled'

    const jobArn = state.meta?.['jobArn'] as string | undefined
    if (jobArn) {
      const config = getConfig()
      const url = `https://bedrock.${
        config.region
      }.amazonaws.com/model-invocation-job/${encodeURIComponent(jobArn)}/stop`
      try {
        await fetch(url, {
          method: 'POST',
          redirect: 'manual',
          headers: await signRequest('POST', url, '', config, 'bedrock'),
        })
      } catch (error) {
        getLogger().warn('Failed to cancel Bedrock job:', thrownError(error, 'The request'))
      }
    }
  },

  async getResults(batchId: string): Promise<BatchResult[]> {
    return jobs.get(batchId).results
  },

  async waitForCompletion(batchId: string, pollInterval = 5000): Promise<BatchResult[]> {
    return jobs.waitForCompletion(batchId, pollInterval)
  },
}

// ============================================================================
// Per-item processing
// ============================================================================

async function processBedrockItem(
  item: BatchItem,
  config: BedrockConfig,
  model: string
): Promise<BatchResult> {
  if (config.gatewayUrl && config.gatewayToken) {
    return processBedrockItemViaGateway(item, config, model)
  }

  const base = `https://bedrock-runtime.${config.region}.amazonaws.com/model`
  const url = `${base}/${encodeURIComponent(model)}/${operationOf(model)}`
  checkAddress(base, url)

  const body = buildBedrockRequestBody(item, model)
  const bodyStr = JSON.stringify(body)
  const headers = await signRequest('POST', url, bodyStr, config, 'bedrock')

  // On a redirect to another host fetch() would send the tokens along
  const response = await fetch(url, { method: 'POST', redirect: 'manual', headers, body: bodyStr })
  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Bedrock API error: ${response.status} ${error}`)
  }

  return parseBedrockResponse(item, model, await response.json())
}

/**
 * Process a Bedrock item via Cloudflare AI Gateway.
 *
 * The gateway passes our AWS signature on, so it must be for Amazon's URL and not for the
 * gateway's. Both have the model id in the form of Cloudflare's example, with a plain `:`.
 * @see https://developers.cloudflare.com/ai-gateway/usage/providers/bedrock/
 */
async function processBedrockItemViaGateway(
  item: BatchItem,
  config: BedrockConfig,
  model: string
): Promise<BatchResult> {
  checkGatewayToken(config.gatewayToken)
  const path = `${encodeURIComponent(model).replace(/%3A/g, ':')}/${operationOf(model)}`
  const amazonUrl = `https://bedrock-runtime.${config.region}.amazonaws.com/model/${path}`
  const base = `${config.gatewayUrl}/aws-bedrock/bedrock-runtime/${config.region}/model`
  const url = `${base}/${path}`
  checkAddress(base, url)

  const body = buildBedrockRequestBody(item, model)
  const bodyStr = JSON.stringify(body)

  if (!config.accessKeyId || !config.secretAccessKey) {
    throw new Error(
      'Bedrock via AI Gateway still requires AWS credentials for SigV4 signing. ' +
        'Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY.'
    )
  }

  const headers = await signRequest('POST', amazonUrl, bodyStr, config, 'bedrock')
  headers.set('cf-aig-authorization', `Bearer ${config.gatewayToken}`)

  // On a redirect to another host fetch() would send the tokens along
  const response = await fetch(url, { method: 'POST', redirect: 'manual', headers, body: bodyStr })
  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Bedrock via Gateway error: ${response.status} ${error}`)
  }

  return parseBedrockResponse(item, model, await response.json())
}

/** The prompt in the form of Llama 3, for a system prompt before it */
const llamaPrompt = (system: string, prompt: string): string =>
  [
    '<|begin_of_text|><|start_header_id|>system<|end_header_id|>',
    `${system}<|eot_id|><|start_header_id|>user<|end_header_id|>`,
    `${prompt}<|eot_id|><|start_header_id|>assistant<|end_header_id|>`,
    '',
  ].join('\n\n')

/**
 * How to ask a model: with InvokeModel in the form of its family, or with Converse, which has one form for
 * all models that take messages. An ARN can hide the family, and Converse is right for Claude too.
 */
type Form = 'claude' | 'nova' | 'titan' | 'llama' | 'mistral text' | 'converse'

function formOf(model: string): Form {
  // Before the other families, because an id can have the names of two
  if (model.includes('anthropic')) return 'claude'
  if (model.includes('amazon.nova')) return 'nova'
  if (model.includes('amazon.titan')) return 'titan'
  if (model.includes('meta')) return 'llama'
  // The only models of Mistral that AWS documents for a prompt as text.
  // @see https://docs.aws.amazon.com/bedrock/latest/userguide/model-parameters-mistral-text-completion.html
  const isText = /mistral\.(mistral-7b|mixtral-8x7b|mistral-large-2402|mistral-small-2402)/.test(
    model
  )
  return isText ? 'mistral text' : 'converse'
}

/** The operation for this model, at the end of the URL */
const operationOf = (model: string) => (formOf(model) === 'converse' ? 'converse' : 'invoke')

/** The lowest temperature that Nova takes */
const LEAST_OF_NOVA = 0.00001

/**
 * The limit of output tokens to send. Some models refuse a higher one than their own. A single call takes the
 * whole limit from the quota of tokens per minute until it ends, so only a batch job gets that of the model.
 * @see https://docs.aws.amazon.com/bedrock/latest/userguide/quotas-token-burndown.html
 */
function outputLimit(item: BatchItem, model: string, isJob = false): number {
  const standard = isJob ? claudeOutputTokens(model) : DEFAULT_OUTPUT_TOKENS
  const limit = item.options?.maxTokens || standard
  if (formOf(model) === 'llama') return Math.min(limit, 2048)
  return model.includes('titan-text-premier') ? Math.min(limit, 3072) : limit
}

/**
 * Build the body for the model. Titan and the text completion of Mistral have
 * no place for a system prompt, so it goes in front of the prompt.
 * @see https://docs.aws.amazon.com/bedrock/latest/userguide/model-parameters.html
 */
function buildBedrockRequestBody(
  item: BatchItem,
  model: string,
  isJob = false
): Record<string, unknown> {
  const prompt = promptWithSchema(item)
  const { system, temperature } = item.options ?? {}
  const maxTokens = outputLimit(item, model, isJob)
  const together = system ? `${system}\n\n${prompt}` : prompt

  switch (formOf(model)) {
    case 'claude':
      return {
        anthropic_version: 'bedrock-2023-05-31',
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: prompt }],
        ...(system !== undefined && { system }),
        ...(temperature !== undefined && { temperature }),
      }
    // @see https://docs.aws.amazon.com/nova/latest/userguide/complete-request-schema.html
    case 'nova':
      return {
        // The examples of AWS have this for the first version only
        ...(!model.includes('nova-2') && { schemaVersion: 'messages-v1' }),
        messages: [{ role: 'user', content: [{ text: prompt }] }],
        ...(system && { system: [{ text: system }] }),
        inferenceConfig: {
          maxTokens,
          ...(temperature !== undefined && { temperature: Math.max(temperature, LEAST_OF_NOVA) }),
        },
      }
    case 'titan':
      return {
        inputText: together,
        textGenerationConfig: { maxTokenCount: maxTokens, temperature: temperature ?? 0.7 },
      }
    case 'llama':
      return {
        prompt: system ? llamaPrompt(system, prompt) : prompt,
        max_gen_len: maxTokens,
        temperature: temperature ?? 0.7,
      }
    case 'mistral text':
      return {
        prompt: `<s>[INST] ${together} [/INST]`,
        max_tokens: maxTokens,
        temperature: temperature ?? 0.7,
      }
    // @see https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html
    case 'converse':
      return {
        messages: [{ role: 'user', content: [{ text: prompt }] }],
        ...(system && { system: [{ text: system }] }),
        inferenceConfig: { maxTokens, ...(temperature !== undefined && { temperature }) },
      }
  }
}

/** Parse a Bedrock invoke response across model families. */
function parseBedrockResponse(item: BatchItem, model: string, raw: unknown): BatchResult {
  const data = raw as {
    content?: AnswerPart[]
    usage?: {
      input_tokens: number
      output_tokens: number
      inputTokens?: number
      outputTokens?: number
    }
    /** Nova and Converse */
    output?: { message?: { content?: AnswerPart[] } }
    stopReason?: string
    results?: Array<{ outputText: string; tokenCount: number; completionReason?: string }>
    stop_reason?: string
    outputs?: Array<{ text: string; stop_reason?: string }>
    choices?: Array<{
      message?: { content?: string | AnswerPart[] | null }
      stop_reason?: string
      finish_reason?: string
    }>
    generation?: string
    generation_token_count?: number
    prompt_token_count?: number
    /**
     * `INTERVENED` if a guardrail blocked the prompt or the answer. AWS does not say whether masked values
     * give this too, so only the trace can tell.
     */
    'amazon-bedrock-guardrailAction'?: string
  }

  let content: string | null | undefined
  let usage: { promptTokens: number; completionTokens: number; totalTokens: number } | undefined

  if (data.content) {
    content = joinedText(data.content)
    usage = usageOf(data.usage?.input_tokens, data.usage?.output_tokens).usage
  } else if (data.output) {
    content = joinedText(data.output.message?.content)
    usage = usageOf(data.usage?.inputTokens, data.usage?.outputTokens).usage
  } else if (data.results?.[0]) {
    content = data.results[0].outputText
    usage = {
      promptTokens: 0,
      completionTokens: data.results[0].tokenCount || 0,
      totalTokens: data.results[0].tokenCount || 0,
    }
  } else if (data.outputs?.[0]) {
    // Mistral, which reports no usage
    content = data.outputs[0].text
  } else if (data.choices?.[0]) {
    // Newer models of Mistral
    content = joinedText(data.choices[0].message?.content)
  } else if (data.generation !== undefined) {
    content = data.generation
    if (data.generation_token_count !== undefined) {
      usage = {
        promptTokens: data.prompt_token_count || 0,
        completionTokens: data.generation_token_count,
        totalTokens: (data.prompt_token_count || 0) + data.generation_token_count,
      }
    }
  }

  const { isOnlyMasked } = sentEnd(raw)
  const isBlocked = data['amazon-bedrock-guardrailAction'] === 'INTERVENED' && !isOnlyMasked
  const stopReason =
    (isBlocked ? 'guardrail_intervened' : undefined) ??
    data.stop_reason ??
    data.stopReason ??
    data.outputs?.[0]?.stop_reason ??
    data.choices?.[0]?.stop_reason ??
    data.choices?.[0]?.finish_reason ??
    data.results?.[0]?.completionReason
  const isThere = !!(
    data.content ??
    data.output?.message ??
    data.results?.[0] ??
    data.outputs?.[0] ??
    data.choices?.[0]?.message
  )
  return checkAnswer(
    {
      id: item.id,
      customId: item.id,
      status: 'completed',
      result: tryParseJson(textOf(content, isThere, stopReason), !!item.schema),
      ...(usage && { usage }),
    },
    stopReason,
    {
      maxTokens: outputLimit(item, model),
      hasSchema: !!item.schema,
      isOnlyMasked,
    }
  )
}

// ============================================================================
// True S3-based batch inference (separate from the BatchProvider adapter)
// ============================================================================

/** Encode an object key for a URL as AWS does: everything but `/` and the unreserved characters. */
function encodeS3Key(key: string): string {
  return encodeURIComponent(key)
    .replace(/%2F/g, '/')
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

/**
 * Create and submit a true Bedrock batch inference job.
 * Requires S3 bucket access and proper IAM setup.
 */
export async function createBedrockBatchJob(
  items: BatchItem[],
  model: string,
  options: {
    jobName: string
    s3InputPrefix?: string
    s3OutputPrefix?: string
    roleArn: string
  }
): Promise<{ jobArn: string }> {
  checkModelName(model)
  const config = getConfig()

  const jsonlLines = items.map((item) => {
    const request: BedrockBatchRequest = {
      recordId: item.id,
      modelInput: buildBedrockRequestBody(item, model, true),
    }
    return JSON.stringify(request)
  })

  const inputKey = `${options.s3InputPrefix || 'bedrock-batch/input'}/${options.jobName}.jsonl`
  const outputPrefix = `${options.s3OutputPrefix || 'bedrock-batch/output'}/${options.jobName}/`
  // A URL drops these parts, so the upload would go to another key than the job reads
  if (`${inputKey}/${outputPrefix}`.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error(
      'The job name and the S3 prefixes of a Bedrock batch cannot have `.` or `..` parts'
    )
  }

  const s3Url = `https://${config.bucket}.s3.${config.region}.amazonaws.com/${encodeS3Key(
    inputKey
  )}`
  const content = jsonlLines.join('\n')

  // A redirect cannot work: the signature is for this region, and fetch() would send the
  // session token along
  const s3Response = await fetch(s3Url, {
    method: 'PUT',
    redirect: 'manual',
    headers: await signRequest('PUT', s3Url, content, config, 's3'),
    body: content,
  })

  if (s3Response.status >= 300 && s3Response.status < 400) {
    const location = s3Response.headers.get('location')
    const region =
      s3Response.headers.get('x-amz-bucket-region') ??
      (location ? new URL(location, s3Url).host : 'another region')
    throw new Error(
      `Failed to upload to S3: ${s3Response.status}. S3 redirects from the region ${config.region} to ${region} for the bucket ${config.bucket}. Set \`region\` or AWS_REGION to the region of the bucket. If the bucket is new and the region is right, try again later.`
    )
  }
  if (!s3Response.ok) {
    throw new Error(`Failed to upload to S3: ${s3Response.status}`)
  }

  const jobUrl = `https://bedrock.${config.region}.amazonaws.com/model-invocation-job`
  const jobBody = JSON.stringify({
    jobName: options.jobName,
    modelId: model,
    ...(formOf(model) === 'converse' && { modelInvocationType: 'Converse' }),
    roleArn: options.roleArn,
    inputDataConfig: {
      s3InputDataConfig: { s3Uri: `s3://${config.bucket}/${inputKey}` },
    },
    outputDataConfig: {
      s3OutputDataConfig: { s3Uri: `s3://${config.bucket}/${outputPrefix}` },
    },
  })

  // On a redirect to another host fetch() would send the session token along
  const jobResponse = await fetch(jobUrl, {
    method: 'POST',
    redirect: 'manual',
    headers: await signRequest('POST', jobUrl, jobBody, config, 'bedrock'),
    body: jobBody,
  })

  if (!jobResponse.ok) {
    const error = await jobResponse.text()
    throw new Error(`Failed to create Bedrock batch job: ${jobResponse.status} ${error}`)
  }

  const jobData = (await jobResponse.json()) as { jobArn: string }
  return jobData
}

// ============================================================================
// Bedrock flex adapter (FlexAdapter port)
// ============================================================================

const bedrockFlexAdapter: FlexAdapter = {
  async submitFlex(items: BatchItem[], options: { model?: string }): Promise<BatchResult[]> {
    const config = getConfig()
    const model = modelOf(options, DEFAULT_BATCH_MODELS.bedrock)
    return processConcurrently(items, (item) => processBedrockItem(item, config, model), {
      concurrency: 8,
      delayBetweenWaves: 500,
    })
  },
}

// ============================================================================
// Register adapters
// ============================================================================

registerBatchAdapter('bedrock', bedrockAdapter)
registerFlexAdapter('bedrock', bedrockFlexAdapter)

export { bedrockAdapter, bedrockFlexAdapter }
