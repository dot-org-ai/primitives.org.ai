/**
 * RPC Export - Cloudflare Workers RPC utilities for AI Props
 *
 * This module provides RPC-specific functionality for consuming the AI Props
 * service via Cloudflare Workers Service Bindings. It exports the service
 * classes, types, and utilities for building RPC clients.
 *
 * ## RPC Pattern Overview
 *
 * Cloudflare Workers RPC allows direct method invocation between workers
 * using Service Bindings. The AI Props service exposes methods through:
 *
 * 1. **WorkerEntrypoint** (`PropsService`) - The main entry point that workers
 *    bind to. Provides `getService()` to get an RPC-callable service instance.
 *
 * 2. **RpcTarget** (`PropsServiceCore`) - The actual service implementation
 *    with all callable methods. Returned by `getService()`.
 *
 * ## Usage Patterns
 *
 * ### Basic Service Binding
 * ```typescript
 * // wrangler.jsonc
 * {
 *   "services": [
 *     { "binding": "AI_PROPS", "service": "ai-props" }
 *   ]
 * }
 *
 * // worker.ts
 * import type { PropsService } from 'ai-props/rpc'
 *
 * interface Env {
 *   AI_PROPS: Service<PropsService>
 * }
 *
 * export default {
 *   async fetch(request: Request, env: Env) {
 *     const service = env.AI_PROPS.getService()
 *     const result = await service.generate({
 *       schema: { title: 'Page title' }
 *     })
 *     return Response.json(result)
 *   }
 * }
 * ```
 *
 * ### With Typed Client Factory
 * ```typescript
 * import { createPropsClient, type PropsClientOptions } from 'ai-props/rpc'
 *
 * const client = createPropsClient({
 *   service: env.AI_PROPS,
 *   timeout: 30000,
 *   retry: { attempts: 3, backoff: 'exponential' }
 * })
 *
 * const result = await client.generate({
 *   schema: { title: 'Page title' }
 * })
 * ```
 *
 * ### Error Handling
 * ```typescript
 * import { PropsRPCError, isPropsRPCError } from 'ai-props/rpc'
 *
 * try {
 *   const result = await service.generate(options)
 * } catch (error) {
 *   if (isPropsRPCError(error)) {
 *     console.error(`RPC Error: ${error.code} - ${error.message}`)
 *   }
 * }
 * ```
 *
 * @packageDocumentation
 */

// Re-export service classes from worker
export { PropsService, PropsServiceCore, PropsWorker } from './worker.js'

// Re-export types needed for RPC usage
export type {
  PropSchema,
  GeneratePropsOptions,
  GeneratePropsResult,
  AIPropsConfig,
  PropsCache,
  PropsCacheEntry,
  ValidationResult,
  ValidationError,
} from './types.js'

// Re-export Env type
export type { Env } from './worker.js'

export {
  PropsRPCErrorCode,
  PropsRPCError,
  isPropsRPCError,
  DEFAULT_RETRY_CONFIG,
  calculateRetryDelay,
  withRetry,
  createPropsClient,
} from './rpc-client.js'

export type {
  RetryBackoff,
  RetryConfig,
  PropsClientOptions,
  PropsServiceCoreInterface,
  PropsClientInstance,
  ExtractService,
  PropsServiceBinding,
} from './rpc-client.js'
