/**
 * Unified AI Provider Registry
 *
 * Centralizes access to multiple AI providers via simple string identifiers.
 *
 * Smart routing:
 * - openai/* models → OpenAI SDK (via gateway)
 * - anthropic/* models → Anthropic SDK (via gateway)
 * - google/* models → Google AI SDK (via gateway)
 * - All other models → OpenRouter (via gateway)
 *
 * Supports simple aliases: 'opus' → anthropic/claude-opus-4.5
 *
 * @packageDocumentation
 */

import { errorText } from './error-text.js'
import {
  createProviderRegistry,
  LoadAPIKeyError,
  wrapLanguageModel,
  type ProviderRegistryProvider,
  type LanguageModel,
  type EmbeddingModel,
} from 'ai'
import { openRouterUsage } from './openrouter-usage.js'

/**
 * Available provider IDs
 */
export type ProviderId = 'openai' | 'anthropic' | 'google' | 'openrouter' | 'cloudflare' | 'bedrock'

/**
 * Providers that get direct SDK access (not via openrouter)
 * These support special capabilities like MCP, structured outputs, etc.
 * Re-exported from language-models for consistency.
 */
export { DIRECT_PROVIDERS, type DirectProvider } from 'language-models'

/**
 * Provider configuration options
 */
export interface ProviderConfig {
  /** Cloudflare AI Gateway URL (e.g., https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_name}) */
  gatewayUrl?: string | undefined
  /** AI Gateway auth token */
  gatewayToken?: string | undefined

  /** Use llm.do WebSocket transport instead of HTTP (persistent connection) */
  useWebSocket?: boolean | undefined
  /** llm.do WebSocket URL (default: wss://llm.do/ws) */
  llmUrl?: string | undefined

  /** OpenAI API key (fallback if no gateway) */
  openaiApiKey?: string | undefined
  /** Anthropic API key (fallback if no gateway) */
  anthropicApiKey?: string | undefined
  /** Google AI API key (fallback if no gateway) */
  googleApiKey?: string | undefined
  /** OpenRouter API key (fallback if no gateway) */
  openrouterApiKey?: string | undefined
  /** Cloudflare Account ID */
  cloudflareAccountId?: string | undefined
  /** Cloudflare API Token (fallback if no gateway) */
  cloudflareApiToken?: string | undefined

  /**
   * Custom base URLs (overrides gateway).
   * An address on another host than the gateway gets the provider's own key, never the gateway token.
   */
  baseUrls?: Partial<Record<ProviderId, string>> | undefined
}

/**
 * Cloudflare AI Gateway provider endpoint mapping
 */
const GATEWAY_PROVIDER_PATHS: Record<ProviderId, string> = {
  openai: 'openai',
  anthropic: 'anthropic',
  google: 'google-ai-studio',
  openrouter: 'openrouter',
  cloudflare: 'workers-ai',
  bedrock: 'aws-bedrock',
}

/**
 * Get provider configuration from environment variables
 */
function getEnvConfig(): ProviderConfig {
  if (typeof process === 'undefined') return {}

  return {
    // Cloudflare AI Gateway
    gatewayUrl: process.env['AI_GATEWAY_URL'],
    gatewayToken: process.env['AI_GATEWAY_TOKEN'] || process.env['DO_TOKEN'],

    // llm.do WebSocket transport
    useWebSocket:
      process.env['LLM_WEBSOCKET'] === 'true' || process.env['USE_LLM_WEBSOCKET'] === 'true',
    llmUrl: process.env['LLM_URL'],

    // Individual provider keys (fallbacks)
    openaiApiKey: process.env['OPENAI_API_KEY'],
    anthropicApiKey: process.env['ANTHROPIC_API_KEY'],
    googleApiKey: process.env['GOOGLE_GENERATIVE_AI_API_KEY'] || process.env['GOOGLE_AI_API_KEY'],
    openrouterApiKey: process.env['OPENROUTER_API_KEY'],
    cloudflareAccountId: process.env['CLOUDFLARE_ACCOUNT_ID'],
    cloudflareApiToken: process.env['CLOUDFLARE_API_TOKEN'],
  }
}

/**
 * Get the base URL for a provider, using Cloudflare AI Gateway if configured
 */
function getBaseUrl(
  providerId: ProviderId,
  config: ProviderConfig,
  defaultUrl?: string
): string | undefined {
  // Custom URL takes priority
  if (config.baseUrls?.[providerId]) {
    return config.baseUrls[providerId]
  }

  // Use Cloudflare AI Gateway if configured
  if (config.gatewayUrl) {
    const gatewayPath = GATEWAY_PROVIDER_PATHS[providerId]
    return `${config.gatewayUrl}/${gatewayPath}`
  }

  return defaultUrl
}

/** One connection for each llm.do address and token, shared by the providers and registries */
const llmFetches = new Map<string, typeof fetch>()

/**
 * Create a custom fetch that handles gateway authentication
 * Supports both HTTP (Cloudflare AI Gateway) and WebSocket (llm.do) transports
 */
function createGatewayFetch(
  providerId: ProviderId,
  config: ProviderConfig
): typeof fetch | undefined {
  // Use llm.do WebSocket transport if enabled
  if (usesWebSocket(config)) {
    const url = config.llmUrl ?? 'wss://llm.do/ws'
    const token = config.gatewayToken!
    const connection = JSON.stringify([url, token])
    // Return a lazy-initializing fetch that creates the WebSocket connection on first use
    return async (input, init) => {
      // Imported here to avoid a circular import
      const { createLLMFetch } = await import('./llm.do.js')
      let llmFetch = llmFetches.get(connection)
      if (!llmFetch) {
        llmFetch = createLLMFetch({ url, token })
        llmFetches.set(connection, llmFetch)
      }
      return llmFetch(input, init)
    }
  }

  // Use HTTP gateway
  if (!usesGatewaySecrets(providerId, config)) {
    return undefined
  }

  return async (url, init) => {
    const headers = new Headers(init?.headers)
    // Remove SDK's API key headers - gateway will inject from its secrets
    headers.delete('x-api-key')
    headers.delete('authorization')
    headers.delete('x-goog-api-key')
    // Add gateway authentication
    headers.set('cf-aig-authorization', `Bearer ${config.gatewayToken}`)
    return fetch(url, { ...init, headers })
  }
}

/** Check if requests go over the WebSocket of llm.do */
function usesWebSocket(config: ProviderConfig): boolean {
  return !!(config.useWebSocket && config.gatewayToken)
}

/**
 * Check if the gateway supplies the provider's key (token configured).
 * Not for a custom base URL on another host: that host must not get the gateway token.
 */
function usesGatewaySecrets(providerId: ProviderId, config: ProviderConfig): boolean {
  if (!config.gatewayUrl || !config.gatewayToken) return false
  const customUrl = config.baseUrls?.[providerId]
  return !customUrl || usesWebSocket(config) || sameOrigin(customUrl, config.gatewayUrl)
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin
  } catch {
    return false
  }
}

/** Placeholder for a key that the gateway supplies - gatewayFetch strips it */
const GATEWAY_KEY = 'gateway'

/**
 * Get API key - when using gateway secrets, use a placeholder.
 *
 * Without a key the result is undefined, and the SDK then loads the variable of
 * its own provider. So use this only with the SDK of the provider itself.
 */
function getApiKey(
  providerId: ProviderId,
  config: ProviderConfig,
  providerApiKey?: string
): string | undefined {
  return usesGatewaySecrets(providerId, config) ? GATEWAY_KEY : providerApiKey
}

/**
 * Build provider options, only including defined values
 */
function buildProviderOptions(
  apiKey: string | undefined,
  baseURL: string | undefined,
  customFetch: typeof fetch | undefined
): { apiKey?: string; baseURL?: string; fetch?: typeof fetch } {
  const options: { apiKey?: string; baseURL?: string; fetch?: typeof fetch } = {}
  if (apiKey !== undefined) options.apiKey = apiKey
  if (baseURL !== undefined) options.baseURL = baseURL
  if (customFetch !== undefined) options.fetch = customFetch
  return options
}

/**
 * Create OpenAI provider
 */
async function createOpenAIProvider(config: ProviderConfig): Promise<unknown> {
  const { createOpenAI } = await import('@ai-sdk/openai')
  return createOpenAI(
    buildProviderOptions(
      getApiKey('openai', config, config.openaiApiKey),
      getBaseUrl('openai', config),
      createGatewayFetch('openai', config)
    )
  )
}

/**
 * Create Anthropic provider
 */
async function createAnthropicProvider(config: ProviderConfig): Promise<unknown> {
  const { createAnthropic } = await import('@ai-sdk/anthropic')
  return createAnthropic(
    buildProviderOptions(
      getApiKey('anthropic', config, config.anthropicApiKey),
      getBaseUrl('anthropic', config),
      createGatewayFetch('anthropic', config)
    )
  )
}

/**
 * Create Google AI provider
 */
async function createGoogleProvider(config: ProviderConfig): Promise<unknown> {
  const { createGoogleGenerativeAI } = await import('@ai-sdk/google')
  return createGoogleGenerativeAI(
    buildProviderOptions(
      getApiKey('google', config, config.googleApiKey),
      getBaseUrl('google', config),
      createGatewayFetch('google', config)
    )
  )
}

/** Stands in for `fetch` when there is no OpenRouter key, so no request goes out */
const withoutOpenRouterKey: typeof fetch = async () => {
  throw new LoadAPIKeyError({
    message:
      'OpenRouter API key is missing. Set the OPENROUTER_API_KEY environment variable or `openrouterApiKey`, or use an AI Gateway with AI_GATEWAY_URL and AI_GATEWAY_TOKEN. Models without a direct provider go to OpenRouter, and it does not get the key of another provider.',
  })
}

/**
 * Create OpenRouter provider (OpenAI-compatible)
 *
 * It uses the OpenAI SDK, which loads OPENAI_API_KEY when it gets no key. So this
 * always passes one, or the OpenAI key goes to OpenRouter.
 */
async function createOpenRouterProvider(config: ProviderConfig): Promise<unknown> {
  const { createOpenAI } = await import('@ai-sdk/openai')
  const apiKey =
    getApiKey('openrouter', config, config.openrouterApiKey || getEnvConfig().openrouterApiKey) ||
    (usesWebSocket(config) ? GATEWAY_KEY : undefined)
  const provider = createOpenAI(
    buildProviderOptions(
      apiKey || 'missing',
      getBaseUrl('openrouter', config, 'https://openrouter.ai/api/v1'),
      apiKey ? createGatewayFetch('openrouter', config) : withoutOpenRouterKey
    )
  )
  return {
    ...provider,
    languageModel: (id: string) =>
      wrapLanguageModel({ model: provider.languageModel(id), middleware: openRouterUsage }),
  }
}

/**
 * Create Amazon Bedrock provider
 * Supports two authentication modes:
 * 1. Bearer token (AWS_BEARER_TOKEN_BEDROCK) - simpler, recommended, bypasses gateway
 * 2. SigV4 signing (AWS_ACCESS_KEY_ID/SECRET) - standard AWS auth, can use gateway
 */
async function createBedrockProvider(config: ProviderConfig): Promise<unknown> {
  const { createAmazonBedrock } = await import('@ai-sdk/amazon-bedrock')

  const bearerToken = process.env['AWS_BEARER_TOKEN_BEDROCK']
  const region = process.env['AWS_REGION'] || 'us-east-1'

  // When using bearer token, go directly to AWS (skip gateway)
  // Gateway doesn't support bearer token auth for Bedrock
  if (bearerToken) {
    return createAmazonBedrock({
      region,
      apiKey: bearerToken,
    })
  }

  // For SigV4 auth, can optionally route through gateway
  const baseURL = getBaseUrl('bedrock', config)
  return createAmazonBedrock({
    ...(baseURL && { baseURL }),
    region,
  })
}

/**
 * Create Cloudflare Workers AI provider
 */
async function createCloudflareProvider(config: ProviderConfig): Promise<unknown> {
  const { cloudflare, cloudflareLanguageModel } = await import('./providers/cloudflare.js')

  const cloudflareConfig = {
    accountId: config.cloudflareAccountId,
    apiToken: getApiKey('cloudflare', config, config.cloudflareApiToken),
    gateway: process.env['CLOUDFLARE_AI_GATEWAY'],
  }

  return {
    languageModel: async (modelId: string) => {
      return cloudflareLanguageModel(modelId, cloudflareConfig)
    },
    textEmbeddingModel: (modelId: string) => {
      return cloudflare.embedding(modelId, {
        ...cloudflareConfig,
        baseUrl: getBaseUrl('cloudflare', config),
      })
    },
  } as unknown
}

/**
 * Provider factories map
 */
const providerFactories: Record<ProviderId, (config: ProviderConfig) => Promise<unknown>> = {
  openai: createOpenAIProvider,
  anthropic: createAnthropicProvider,
  google: createGoogleProvider,
  openrouter: createOpenRouterProvider,
  cloudflare: createCloudflareProvider,
  bedrock: createBedrockProvider,
}

/**
 * Create a unified provider registry with all configured providers
 *
 * @example
 * ```ts
 * import { createRegistry } from 'ai-providers'
 * import { generateText, embed } from 'ai'
 *
 * // With Cloudflare AI Gateway (recommended)
 * // Set AI_GATEWAY_URL and AI_GATEWAY_TOKEN env vars
 *
 * const registry = await createRegistry()
 *
 * // Use any provider with simple string IDs
 * const { text } = await generateText({
 *   model: registry.languageModel('openai:gpt-4o'),
 *   prompt: 'Hello!'
 * })
 *
 * const { text: claude } = await generateText({
 *   model: registry.languageModel('anthropic:claude-3-5-sonnet-latest'),
 *   prompt: 'Hello!'
 * })
 *
 * const { embedding } = await embed({
 *   model: registry.textEmbeddingModel('cloudflare:@cf/baai/bge-m3'),
 *   value: 'Hello!'
 * })
 * ```
 */
export async function createRegistry(
  config: ProviderConfig = {},
  options: { providers?: ProviderId[] } = {}
): Promise<ProviderRegistryProvider> {
  const mergedConfig = { ...getEnvConfig(), ...config }
  const providerIds =
    options.providers ||
    (['openai', 'anthropic', 'google', 'openrouter', 'cloudflare', 'bedrock'] as ProviderId[])

  const providers: Record<string, unknown> = {}

  // Load providers in parallel
  await Promise.all(
    providerIds.map(async (id) => {
      try {
        providers[id] = await providerFactories[id](mergedConfig)
      } catch (error) {
        // Provider SDK not installed - skip silently
        if (process.env['DEBUG']) {
          console.warn(`Provider ${id} not available: ${errorText(error)}`)
        }
      }
    })
  )

  return createProviderRegistry(providers as Record<string, any>)
}

// Default registry management
let defaultRegistry: ProviderRegistryProvider | null = null
let defaultRegistryPromise: Promise<ProviderRegistryProvider> | null = null

/**
 * Get or create the default provider registry
 */
export async function getRegistry(): Promise<ProviderRegistryProvider> {
  if (defaultRegistry) return defaultRegistry

  if (!defaultRegistryPromise) {
    defaultRegistryPromise = createRegistry().then((registry) => {
      defaultRegistry = registry
      return registry
    })
  }

  return defaultRegistryPromise
}

/**
 * Configure the default registry with custom settings
 */
export async function configureRegistry(config: ProviderConfig): Promise<void> {
  defaultRegistry = await createRegistry(config)
  defaultRegistryPromise = null
}

/**
 * Get a language model with smart routing
 *
 * Resolves aliases and routes to the appropriate provider:
 * - openai/* → OpenAI SDK (via gateway) when provider_model_id is available
 * - anthropic/* → Anthropic SDK (via gateway) when provider_model_id is available
 * - google/* → Google AI SDK (via gateway) when provider_model_id is available
 * - All others → OpenRouter (via gateway)
 *
 * Direct routing to native SDKs enables provider-specific features like:
 * - Anthropic: MCP (Model Context Protocol), extended thinking
 * - OpenAI: Function calling, JSON mode, vision
 * - Google: Grounding, code execution
 *
 * @example
 * ```ts
 * import { model } from 'ai-providers'
 *
 * // Simple aliases
 * const opus = await model('opus')           // → anthropic:claude-opus-4-5-20251101
 * const gpt = await model('gpt-4o')          // → openai:gpt-4o
 * const llama = await model('llama-70b')     // → openrouter:meta-llama/llama-3.3-70b-instruct
 *
 * // Full IDs also work
 * const claude = await model('anthropic/claude-sonnet-4.5')
 * const mistral = await model('mistralai/mistral-large-2411')
 * ```
 */
export async function model(id: string): Promise<LanguageModel> {
  const registry = await getRegistry()

  // Check for direct provider:model format (e.g., bedrock:us.anthropic.claude-*)
  // This bypasses language-models resolution and routes directly to the provider
  const colonIndex = id.indexOf(':')
  if (colonIndex > 0) {
    const provider = id.substring(0, colonIndex)
    const modelId = id.substring(colonIndex + 1)
    // Known providers that support direct routing
    if (['bedrock', 'openai', 'anthropic', 'google', 'openrouter'].includes(provider)) {
      return registry.languageModel(id as `${string}:${string}`)
    }
    // Cloudflare needs async resolution
    if (provider === 'cloudflare') {
      const { cloudflareLanguageModel } = await import('./providers/cloudflare.js')
      return cloudflareLanguageModel(modelId)
    }
  }

  // Try to resolve with provider routing info
  try {
    const { resolveWithProvider, DIRECT_PROVIDERS } = await import('language-models')
    const resolved = resolveWithProvider(id)

    // Extract expected provider from the model ID (e.g., 'anthropic' from 'anthropic/claude-sonnet-4.5')
    const slashIndex = resolved.id.indexOf('/')
    const expectedProvider = slashIndex > 0 ? resolved.id.substring(0, slashIndex) : null

    // Use direct routing if:
    // 1. Provider supports direct SDK access (openai, anthropic, google)
    // 2. We have the provider's native model ID
    // 3. The data's provider matches the expected provider from the model ID
    //    (OpenRouter may return different top providers like google-vertex for anthropic models)
    const dataProvider = resolved.model?.provider
    const providerMatches = expectedProvider && dataProvider === expectedProvider

    if (
      resolved.supportsDirectRouting &&
      resolved.providerModelId &&
      providerMatches &&
      (DIRECT_PROVIDERS as readonly string[]).includes(expectedProvider)
    ) {
      // Route directly to provider SDK with native model ID
      const modelSpec = `${expectedProvider}:${resolved.providerModelId}` as `${string}:${string}`
      return registry.languageModel(modelSpec)
    }

    // Fall back to OpenRouter for all other models
    return registry.languageModel(`openrouter:${resolved.id}`)
  } catch {
    // language-models not available, route through OpenRouter as-is
    return registry.languageModel(`openrouter:${id}`)
  }
}

/**
 * Shorthand to get an embedding model from the default registry
 *
 * @example
 * ```ts
 * import { embeddingModel } from 'ai-providers'
 *
 * const openaiEmbed = await embeddingModel('openai:text-embedding-3-small')
 * const cfEmbed = await embeddingModel('cloudflare:@cf/baai/bge-m3')
 * ```
 */
export async function embeddingModel(id: string): Promise<EmbeddingModel<string>> {
  const registry = await getRegistry()
  return registry.textEmbeddingModel(id as `${string}:${string}`)
}
