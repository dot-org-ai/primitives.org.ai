/**
 * RPC Client for Human-in-the-Loop
 *
 * Provides a typed RPC client that connects to the deployed
 * human-in-the-loop worker through the RPC adapter in `./transports/rpc`.
 *
 * @example
 * ```ts
 * import { createHumanReviewClient } from 'human-in-the-loop/client'
 *
 * const client = createHumanReviewClient('https://human-in-the-loop.workers.dev')
 * const request = await client.requestReview({
 *   type: 'approval',
 *   title: 'Deploy to production',
 *   description: 'Review and approve production deployment',
 *   content: { version: '2.0.0', changes: ['feature X', 'bugfix Y'] },
 * })
 * ```
 *
 * To supply a transport, use `human-in-the-loop/client/core`.
 *
 * @packageDocumentation
 */

export type { HumanReviewAPI, HumanReviewClientOptions } from './client-core.js'
export { default, createRpcHumanReviewClient as createHumanReviewClient } from './transports/rpc.js'
