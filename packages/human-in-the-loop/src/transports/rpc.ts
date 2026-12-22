import { RPC, http, type RPCProxy } from 'rpc.do'
import {
  createHumanReviewClient,
  type HumanReviewClientOptions,
  type HumanReviewAPI,
  type HumanReviewTransport,
} from '../client-core.js'

export const rpcTransport: HumanReviewTransport<RPCProxy<HumanReviewAPI>> = {
  connect(url, options) {
    return RPC<HumanReviewAPI>(http(url, options?.token))
  },
}

export const DEFAULT_HUMAN_REVIEW_URL = 'https://human-in-the-loop.workers.dev'

/**
 * Create a typed RPC client for the human-in-the-loop worker
 *
 * @param url - The URL of the deployed human-in-the-loop worker
 * @param options - Optional client configuration
 * @returns A typed RPC client with all HumanReviewServiceCore methods
 *
 * @example
 * ```ts
 * import { createHumanReviewClient } from 'human-in-the-loop/client'
 *
 * // Connect to production
 * const client = createHumanReviewClient('https://human-in-the-loop.workers.dev')
 *
 * // Request a review
 * const request = await client.requestReview({
 *   type: 'approval',
 *   title: 'Production deployment',
 *   description: 'Deploy v2.0.0 to production',
 *   content: { version: '2.0.0' },
 *   assignee: 'team-lead',
 *   priority: 'high',
 * })
 *
 * // Approve the request
 * const decision = await client.approve(request.id, {
 *   decidedBy: 'team-lead',
 *   comments: 'Looks good to ship',
 * })
 *
 * // Check queue stats
 * const stats = await client.getQueueStats()
 * ```
 */
export function createRpcHumanReviewClient(
  url: string = DEFAULT_HUMAN_REVIEW_URL,
  options?: HumanReviewClientOptions
): RPCProxy<HumanReviewAPI> {
  return createHumanReviewClient(rpcTransport, url, options)
}

/**
 * Default client instance connected to the production human-in-the-loop worker
 *
 * @example
 * ```ts
 * import client from 'human-in-the-loop/client'
 *
 * const request = await client.requestReview({
 *   type: 'approval',
 *   title: 'Review changes',
 *   description: 'Please review these changes',
 *   content: { diff: '...' },
 * })
 * ```
 */
const client = createRpcHumanReviewClient()

export default client
