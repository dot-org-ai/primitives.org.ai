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
import { BLANK_TOKEN, firstKey, firstToken, isBlankToken, NO_KEY_HINT } from './keys.js'
import {
  createProviderRegistry,
  LoadAPIKeyError,
  wrapLanguageModel,
  type ProviderRegistryProvider,
  type LanguageModel,
  type EmbeddingModel,
} from 'ai'
import {
  checkAddress,
  checkModelName,
  cloudflareGateway,
  isCloudflareGateway,
  isOfSameGateway,
} from 'language-models/addresses'
import { workersAIName } from 'language-models/workers-ai'
import { openRouterUsage } from './openrouter-usage.js'
import { fetchUnder, sameHostFetch } from './same-host-fetch.js'
import { wholeUsage } from './whole-usage.js'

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
   * So does a gateway of another account at gateway.ai.cloudflare.com.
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

/** The settings that hold the key of a provider */
const KEY_SETTINGS = {
  openai: 'openaiApiKey',
  anthropic: 'anthropicApiKey',
  google: 'googleApiKey',
  openrouter: 'openrouterApiKey',
  cloudflare: 'cloudflareApiToken',
} as const
type KeyedProvider = keyof typeof KEY_SETTINGS

/** The variables with which the SDKs themselves send the calls to another address */
const BASE_URL_VARIABLES: Partial<Record<ProviderId, string>> = {
  openai: 'OPENAI_BASE_URL',
  anthropic: 'ANTHROPIC_BASE_URL',
}

/** The addresses of the SDKs themselves */
const SDK_URLS: Partial<Record<ProviderId, string>> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
  openrouter: 'https://openrouter.ai/api/v1',
}

/**
 * Get provider configuration from environment variables
 */
function getEnvConfig(): ProviderConfig {
  if (typeof process === 'undefined') return {}

  return {
    // Cloudflare AI Gateway
    gatewayUrl: process.env['AI_GATEWAY_URL'],
    gatewayToken: firstToken(process.env['AI_GATEWAY_TOKEN'], process.env['DO_TOKEN']),

    // llm.do WebSocket transport
    useWebSocket:
      process.env['LLM_WEBSOCKET'] === 'true' || process.env['USE_LLM_WEBSOCKET'] === 'true',
    llmUrl: process.env['LLM_URL'],

    // Individual provider keys (fallbacks)
    openaiApiKey: process.env['OPENAI_API_KEY'],
    anthropicApiKey: process.env['ANTHROPIC_API_KEY'],
    googleApiKey: firstKey(
      process.env['GOOGLE_GENERATIVE_AI_API_KEY'],
      process.env['GOOGLE_AI_API_KEY']
    ),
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

/** The fetch of a provider, which attaches its keys only under the base address of the provider */
function createGatewayFetch(providerId: ProviderId, config: ProviderConfig): typeof fetch {
  const variable = typeof process !== 'undefined' && BASE_URL_VARIABLES[providerId]
  const sdkUrl = (variable && process.env[variable]) || SDK_URLS[providerId]
  return fetchUnder(getBaseUrl(providerId, config, sdkUrl)!, createAuthFetch(providerId, config))
}

/**
 * Create a custom fetch that handles gateway authentication
 * Supports both HTTP (Cloudflare AI Gateway) and WebSocket (llm.do) transports
 */
function createAuthFetch(providerId: ProviderId, config: ProviderConfig): typeof fetch {
  if (
    isBlankToken(config.gatewayToken) &&
    (usesWebSocket(config) || usesGatewaySecrets(providerId, config))
  ) {
    return withoutKey(BLANK_TOKEN)
  }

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
    return sameHostFetch
  }

  return async (url, init) => {
    const headers = new Headers(init?.headers)
    // Remove SDK's API key headers - gateway will inject from its secrets
    headers.delete('x-api-key')
    headers.delete('authorization')
    headers.delete('x-goog-api-key')
    // Add gateway authentication
    headers.set('cf-aig-authorization', `Bearer ${config.gatewayToken}`)
    return sameHostFetch(url, { ...init, headers })
  }
}

/** Check if requests go over the WebSocket of llm.do */
function usesWebSocket(config: ProviderConfig): boolean {
  return !!(config.useWebSocket && config.gatewayToken)
}

/**
 * Check if the gateway supplies the provider's key (token configured).
 * Not for a custom base URL of another host or account, which must not get the gateway token.
 */
function usesGatewaySecrets(providerId: ProviderId, config: ProviderConfig): boolean {
  if (!config.gatewayUrl || !config.gatewayToken) return false
  const customUrl = config.baseUrls?.[providerId]
  return !customUrl || usesWebSocket(config) || isOfSameGateway(customUrl, config.gatewayUrl)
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

/** Stands in for `fetch` when a key is missing or blank, so no request goes out */
function withoutKey(message: string): typeof fetch {
  return async () => {
    throw new LoadAPIKeyError({ message })
  }
}

/** The error for a key that is set, but blank. The SDKs name the variable if it is not set at all. */
const blankKey = (providerId: KeyedProvider, variable: string) =>
  withoutKey(
    `The API key in \`${KEY_SETTINGS[providerId]}\` or ${variable} is blank, so no request was sent. Set the key. ${NO_KEY_HINT}`
  )

/**
 * The key of a provider from the config, or else from the environment.
 *
 * A blank key in the config gives way to the environment only at the provider's own address.
 * Elsewhere it can mean that the server must not get the key.
 */
function keyFor(
  providerId: KeyedProvider,
  key: string | undefined,
  envKey: string | undefined,
  config: ProviderConfig
): string | undefined {
  const variable = typeof process !== 'undefined' && BASE_URL_VARIABLES[providerId]
  const isElsewhere =
    getBaseUrl(providerId, config, variable ? process.env[variable] : undefined) ||
    usesWebSocket(config)
  return isElsewhere && firstKey(key) === '' ? '' : firstKey(key, envKey)
}

/**
 * Build provider options, only including defined values
 */
function buildProviderOptions(
  apiKey: string | undefined,
  baseURL: string | undefined,
  customFetch: typeof fetch
): { apiKey?: string; baseURL?: string; fetch: typeof fetch } {
  return {
    fetch: customFetch,
    ...(apiKey !== undefined && { apiKey }),
    ...(baseURL !== undefined && { baseURL }),
  }
}

/** The options for the SDK of the provider itself */
function sdkOptions(
  providerId: KeyedProvider,
  config: ProviderConfig,
  providerApiKey: string | undefined,
  variable: string
) {
  const apiKey = getApiKey(providerId, config, providerApiKey)
  return buildProviderOptions(
    apiKey,
    getBaseUrl(providerId, config),
    apiKey === '' ? blankKey(providerId, variable) : createGatewayFetch(providerId, config)
  )
}

interface LanguageModels {
  languageModel(id: string): Parameters<typeof wrapLanguageModel>[0]['model']
}

/** The provider with the whole prompt in `usage.inputTokens`. See `wholeUsage`. */
function withWholeUsage<P extends LanguageModels>(provider: P, isCachePart: boolean): P {
  const middleware = wholeUsage(isCachePart)
  return {
    ...provider,
    languageModel: (id: string) =>
      wrapLanguageModel({ model: provider.languageModel(id), middleware }),
  }
}

/**
 * Create OpenAI provider
 */
async function createOpenAIProvider(config: ProviderConfig): Promise<unknown> {
  const { createOpenAI } = await import('@ai-sdk/openai')
  return withWholeUsage(
    createOpenAI(sdkOptions('openai', config, config.openaiApiKey, 'OPENAI_API_KEY')),
    true
  )
}

/**
 * Create Anthropic provider
 */
async function createAnthropicProvider(config: ProviderConfig): Promise<unknown> {
  const { createAnthropic } = await import('@ai-sdk/anthropic')
  return withWholeUsage(
    createAnthropic(sdkOptions('anthropic', config, config.anthropicApiKey, 'ANTHROPIC_API_KEY')),
    false
  )
}

/**
 * Create Google AI provider
 */
async function createGoogleProvider(config: ProviderConfig): Promise<unknown> {
  const { createGoogleGenerativeAI } = await import('@ai-sdk/google')
  return withWholeUsage(
    createGoogleGenerativeAI(
      sdkOptions('google', config, config.googleApiKey, 'GOOGLE_GENERATIVE_AI_API_KEY')
    ),
    true
  )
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
    getApiKey('openrouter', config, config.openrouterApiKey) ||
    (usesWebSocket(config) ? GATEWAY_KEY : undefined)
  const provider = createOpenAI(
    buildProviderOptions(
      apiKey || 'missing',
      getBaseUrl('openrouter', config, SDK_URLS.openrouter),
      apiKey
        ? createGatewayFetch('openrouter', config)
        : withoutKey(
            `OpenRouter API key is missing. Set the OPENROUTER_API_KEY environment variable or \`openrouterApiKey\`, or use an AI Gateway with AI_GATEWAY_URL and AI_GATEWAY_TOKEN. Models without a direct provider go to OpenRouter, and it does not get the key of another provider. ${NO_KEY_HINT}`
          )
    )
  )
  return {
    ...provider,
    languageModel: (id: string) =>
      wrapLanguageModel({
        model: provider.languageModel(id),
        middleware: [openRouterUsage, wholeUsage(true)],
      }),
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

  const bearerToken = process.env['AWS_BEARER_TOKEN_BEDROCK']?.trim()
  const region = process.env['AWS_REGION'] || 'us-east-1'
  const amazonUrl = `https://bedrock-runtime.${region}.amazonaws.com`

  // When using bearer token, go directly to AWS (skip gateway)
  // Gateway doesn't support bearer token auth for Bedrock
  if (bearerToken) {
    return withWholeUsage(
      createAmazonBedrock({ region, apiKey: bearerToken, fetch: fetchUnder(amazonUrl) }),
      false
    )
  }

  // For SigV4 auth, can optionally route through gateway
  const baseURL = getBaseUrl('bedrock', config)
  const blank = ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'].find(
    (name) => firstKey(process.env[name]) === ''
  )
  return withWholeUsage(
    createAmazonBedrock({
      fetch: blank
        ? withoutKey(`${blank} is blank, so no request was sent. Set the credentials of AWS.`)
        : fetchUnder(baseURL || amazonUrl),
      ...(baseURL && { baseURL }),
      region,
    }),
    false
  )
}

/**
 * Create Cloudflare Workers AI provider
 */
async function createCloudflareProvider(config: ProviderConfig): Promise<unknown> {
  const { cloudflare, cloudflareLanguageModel } = await import('./providers/cloudflare.js')

  // Always the token of Cloudflare: its API needs it, also behind a gateway with a token
  const cloudflareConfig = {
    accountId: config.cloudflareAccountId,
    apiToken: config.cloudflareApiToken,
    gateway: process.env['CLOUDFLARE_AI_GATEWAY'],
  }

  return {
    languageModel: async (modelId: string) => {
      // It goes through CLOUDFLARE_AI_GATEWAY, not `gatewayUrl`, whose token may be for another
      // host or account
      const gateway = cloudflareGateway(config.gatewayUrl)
      const isSameAccount = gateway && gateway.accountId === config.cloudflareAccountId
      return cloudflareLanguageModel(modelId, {
        ...cloudflareConfig,
        ...(isSameAccount && { gatewayToken: config.gatewayToken }),
      })
    },
    textEmbeddingModel: (modelId: string) => {
      // The gateway of another account must not get the token of this one
      if (
        isCloudflareGateway(config.gatewayUrl) &&
        cloudflareGateway(config.gatewayUrl)?.accountId !== config.cloudflareAccountId &&
        !config.baseUrls?.cloudflare
      ) {
        return cloudflare.embedding(modelId, cloudflareConfig)
      }

      // A custom base URL is the whole address, but the gateway needs the model in it
      const isGateway = config.gatewayUrl && !config.baseUrls?.cloudflare
      const baseUrl = getBaseUrl('cloudflare', config)
      const url = isGateway ? `${baseUrl}/${modelId}` : baseUrl
      if (baseUrl && url) checkAddress(baseUrl, url)
      return cloudflare.embedding(modelId, {
        ...cloudflareConfig,
        baseUrl: url,
        ...(usesGatewaySecrets('cloudflare', config) && { gatewayToken: config.gatewayToken }),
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

/** The others send the name only in the body, and a server of your own can have paths as names */
const NAME_IN_ADDRESS: readonly ProviderId[] = ['google', 'cloudflare', 'bedrock']

/** A provider that takes no name of a model with which a request could go to another address */
function withCheckedNames(provider: object): object {
  const checked: Record<string, unknown> = { ...provider }
  for (const kind of [
    'languageModel',
    'textEmbeddingModel',
    'imageModel',
    'transcriptionModel',
    'speechModel',
  ]) {
    const create = checked[kind]
    if (typeof create === 'function') {
      checked[kind] = (modelId: string) => create.call(provider, checkModelName(modelId))
    }
  }
  return checked
}

const ALL_PROVIDERS: readonly ProviderId[] = [
  'openai',
  'anthropic',
  'google',
  'openrouter',
  'cloudflare',
  'bedrock',
]

type RegistryModelKind =
  | 'languageModel'
  | 'textEmbeddingModel'
  | 'imageModel'
  | 'transcriptionModel'
  | 'speechModel'

const MODEL_KIND_METHODS: Record<RegistryModelKind, readonly string[]> = {
  languageModel: ['doGenerate', 'doStream'],
  textEmbeddingModel: ['doEmbed'],
  imageModel: ['doGenerate'],
  transcriptionModel: ['doGenerate'],
  speechModel: ['doGenerate'],
}

/** Per-registry lazy provider loader (kept off the public object surface) */
const registryProviderLoaders = new WeakMap<
  ProviderRegistryProvider,
  (id: ProviderId) => Promise<void>
>()

function isProviderId(id: string): id is ProviderId {
  return id in providerFactories
}

/** Ensure a single provider is initialized on a lazy registry */
export async function ensureRegistryProvider(
  registry: ProviderRegistryProvider,
  id: ProviderId
): Promise<void> {
  const loader = registryProviderLoaders.get(registry)
  if (loader) {
    await loader(id)
  }
}

function createLazyModelProxy(
  kind: RegistryModelKind,
  providerId: ProviderId,
  modelId: string,
  fullId: string,
  load: () => Promise<ProviderRegistryProvider>
): unknown {
  const proxy: Record<string, unknown> = {
    specificationVersion: 'v2',
    provider: providerId,
    modelId,
  }
  for (const method of MODEL_KIND_METHODS[kind]) {
    proxy[method] = async (...args: unknown[]) => {
      const backing = await load()
      const resolved = await (backing[kind] as (id: string) => unknown)(fullId)
      return (resolved as Record<string, (...a: unknown[]) => unknown>)[method]!(...args)
    }
  }
  return proxy
}

/**
 * Create a unified provider registry with all configured providers
 *
 * When `options.providers` is omitted, each provider SDK is initialized lazily
 * on first use so resolving a single model only imports that provider's SDK.
 * When `options.providers` is specified explicitly, those providers are loaded
 * eagerly.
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
  const env = getEnvConfig()
  const mergedConfig: ProviderConfig = { ...env, ...config }
  for (const id of Object.keys(KEY_SETTINGS) as KeyedProvider[]) {
    const name = KEY_SETTINGS[id]
    mergedConfig[name] = keyFor(id, config[name], env[name], mergedConfig)
  }

  const providers: Record<string, unknown> = {}

  const loadProvider = async (id: ProviderId): Promise<void> => {
    try {
      const provider = (await providerFactories[id](mergedConfig)) as object
      providers[id] = NAME_IN_ADDRESS.includes(id) ? withCheckedNames(provider) : provider
    } catch (error) {
      // Provider SDK not installed - skip silently
      if (process.env['DEBUG']) {
        console.warn(`Provider ${id} not available: ${errorText(error)}`)
      }
    }
  }

  // Explicit provider list: load only those requested providers eagerly
  if (options.providers) {
    await Promise.all(options.providers.map((id) => loadProvider(id)))
    return createProviderRegistry(providers as Record<string, any>)
  }

  // Default: lazy per-provider initialization so resolving one model imports only its SDK
  const allowed = new Set<ProviderId>(ALL_PROVIDERS)
  const attempted = new Set<ProviderId>()
  const inflight = new Map<ProviderId, Promise<void>>()
  let backing: ProviderRegistryProvider = createProviderRegistry(providers as Record<string, any>)

  const ensureProvider = async (id: ProviderId): Promise<void> => {
    if (!allowed.has(id) || attempted.has(id)) return
    let pending = inflight.get(id)
    if (!pending) {
      pending = loadProvider(id).then(() => {
        attempted.add(id)
        inflight.delete(id)
        if (id in providers) {
          backing = createProviderRegistry(providers as Record<string, any>)
        }
      })
      inflight.set(id, pending)
    }
    await pending
  }

  const makeAccessor = (kind: RegistryModelKind) => {
    return (fullId: `${string}:${string}`): any => {
      const colonIndex = fullId.indexOf(':')
      if (colonIndex <= 0) {
        return (backing[kind] as (id: string) => unknown)(fullId)
      }
      const providerId = fullId.substring(0, colonIndex)
      const modelId = fullId.substring(colonIndex + 1)
      if (!isProviderId(providerId) || !allowed.has(providerId)) {
        return (backing[kind] as (id: string) => unknown)(fullId)
      }
      if (attempted.has(providerId)) {
        return (backing[kind] as (id: string) => unknown)(fullId)
      }
      if (NAME_IN_ADDRESS.includes(providerId)) {
        checkModelName(modelId)
      }
      return createLazyModelProxy(kind, providerId, modelId, fullId, async () => {
        await ensureProvider(providerId)
        return backing
      })
    }
  }

  const registry: ProviderRegistryProvider = {
    languageModel: makeAccessor('languageModel'),
    textEmbeddingModel: makeAccessor('textEmbeddingModel'),
    imageModel: makeAccessor('imageModel'),
    transcriptionModel: makeAccessor('transcriptionModel'),
    speechModel: makeAccessor('speechModel'),
  }
  registryProviderLoaders.set(registry, ensureProvider)
  return registry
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
 * - @cf/*, @hf/* and workers-ai/@cf/* → Cloudflare Workers AI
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
  const onWorkersAI = workersAIName(id)
  if (onWorkersAI) {
    const { cloudflareLanguageModel } = await import('./providers/cloudflare.js')
    return cloudflareLanguageModel(onWorkersAI)
  }

  const registry = await getRegistry()

  const loadAndGet = async (providerId: ProviderId, modelSpec: `${string}:${string}`) => {
    await ensureRegistryProvider(registry, providerId)
    return registry.languageModel(modelSpec)
  }

  // Check for direct provider:model format (e.g., bedrock:us.anthropic.claude-*)
  // This bypasses language-models resolution and routes directly to the provider
  const colonIndex = id.indexOf(':')
  if (colonIndex > 0) {
    const provider = id.substring(0, colonIndex)
    const modelId = id.substring(colonIndex + 1)
    // Known providers that support direct routing
    if (['bedrock', 'openai', 'anthropic', 'google', 'openrouter'].includes(provider)) {
      return loadAndGet(provider as ProviderId, id as `${string}:${string}`)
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
      return loadAndGet(expectedProvider as ProviderId, modelSpec)
    }

    // Fall back to OpenRouter for all other models
    return loadAndGet('openrouter', `openrouter:${resolved.id}`)
  } catch {
    // language-models not available, route through OpenRouter as-is
    return loadAndGet('openrouter', `openrouter:${id}`)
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
  const onWorkersAI = workersAIName(id)
  const targetId = (onWorkersAI ? `cloudflare:${onWorkersAI}` : id) as `${string}:${string}`
  const registry = await getRegistry()
  const colonIndex = targetId.indexOf(':')
  if (colonIndex > 0) {
    const provider = targetId.substring(0, colonIndex)
    if (isProviderId(provider)) {
      await ensureRegistryProvider(registry, provider)
    }
  }
  return registry.textEmbeddingModel(targetId)
}
