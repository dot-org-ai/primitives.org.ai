/**
 * Test Utilities for ai-database
 *
 * This module exports test utilities that should NOT be used in production code.
 * These are specifically designed for testing purposes with deterministic behavior.
 *
 * USAGE GUIDELINES:
 *
 * Use mock semantic provider for:
 * - Testing embedding dimension configuration
 * - Testing semantic search algorithm logic
 * - Testing embedding storage mechanics
 * - Unit testing with predictable scores
 *
 * Use real AI Gateway for:
 * - Integration tests requiring real semantic similarity
 * - Testing AI-powered entity matching quality
 * - End-to-end semantic search tests
 *
 * Pattern for real AI tests:
 * ```ts
 * const skipReason = liveProviderSkipReason('cloudflare')
 * describe.skipIf(skipReason)(liveTitle('real semantic tests', skipReason), () => {
 *   // Real AI calls via gateway
 * })
 * ```
 *
 * @packageDocumentation
 */

export {
  // Mock semantic provider for deterministic testing
  createMockSemanticProvider,
  // Utility functions for embedding tests
  generateMockEmbedding,
  mockCosineSimilarity,
} from './mock-semantic.js'

export type { MockEmbeddingStore, MockSemanticProviderOptions } from './mock-semantic.js'

export {
  createMockProvider,
  defaultNameScorer,
  exactOnlyScorer,
  firstWordNameScorer,
  titleFirstWordScorer,
  thresholdTestScorer,
} from './mock-provider-factory.js'

export type {
  MockEntity,
  SemanticScoreFn,
  CreateMockProviderOptions,
} from './mock-provider-factory.js'
