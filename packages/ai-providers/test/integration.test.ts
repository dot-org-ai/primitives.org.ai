/** Calls Cloudflare for real, in a run with `AI_LIVE_TESTS=true` only. See docs/TESTING.md. */
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { cloudflareEmbedding } from '../src/providers/cloudflare.js'

// Empty without AI_LIVE_TESTS=true
const { LIVE_MODEL_ENVIRONMENT: live = {} } = env as {
  LIVE_MODEL_ENVIRONMENT?: Record<string, string>
}
const config = {
  accountId: live['CLOUDFLARE_ACCOUNT_ID'],
  apiToken: live['CLOUDFLARE_API_TOKEN'],
}

describe.skipIf(!config.accountId || !config.apiToken)('Cloudflare embeddings', () => {
  it.each([
    ['@cf/baai/bge-small-en-v1.5', 384],
    ['@cf/baai/bge-base-en-v1.5', 768],
    ['@cf/baai/bge-m3', 1024],
  ])('%s gives one vector of %i numbers for each value', async (id, size) => {
    const values = ['hello world', 'test embedding']
    const { embeddings } = await cloudflareEmbedding(id, config).doEmbed({ values })
    expect(embeddings.map((vector) => vector.length)).toEqual([size, size])
    expect(embeddings.flat().every(Number.isFinite)).toBe(true)
  })
})
