/**
 * Batch Processing Workflow Example (1000+ items)
 *
 * This example demonstrates processing large batches efficiently using ai-functions.
 * It shows how to:
 * - Process 1000+ items with automatic batching
 * - Use the batch queue. The batch API of OpenAI or Anthropic costs 50% less, but this example runs the
 *   memory adapter, which sends each request at once at the full price
 * - Handle progress tracking and error recovery
 * - Implement parallel processing with concurrency limits
 *
 * @example
 * ```bash
 * OPENROUTER_API_KEY=sk-or-... npx tsx examples/08-batch-processing.ts
 * ```
 */

import {
  AI,
  is,
  list,
  write,
  configure,
  createBatch,
  withRetry,
  BudgetTracker,
} from '../src/index.js'

// For demo, use memory adapter. For the batch API of OpenAI, import '../src/batch/openai.js'.
import '../src/batch/memory.js'

// ============================================================================
// Types
// ============================================================================

interface Product {
  id: string
  name: string
  description: string
  category: string
}

interface ProcessedProduct {
  id: string
  originalName: string
  enhancedDescription: string
  seoTitle: string
  seoKeywords: string[]
  sentiment: string
  qualityScore: number
}

interface BatchProgress {
  total: number
  processed: number
  successful: number
  failed: number
  startTime: number
  estimatedRemaining: number
}

// ============================================================================
// Sample Data Generator
// ============================================================================

const pick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)]!

function generateSampleProducts(count: number): Product[] {
  const categories = ['Electronics', 'Clothing', 'Home & Garden', 'Sports', 'Books', 'Toys']
  const adjectives = ['Premium', 'Deluxe', 'Basic', 'Pro', 'Ultra', 'Eco', 'Smart', 'Classic']
  const nouns = ['Widget', 'Gadget', 'Tool', 'Device', 'Item', 'Product', 'Solution', 'System']

  const products: Product[] = []

  for (let i = 0; i < count; i++) {
    const adj = pick(adjectives)
    const noun = pick(nouns)
    const category = pick(categories)

    products.push({
      id: `PROD-${String(i + 1).padStart(5, '0')}`,
      name: `${adj} ${noun} ${i + 1}`,
      description: `A high-quality ${noun.toLowerCase()} designed for ${category.toLowerCase()} enthusiasts. Features include advanced technology and durable construction.`,
      category,
    })
  }

  return products
}

// ============================================================================
// Progress Tracking
// ============================================================================

class ProgressTracker {
  private progress: BatchProgress

  constructor(total: number) {
    this.progress = {
      total,
      processed: 0,
      successful: 0,
      failed: 0,
      startTime: Date.now(),
      estimatedRemaining: 0,
    }
  }

  update(success: boolean): void {
    this.progress.processed++
    if (success) {
      this.progress.successful++
    } else {
      this.progress.failed++
    }

    // Calculate estimated remaining time
    const elapsed = Date.now() - this.progress.startTime
    const rate = this.progress.processed / elapsed
    const remaining = this.progress.total - this.progress.processed
    this.progress.estimatedRemaining = remaining / rate
  }

  display(): void {
    const percent = ((this.progress.processed / this.progress.total) * 100).toFixed(1)
    const elapsed = ((Date.now() - this.progress.startTime) / 1000).toFixed(0)
    const remaining = (this.progress.estimatedRemaining / 1000).toFixed(0)

    // Clear line and update progress
    process.stdout.write(
      `\r[${percent}%] ${this.progress.processed}/${this.progress.total} | Success: ${this.progress.successful} | Failed: ${this.progress.failed} | Elapsed: ${elapsed}s | ETA: ${remaining}s    `
    )
  }

  getStats(): BatchProgress {
    return { ...this.progress }
  }
}

// ============================================================================
// Batch Processor
// ============================================================================

const products = AI({
  enhance: {
    enhancedDescription: 'Improved, engaging description (2-3 sentences)',
    seoTitle: 'SEO-optimized title (under 60 chars)',
    seoKeywords: ['Relevant keyword (5 of them)'],
    sentiment: 'professional | casual | luxury | budget',
    qualityScore: 'Quality score 1-10 based on the original (number)',
  },
})

class ProductEnhancer {
  private budgetTracker: BudgetTracker
  private concurrency: number
  private results: ProcessedProduct[] = []
  private errors: { id: string; error: string }[] = []

  constructor(options: { maxCost?: number; concurrency?: number } = {}) {
    this.budgetTracker = new BudgetTracker({
      maxCost: options.maxCost || 100,
      maxTokens: 1000000,
      alertThresholds: [0.5, 0.8, 0.95],
      onAlert: (alert) => {
        console.log(`\n[Budget Alert] ${(alert.threshold * 100).toFixed(0)}% of budget used`)
      },
    })
    this.concurrency = options.concurrency || 10
  }

  /**
   * Process a single product
   */
  private async processProduct(product: Product): Promise<ProcessedProduct> {
    // Generate enhanced description
    const enhanced =
      await products.enhance(`Enhance this product description for better marketing appeal:

Product: ${product.name}
Category: ${product.category}
Original Description: ${product.description}`)

    // Track token usage (estimated). withBudget() counts the real usage: see 09-budget-constrained.ts
    this.budgetTracker.recordUsage({
      inputTokens: 150,
      outputTokens: 100,
      model: 'sonnet',
    })

    return { id: product.id, originalName: product.name, ...enhanced }
  }

  /**
   * Process products in chunks with concurrency control
   */
  async processInChunks(products: Product[]): Promise<void> {
    console.log(
      `\nProcessing ${products.length} products with concurrency ${this.concurrency}...\n`
    )

    const tracker = new ProgressTracker(products.length)

    // Process in chunks for better memory management
    const chunkSize = this.concurrency * 5
    const chunks: Product[][] = []

    for (let i = 0; i < products.length; i += chunkSize) {
      chunks.push(products.slice(i, i + chunkSize))
    }

    const processWithRetry = withRetry((product: Product) => this.processProduct(product), {
      maxRetries: 2,
      baseDelay: 1000,
    })

    for (const chunk of chunks) {
      // Process chunk items with concurrency limit
      const processOne = async (product: Product) => {
        try {
          this.results.push(await processWithRetry(product))
          tracker.update(true)
        } catch (error) {
          this.errors.push({ id: product.id, error: (error as Error).message })
          tracker.update(false)
        }
        tracker.display()
      }

      // Start the next one only when there is room
      const executing: Promise<void>[] = []
      for (const product of chunk) {
        const p = processOne(product).then(() => {
          executing.splice(executing.indexOf(p), 1)
        })
        executing.push(p)

        if (executing.length >= this.concurrency) {
          await Promise.race(executing)
        }
      }
      await Promise.all(executing)
    }

    console.log('\n') // New line after progress
  }

  /**
   * Use the batch queue. With the adapter of OpenAI or Anthropic, this costs 50% less.
   */
  async processWithBatchAPI(products: Product[]): Promise<void> {
    console.log(
      `\nUsing the batch queue for ${products.length} products (memory adapter, full price)...\n`
    )

    // Create batch queue
    const batch = createBatch({
      provider: 'openai',
      maxItems: 100, // Submit by itself at 100 items
      autoSubmit: true,
    })

    // Add all items to batch
    products.forEach((product) =>
      batch.add(
        `Enhance this product description:
Name: ${product.name}
Category: ${product.category}
Description: ${product.description}

Return: enhanced description, SEO title, and 5 keywords as JSON`
      )
    )

    console.log(`Added ${products.length} items to batch queue`)

    // Submit batch
    console.log('Submitting batch...')
    const { job, completion } = await batch.submit()
    console.log(`Batch submitted: ${job.id}`)
    console.log('Status: Processing (the batch API of a provider can take up to 24 hours)')

    const [first] = await completion
    console.log(`\nFirst result: ${String(first?.result).substring(0, 100)}...`)
  }

  /**
   * Get processing results
   */
  getResults(): {
    results: ProcessedProduct[]
    errors: { id: string; error: string }[]
    stats: {
      total: number
      successful: number
      failed: number
      cost: number
      tokens: number
    }
  } {
    return {
      results: this.results,
      errors: this.errors,
      stats: {
        total: this.results.length + this.errors.length,
        successful: this.results.length,
        failed: this.errors.length,
        cost: this.budgetTracker.getTotalCost(),
        tokens: this.budgetTracker.getTotalTokens(),
      },
    }
  }
}

// ============================================================================
// Using list.map() for Batch Processing
// ============================================================================

async function processWithListMap(): Promise<void> {
  console.log('\n--- Using list.map() for automatic batching ---\n')

  // `.map()` before `await` collects the prompts of all items. From `batchThreshold` items on, they go to
  // the batch API of the provider together.
  const evaluated = await list`10 product improvement ideas for a smart home device`.map(
    (idea) => ({
      idea,
      feasible: is`feasible within a year: ${idea}`,
      impact: write`the impact on customers, in one sentence: ${idea}`,
    })
  )

  console.log(`Evaluated ${evaluated.length} ideas:`)
  evaluated.forEach((e, i) => {
    console.log(
      `  ${i + 1}. ${e.idea.substring(0, 40)}... (feasible: ${e.feasible}, impact: ${e.impact})`
    )
  })
}

// ============================================================================
// Parallel Processing with Streams
// ============================================================================

async function processWithStreams(products: Product[]): Promise<void> {
  console.log('\n--- Stream-based Processing ---\n')

  let processed = 0
  const total = products.length

  // Process as async generator
  async function* processGenerator(): AsyncGenerator<ProcessedProduct> {
    for (const product of products) {
      const result = await write`Quick enhancement for: ${product.name}`
      processed++

      if (processed % 5 === 0) {
        console.log(`  Processed ${processed}/${total}`)
      }

      yield {
        id: product.id,
        originalName: product.name,
        enhancedDescription: result,
        seoTitle: product.name,
        seoKeywords: [],
        sentiment: 'professional',
        qualityScore: 7,
      }
    }
  }

  // Consume stream
  const results: ProcessedProduct[] = []
  for await (const result of processGenerator()) {
    results.push(result)
    if (results.length >= 5) break // Demo limit
  }

  console.log(`\nProcessed ${results.length} products via stream`)
}

// ============================================================================
// Main Example
// ============================================================================

async function main() {
  console.log('\n=== Batch Processing Workflow Example (1000+ items) ===\n')

  // For the prompts in a callback of `.map()`
  configure({
    model: 'sonnet',
    provider: 'anthropic',
    batchMode: 'auto',
    batchThreshold: 10,
  })

  // Generate sample products
  const smallBatch = generateSampleProducts(25)
  const largeBatch = generateSampleProducts(100)

  console.log(`Generated ${smallBatch.length} products for demo`)
  console.log(`Would generate ${largeBatch.length}+ products for production\n`)

  // Method 1: Process with concurrency control
  console.log('=== Method 1: Concurrent Processing ===')
  const enhancer = new ProductEnhancer({
    maxCost: 10,
    concurrency: 5,
  })

  await enhancer.processInChunks(smallBatch.slice(0, 10)) // Demo with 10 items

  const { stats } = enhancer.getResults()
  console.log('\nProcessing Statistics:')
  console.log(`  Total: ${stats.total}`)
  console.log(`  Successful: ${stats.successful}`)
  console.log(`  Failed: ${stats.failed}`)
  console.log(`  Estimated Cost: $${stats.cost.toFixed(4)}`)
  console.log(`  Total Tokens: ${stats.tokens}`)

  // Method 2: Batch queue
  console.log('\n=== Method 2: Batch Queue ===')
  await enhancer.processWithBatchAPI(smallBatch.slice(0, 5))

  // Method 3: list.map() automatic batching
  console.log('\n=== Method 3: list.map() Automatic Batching ===')
  await processWithListMap()

  // Method 4: Stream-based processing
  console.log('\n=== Method 4: Stream-based Processing ===')
  await processWithStreams(smallBatch.slice(0, 5))

  // Summary
  console.log('\n=== Batch Processing Summary ===')
  console.log(`
For processing 1000+ items, consider:

1. Concurrent Processing
   - Best for: Real-time results needed
   - Cost: Standard pricing
   - Latency: Low (parallel execution)

2. Provider Batch API
   - Best for: Large volumes, non-urgent
   - Cost: 50% discount at OpenAI and Anthropic
   - Latency: Up to 24 hours

3. list.map() with batchMode
   - Best for: Simple transformations
   - Cost: Automatic optimization
   - Latency: Variable

4. Stream-based Processing
   - Best for: Memory efficiency
   - Cost: Standard pricing
   - Latency: Progressive results
`)
}

main()
  .then(() => {
    console.log('\n=== Example Complete ===\n')
    process.exit(0)
  })
  .catch((error) => {
    console.error('\nError:', error.message)
    process.exit(1)
  })
