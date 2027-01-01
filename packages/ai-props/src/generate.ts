/**
 * Props generation for ai-props
 *
 * Core functionality for generating component props using AI.
 *
 * @packageDocumentation
 */

// Not from `ai-functions` itself, which would bring a sandbox and more into the Worker
import { generateObject } from 'ai-functions/generate'
import type { SimpleSchema } from 'ai-functions/schema'
import type {
  PropSchema,
  GeneratePropsOptions,
  GeneratePropsResult,
  AIPropsConfig,
} from './types.js'
import {
  createCacheKey,
  DEFAULT_CACHE_TTL,
  DEFAULT_MODEL,
  getDefaultCache,
  type PropsCacheKeyOptions,
} from './cache.js'
import { assertSafeKey } from './mdx-utils.js'

/**
 * Default configuration
 */
const DEFAULT_CONFIG: AIPropsConfig = {
  model: DEFAULT_MODEL,
  cache: true,
  cacheTTL: DEFAULT_CACHE_TTL,
}

/**
 * Global configuration
 */
let globalConfig: AIPropsConfig = { ...DEFAULT_CONFIG }

/** The cache that has its time from `configureAIProps()` */
let timedCache: ReturnType<typeof getDefaultCache> | undefined

/**
 * Configure global AI props settings
 */
export function configureAIProps(config: Partial<AIPropsConfig>): void {
  globalConfig = { ...globalConfig, ...config }
  if (config.cacheTTL !== undefined) {
    timedCache = getDefaultCache()
    timedCache.setTTL(config.cacheTTL)
  }
}

/**
 * Get current configuration
 */
export function getConfig(): AIPropsConfig {
  return { ...globalConfig }
}

/**
 * Reset configuration to defaults
 */
export function resetConfig(): void {
  // `configureCache()` starts a new cache, so its time stays
  if (timedCache === getDefaultCache()) timedCache.setTTL(DEFAULT_CACHE_TTL)
  timedCache = undefined
  globalConfig = { ...DEFAULT_CONFIG }
}

/**
 * Resolve a prop schema to a SimpleSchema
 *
 * If the schema is a string, it's treated as a named type
 * that generates a single property or description.
 */
function resolveSchema(schema: PropSchema): SimpleSchema {
  if (typeof schema === 'string') {
    // Named type or description string
    return { value: schema }
  }
  return schema as SimpleSchema
}

/**
 * Build a prompt from context and schema
 */
function buildPrompt(
  schema: PropSchema,
  context?: Record<string, unknown>,
  additionalPrompt?: string
): string {
  const parts: string[] = []

  // Add context information
  if (context && Object.keys(context).length > 0) {
    parts.push('Given the following context:')
    parts.push(JSON.stringify(context, null, 2))
    parts.push('')
  }

  // Add schema information
  if (typeof schema === 'string') {
    parts.push(`Generate a value for: ${schema}`)
  } else {
    parts.push('Generate props matching the schema.')
  }

  // Add additional prompt
  if (additionalPrompt) {
    parts.push('')
    parts.push(additionalPrompt)
  }

  return parts.join('\n')
}

/** The model and the system prompt that count: those of the call, or else the configured ones */
function withConfig({ model, system, prompt }: PropsCacheKeyOptions) {
  return {
    model: model ?? globalConfig.model ?? DEFAULT_MODEL,
    system: system ?? globalConfig.system,
    prompt,
  }
}

/**
 * Generate props using AI
 *
 * @example
 * ```ts
 * const result = await generateProps({
 *   schema: {
 *     title: 'A compelling page title',
 *     description: 'A brief description',
 *     keywords: ['Relevant SEO keywords'],
 *   },
 *   context: { topic: 'AI-powered applications' },
 * })
 *
 * console.log(result.props)
 * // { title: '...', description: '...', keywords: [...] }
 * ```
 */
export async function generateProps<T = Record<string, unknown>>(
  options: GeneratePropsOptions
): Promise<GeneratePropsResult<T>> {
  const { schema, context } = options
  const { model, system, prompt } = withConfig(options)
  const config = getConfig()
  const startTime = Date.now()
  const cacheKey = createCacheKey(schema, context, { model, system, prompt })

  // Check cache
  if (config.cache) {
    const cache = getDefaultCache()
    const cached = cache.get<T>(cacheKey)

    if (cached) {
      return {
        props: cached.props,
        cached: true,
        metadata: {
          model,
        },
      }
    }
  }

  // Resolve schema
  const resolvedSchema = resolveSchema(schema)

  // Build prompt
  const fullPrompt = buildPrompt(schema, context, prompt)

  // Use custom generator if provided
  if (config.generate) {
    const props = await config.generate<T>(resolvedSchema, context || {})
    return {
      props,
      cached: false,
      metadata: {
        model: 'custom',
        duration: Date.now() - startTime,
      },
    }
  }

  // Generate using AI
  const result = await generateObject({
    model,
    schema: resolvedSchema,
    prompt: fullPrompt,
    ...(system !== undefined && { system }),
  })

  const props = result.object as T

  // Cache result
  if (config.cache) {
    getDefaultCache().set(cacheKey, props)
  }

  return {
    props,
    cached: false,
    metadata: {
      model,
      duration: Date.now() - startTime,
    },
  }
}

/**
 * Generate props synchronously from cache or throw
 *
 * Useful for SSR scenarios where async isn't available.
 * Throws if props aren't in cache.
 *
 * @param options - The model, system prompt and prompt that `generateProps()` got, if any
 */
export function getPropsSync<T = Record<string, unknown>>(
  schema: PropSchema,
  context?: Record<string, unknown>,
  options: PropsCacheKeyOptions = {}
): T {
  const cache = getDefaultCache()
  const cacheKey = createCacheKey(schema, context, withConfig(options))
  const cached = cache.get<T>(cacheKey)

  if (!cached) {
    throw new Error('Props not in cache. Use generateProps() first or ensure caching is enabled.')
  }

  return cached.props
}

/**
 * Pre-generate props for warming the cache
 *
 * @example
 * ```ts
 * await prefetchProps([
 *   { schema: userProfileSchema, context: { userId: '123' } },
 *   { schema: productSchema, context: { category: 'electronics' } },
 * ])
 * ```
 */
export async function prefetchProps(requests: GeneratePropsOptions[]): Promise<void> {
  await Promise.all(requests.map(generateProps))
}

/**
 * Generate multiple prop sets in parallel
 */
export async function generatePropsMany<T = Record<string, unknown>>(
  requests: GeneratePropsOptions[]
): Promise<GeneratePropsResult<T>[]> {
  return Promise.all(requests.map((req) => generateProps<T>(req)))
}

/**
 * Merge partial props with generated props
 *
 * Generates only the missing props, keeping provided ones.
 */
export async function mergeWithGenerated<T extends Record<string, unknown>>(
  schema: PropSchema,
  partialProps: Partial<T>,
  options?: Omit<GeneratePropsOptions, 'schema' | 'context'>
): Promise<T> {
  // Get list of missing keys
  const schemaObj = typeof schema === 'string' ? { value: schema } : schema
  const schemaKeys = Object.keys(schemaObj as Record<string, unknown>)
  const providedKeys = Object.keys(partialProps)
  const missingKeys = schemaKeys.filter((k) => !providedKeys.includes(k))

  // If all props are provided, return as-is
  if (missingKeys.length === 0) {
    return partialProps as T
  }

  // Build partial schema for missing props only
  const partialSchema: Record<string, unknown> = {}
  for (const key of missingKeys) {
    assertSafeKey(key, 'schema')
    partialSchema[key] = (schemaObj as Record<string, unknown>)[key]
  }

  // Generate missing props
  const result = await generateProps<Partial<T>>({
    schema: partialSchema as SimpleSchema,
    context: partialProps as Record<string, unknown>,
    ...options,
  })

  // Merge
  return {
    ...result.props,
    ...partialProps,
  } as T
}
