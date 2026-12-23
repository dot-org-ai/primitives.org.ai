/**
 * Batch Blog Post Generation Example
 *
 * This example demonstrates the new IMPLICIT batch processing:
 *
 * ```ts
 * // Configure once (or use environment variables)
 * configure({ provider: 'openai', model: 'gpt-4o', batchMode: 'auto' })
 *
 * // Use naturally - batching is automatic!
 * const posts = await list`10 blog post titles about startups`.map(
 *   (title) => write`blog post: # ${title}`
 * ) // Batched automatically!
 * ```
 *
 * Environment variables in place of configure(), which comes first:
 * - AI_PROVIDER: openai | anthropic | cloudflare | bedrock
 * - AI_MODEL: model name (e.g., gpt-4o, sonnet)
 * - AI_BATCH_MODE: auto | immediate | flex | deferred
 * - AI_BATCH_THRESHOLD: minimum items for the batch API in auto mode (default: 500)
 *
 * @example
 * ```bash
 * # The lists use sonnet, which goes through OpenRouter. The posts use gpt-4o of OpenAI.
 * OPENROUTER_API_KEY=sk-or-... OPENAI_API_KEY=sk-... npx tsx examples/batch-blog-posts.ts
 * ```
 */

import { list, write, configure, withContext } from '../src/index.js'

// Import the batch adapter for your provider
// import '../src/batch/openai.js'
// import '../src/batch/anthropic.js'
// import '../src/batch/cloudflare.js'
// import '../src/batch/bedrock.js'

// For testing, use the memory adapter
import '../src/batch/memory.js'

async function main() {
  console.log('\n🚀 Implicit Batch Blog Post Generation\n')

  // ============================================================================
  // Option 1: Global Configuration (recommended)
  // ============================================================================

  configure({
    provider: 'openai',
    model: 'gpt-4o',
    batchMode: 'auto', // 'auto' | 'immediate' | 'flex' | 'deferred'
    batchThreshold: 5, // Use batch API when >= 5 items
  })

  console.log('⚡ Generate titles, and map each to a blog post (automatic batching)...')
  console.log('   Code: list`10 titles`.map(title => write`blog post: # ${title}`)')

  // - No explicit batch creation
  // - No provider/model in the code
  // - Automatic batch detection based on context
  // Without `await` before `.map()`: a list that was awaited is an array, whose `.map()` batches nothing
  const posts = await list`10 blog post titles about building startups in 2026`.map(
    (title) => write`Write a comprehensive blog post for startup founders:

# ${title}

Include:
- Attention-grabbing introduction
- 3-5 key sections with actionable insights
- Real-world examples
- Compelling conclusion with call-to-action`
  )

  console.log(`   Wrote ${posts.length} posts. The first: ${posts[0]?.slice(0, 80)}...`)

  console.log('\n✅ Done!')

  // ============================================================================
  // Option 2: Scoped Context (for different providers in same code)
  // ============================================================================

  console.log('\n🔄 Bonus: Using withContext for scoped configuration...')

  const summaries = await withContext(
    { provider: 'anthropic', model: 'sonnet', batchMode: 'deferred' },
    async () => list`3 trends for startups`.map((trend) => write`summarize: ${trend}`)
  )
  console.log(`   Inside context: ${summaries.length} summaries with Anthropic, deferred`)

  console.log('   Outside context: Back to OpenAI')
}

// ============================================================================
// Summary of the API
// ============================================================================

/*
The new API is clean and implicit:

1. Configure once (globally or via environment):
   ```ts
   configure({ provider: 'openai', model: 'gpt-4o', batchMode: 'auto' })
   ```

2. Use naturally:
   ```ts
   const posts = await list`10 blog post titles`.map(title => write`blog post: # ${title}`)
   ```

3. Batching happens automatically when:
   - batchMode is 'auto' and items >= batchThreshold
   - batchMode is 'deferred' (always batch)

4. No batching when:
   - batchMode is 'immediate'
   - batchMode is 'auto' and items < batchThreshold

5. Provider batch APIs supported:
   - OpenAI: 50% discount, 24hr turnaround
   - Anthropic: 50% discount, 24hr turnaround
   - Google, Cloudflare, AWS Bedrock: one request for each item, full price
*/

// Run the example
main()
  .then(() => {
    console.log('\n✨ Example complete!\n')
    process.exit(0)
  })
  .catch((error) => {
    console.error('\n❌ Error:', error.message)
    process.exit(1)
  })
