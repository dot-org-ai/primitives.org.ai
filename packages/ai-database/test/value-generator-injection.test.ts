/**
 * An injected value generator is honoured everywhere generation happens.
 *
 * Before this, `setValueGenerator` was ignored by cascade (the sync
 * `generateContextAwareValue` fell back to the placeholder for any async
 * generator), the built-in LLM call still ran first, and the setter was not
 * exported from the package root. Generation must be injectable so the
 * directory can run a cascade offline with a stub.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  DB,
  setProvider,
  createMemoryProvider,
  configureAIGeneration,
  setValueGenerator,
  getValueGenerator,
  resetValueGenerator,
} from '../src/index.js'
import type { ValueGenerator, GenerationRequest } from '../src/index.js'
import { PlaceholderValueGenerator } from '../src/schema/value-generators/index.js'

vi.mock('ai-functions', () => ({ generateObject: vi.fn() }))

const requests: GenerationRequest[] = []
const stub: ValueGenerator = {
  async generate(request) {
    requests.push(request)
    return { value: `stub:${request.type}.${request.fieldName}`, metadata: { source: 'test' } }
  },
}

describe('injected value generator', () => {
  let provider: ReturnType<typeof createMemoryProvider>
  let generateObject: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    provider = createMemoryProvider()
    setProvider(provider)
    // The built-in LLM path is enabled: an injected generator must still win.
    configureAIGeneration({ enabled: true })
    const aiFunctions = await import('ai-functions')
    generateObject = aiFunctions.generateObject as unknown as ReturnType<typeof vi.fn>
    generateObject.mockReset()
    generateObject.mockRejectedValue(new Error('the LLM must not be called'))
    requests.length = 0
    setValueGenerator(stub)
  })

  afterEach(() => {
    resetValueGenerator()
  })

  it('is exported from the package root and can be reset', () => {
    expect(getValueGenerator()).toBe(stub)
    resetValueGenerator()
    expect(getValueGenerator()).toBeInstanceOf(PlaceholderValueGenerator)
  })

  it('generates cascade children, without calling the LLM', async () => {
    const { db } = DB({
      Vendor: { name: 'string', products: ['What APIs does this vendor offer? ->Product'] },
      Product: { name: 'string', description: 'string' },
    })

    await db.Vendor.create({ name: 'Stripe' }, { cascade: true, maxDepth: 2 })

    const products = await provider.list('Product')
    expect(products).toHaveLength(1)
    expect(products[0]).toMatchObject({
      name: 'stub:Product.name',
      description: 'stub:Product.description',
    })
    expect(generateObject).not.toHaveBeenCalled()
  })

  it('generates a required single -> relation on direct create', async () => {
    const { db } = DB({
      Person: { name: 'string', bio: 'Write a short bio ->Bio' },
      Bio: { text: 'string' },
    })

    const person = await db.Person.create({ name: 'Ada' })
    const raw = await provider.get('Person', person.$id)
    const bio = await provider.get('Bio', raw!['bio'] as string)
    expect(bio!['text']).toBe('stub:Bio.text')
    expect(generateObject).not.toHaveBeenCalled()
  })

  it('generates prompt fields in the draft and $instructions fields', async () => {
    const { db } = DB({
      Post: {
        $instructions: 'Write for developers',
        title: 'string',
        summary: 'Summarise the post in one line',
      },
    })

    const post = await db.Post.create({ title: 'Idempotent cascades' })
    const raw = await provider.get('Post', post.$id)
    expect(raw!['summary']).toBe('stub:Post.summary')
    expect(generateObject).not.toHaveBeenCalled()
  })

  it('passes the context to the generator', async () => {
    const { db } = DB({
      Vendor: { name: 'string', products: ['What APIs does this vendor offer? ->Product'] },
      Product: { name: 'string' },
    })

    await db.Vendor.create({ name: 'Stripe' }, { cascade: true, maxDepth: 2 })

    const productName = requests.find((r) => r.type === 'Product' && r.fieldName === 'name')
    expect(productName).toBeDefined()
    expect(productName!.fullContext).toContain('Stripe')
  })
})
