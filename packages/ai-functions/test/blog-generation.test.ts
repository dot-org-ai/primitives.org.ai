/**
 * Blog Post Generation Tests
 *
 * These tests verify the complete blog generation workflow:
 *
 * ```ts
 * const titles = await list`10 blog post titles about ${topic}`
 * const posts = titles.map(title => write`a blog post starting with "# ${title}"`)
 * ```
 *
 * Tests cover:
 * - Action/event storage in the database
 * - Both realtime and batch execution modes
 *
 * These parts are ours, so the tests run offline on a fixture model. The Live suite at the end
 * runs the same workflow against OpenAI and Anthropic:
 * ```bash
 * AI_LIVE_TESTS=true pnpm test test/blog-generation.test.ts
 * ```
 *
 * @packageDocumentation
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { configure, resetContext, withContext, getProvider, getModel } from '../src/context.js'
import { createBatch } from '../src/batch-queue.js'
import { generateObject, generateText } from '../src/generate.js'

// Database provider for action/event storage
import {
  createMemoryProvider,
  type MemoryProvider,
  type Action,
  type Event,
} from '../../ai-database/src/memory-provider.js'

// Batch storage
import '../src/batch/memory.js'
import { configureMemoryAdapter, clearBatches, getBatches } from '../src/batch/memory.js'

import { liveSkipReason, liveTitle } from './support/model-environment.js'
import type * as generateModule from '../src/generate.js'

// ============================================================================
// Configuration
// ============================================================================

const MODELS = { openai: 'gpt-4o-mini', anthropic: 'claude-sonnet-4-20250514' } as const
/** A call that is no batch sends the full name of a Claude model to OpenRouter */
const DIRECT_MODELS = { openai: 'gpt-4o-mini', anthropic: 'haiku' } as const

// The fixture model writes the title and post that the prompt asks for. Any other model name
// reaches the real resolver, as does every call in the Live suite.
const fixture = vi.hoisted(() => ({ model: 'gpt-4o-mini', enabled: true }))

vi.mock('../src/generate.js', async (importActual) => {
  const actual = await importActual<typeof generateModule>()
  const useFixture = (model: unknown) => fixture.enabled && model === fixture.model
  return {
    ...actual,
    generateObject: vi.fn(async (options: Parameters<typeof actual.generateObject>[0]) => {
      if (!useFixture(options.model)) return actual.generateObject(options)
      const count = Number(options.prompt?.match(/exactly (\d+)/)?.[1])
      return {
        object: { titles: Array.from({ length: count }, (_, i) => `Fixture title ${i + 1}`) },
      }
    }),
    generateText: vi.fn(async (options: Parameters<typeof actual.generateText>[0]) => {
      if (!useFixture(options.model)) return actual.generateText(options)
      const heading = options.prompt?.match(/"(# .*)"/)?.[1]
      return { text: `${heading}\n\nFixture introduction, sections and conclusion.` }
    }),
  }
})

// ============================================================================
// Database Setup
// ============================================================================

let db: MemoryProvider
let capturedEvents: Event[] = []

// ============================================================================
// Test Helpers
// ============================================================================

async function createAction(data: {
  action: string
  object: string
  objectData?: Record<string, unknown>
  total?: number
}): Promise<Action> {
  return db.createAction({
    actor: 'test:blog',
    action: data.action,
    object: data.object,
    objectData: data.objectData,
    total: data.total,
  })
}

async function generateTitles(
  topic: string,
  count: number
): Promise<{ titles: string[]; action: Action }> {
  const action = await createAction({
    action: 'generate',
    object: 'BlogTitles',
    objectData: { topic, count },
    total: 1,
  })

  await db.updateAction(action.id, { status: 'active' })

  const result = await generateObject({
    model: getModel(),
    schema: { titles: [`${count} blog post titles about ${topic}`] },
    prompt: `Generate exactly ${count} creative blog post titles about "${topic}".`,
  })

  const titles = (result.object as { titles: string[] }).titles

  await db.updateAction(action.id, {
    status: 'completed',
    progress: 1,
    result: { titles },
  })

  return { titles, action }
}

async function generatePost(title: string): Promise<string> {
  const result = await generateText({
    model: getModel(),
    prompt: `Write a blog post starting with "# ${title}"\n\nInclude an introduction, 2-3 sections, and conclusion. Be concise.`,
    maxTokens: 800,
  })
  return result.text
}

async function generatePosts(
  titles: string[],
  mode: 'realtime' | 'batch' = 'realtime'
): Promise<{ posts: string[]; action: Action }> {
  const action = await createAction({
    action: 'generate',
    object: 'BlogPosts',
    objectData: { titles, mode },
    total: titles.length,
  })

  await db.updateAction(action.id, { status: 'active' })

  const posts: string[] = []

  if (mode === 'batch') {
    const batch = createBatch({
      provider: getProvider(),
      model: getModel(),
      metadata: { actionId: action.id },
    })

    titles.forEach((title, i) => {
      batch.add(`Write a blog post starting with "# ${title}"\n\nBe concise.`, {
        customId: `post-${i}`,
        metadata: { title },
      })
    })

    const { completion } = await batch.submit()
    const results = await completion

    for (const result of results) {
      posts.push(result.status === 'completed' ? (result.result as string) : `[Failed]`)
      await db.updateAction(action.id, { progress: posts.length })
    }
  } else {
    for (let i = 0; i < titles.length; i++) {
      const post = await generatePost(titles[i])
      posts.push(post)
      await db.updateAction(action.id, { progress: i + 1 })
    }
  }

  await db.updateAction(action.id, { status: 'completed', result: { count: posts.length } })

  return { posts, action }
}

// ============================================================================
// Tests
// ============================================================================

describe('Blog Generation', () => {
  beforeEach(() => {
    resetContext()
    db = createMemoryProvider()
    capturedEvents = []
    db.on('*', (e) => capturedEvents.push(e))
    configure({ provider: 'openai', model: fixture.model, batchMode: 'immediate' })
    clearBatches()
    configureMemoryAdapter({})
  })

  afterEach(() => {
    resetContext()
    clearBatches()
    db.clear()
  })

  // ==========================================================================
  // Core Pattern Tests
  // ==========================================================================

  describe('Core Pattern: list → write', () => {
    it('generates titles from a topic', async () => {
      const { titles, action } = await generateTitles('building AI products', 3)

      expect(titles).toHaveLength(3)
      titles.forEach((t) => expect(typeof t).toBe('string'))

      // Verify action tracking
      expect(action.status).toBe('completed')
      expect(action.result).toEqual({ titles })
    })

    it('generates a blog post from a title', async () => {
      const title = 'The Future of AI Development'
      const post = await generatePost(title)

      expect(post).toContain(`# ${title}`)
      expect(generateText).toHaveBeenLastCalledWith(
        expect.objectContaining({ model: fixture.model, maxTokens: 800 })
      )
    })

    it('generates multiple posts from titles', async () => {
      const { titles } = await generateTitles('startup growth', 2)
      const { posts, action } = await generatePosts(titles)

      expect(posts).toHaveLength(2)
      posts.forEach((post, i) => {
        expect(post).toContain(`# ${titles[i]}`)
      })

      expect(action.progress).toBe(2)
      expect(action.total).toBe(2)
    })
  })

  // ==========================================================================
  // Action & Event Storage
  // ==========================================================================

  describe('Action & Event Storage', () => {
    it('creates actions with verb conjugation', async () => {
      const { action } = await generateTitles('test topic', 2)

      expect(action.action).toBe('generate')
      expect(action.act).toBe('generates')
      expect(action.activity).toBe('generating')
      expect(action.actor).toBe('test:blog')
    })

    it('tracks action lifecycle timestamps', async () => {
      const { action } = await generateTitles('test', 2)

      const final = await db.getAction(action.id)
      expect(final?.createdAt).toBeInstanceOf(Date)
      expect(final?.startedAt).toBeInstanceOf(Date)
      expect(final?.completedAt).toBeInstanceOf(Date)
      expect(final!.startedAt!.getTime()).toBeGreaterThanOrEqual(final!.createdAt!.getTime())
      expect(final!.completedAt!.getTime()).toBeGreaterThanOrEqual(final!.startedAt!.getTime())
    })

    it('emits events for state transitions', async () => {
      await generateTitles('test', 2)

      const actionEvents = capturedEvents.filter((e) => e.event.startsWith('Action.'))
      const eventTypes = actionEvents.map((e) => e.event)

      expect(eventTypes).toContain('Action.created')
      expect(eventTypes).toContain('Action.started')
      expect(eventTypes).toContain('Action.completed')
    })

    it('stores action result data', async () => {
      const { titles, action } = await generateTitles('AI development', 3)

      const stored = await db.getAction(action.id)
      expect(stored?.result).toEqual({ titles })
      expect(stored?.objectData).toEqual({ topic: 'AI development', count: 3 })
    })

    it('queries actions by status', async () => {
      await generateTitles('topic 1', 2)
      await generateTitles('topic 2', 2)

      const completed = await db.listActions({ status: 'completed' })
      expect(completed.length).toBe(2)
    })

    it('queries events by type pattern', async () => {
      await generateTitles('test', 2)

      const created = await db.listEvents({ event: 'Action.created' })
      const allAction = await db.listEvents({ event: 'Action.*' })

      expect(created.length).toBeGreaterThanOrEqual(1)
      expect(allAction.length).toBeGreaterThanOrEqual(3) // created, started, completed
    })
  })

  // ==========================================================================
  // Realtime Execution
  // ==========================================================================

  describe('Realtime Execution', () => {
    beforeEach(() => {
      configure({ batchMode: 'immediate' })
    })

    it('executes requests immediately', async () => {
      const { titles } = await generateTitles('quick test', 2)

      expect(titles).toHaveLength(2)
      // Nothing was queued as a batch
      expect(getBatches().size).toBe(0)
    })

    it('tracks progress during sequential generation', async () => {
      const titles = ['Post One', 'Post Two']
      const { posts, action } = await generatePosts(titles, 'realtime')

      expect(posts).toHaveLength(2)

      const final = await db.getAction(action.id)
      expect(final?.progress).toBe(2)
      expect(final?.total).toBe(2)
    })
  })

  // ==========================================================================
  // Batch Execution
  // ==========================================================================

  describe('Batch Execution', () => {
    beforeEach(() => {
      configure({ batchMode: 'deferred' })
    })

    it('creates and submits batch jobs', async () => {
      const titles = ['Batch Post 1', 'Batch Post 2']
      const { posts, action } = await generatePosts(titles, 'batch')

      expect(posts.map((post) => post.split('\n')[0])).toEqual(titles.map((title) => `# ${title}`))
      expect(action.result).toEqual({ count: 2 })

      // Verify batch was stored
      const batches = getBatches()
      expect(batches.size).toBe(1)

      const [, batch] = [...batches.entries()][0]
      expect(batch.items).toHaveLength(2)
      expect(batch.status).toBe('completed')
    })

    it('stores batch metadata', async () => {
      const batch = createBatch({
        provider: getProvider(),
        model: getModel(),
        metadata: { task: 'test-batch', timestamp: Date.now() },
      })

      batch.add('Write a test post', { customId: 'test-1' })
      const { job } = await batch.submit()
      await batch.wait()

      const stored = getBatches().get(job.id)
      expect(stored?.options.metadata?.task).toBe('test-batch')
    })
  })

  // ==========================================================================
  // Error Handling
  // ==========================================================================

  describe('Error Handling', () => {
    it('tracks failed actions', async () => {
      const action = await createAction({
        action: 'generate',
        object: 'FailTest',
        total: 1,
      })

      await db.updateAction(action.id, { status: 'active' })

      // Simulate failure
      await db.updateAction(action.id, {
        status: 'failed',
        error: 'Simulated failure',
      })

      const failed = await db.listActions({ status: 'failed' })
      expect(failed).toHaveLength(1)
      expect(failed[0].error).toBe('Simulated failure')

      // Verify failure event
      const failEvents = capturedEvents.filter((e) => e.event === 'Action.failed')
      expect(failEvents.length).toBe(1)
    })

    it('handles invalid model gracefully', async () => {
      configure({ model: 'invalid-model-xyz' })
      // What a provider says about such a model, so that a live run does not ask one either
      const error = { message: 'invalid-model-xyz is not a valid model ID' }
      vi.stubGlobal('fetch', async () => Response.json({ error }, { status: 400 }))

      const action = await createAction({
        action: 'generate',
        object: 'InvalidModelTest',
        total: 1,
      })

      await db.updateAction(action.id, { status: 'active' })

      try {
        await generateObject({
          model: 'invalid-model-xyz',
          schema: { test: 'test' },
          prompt: 'test',
        })
      } catch (e) {
        await db.updateAction(action.id, {
          status: 'failed',
          error: e instanceof Error ? e.message : 'Unknown error',
        })
      } finally {
        vi.unstubAllGlobals()
      }

      const final = await db.getAction(action.id)
      expect(final?.status).toBe('failed')
      expect(final?.error).toBeTruthy()
    })
  })

  // ==========================================================================
  // Database Statistics
  // ==========================================================================

  describe('Database Statistics', () => {
    it('tracks aggregate stats', async () => {
      await generateTitles('stats test 1', 2)
      await generateTitles('stats test 2', 2)

      const stats = db.stats()

      expect(stats.actions.completed).toBe(2)
      expect(stats.events).toBeGreaterThan(0)
    })
  })
})

// ============================================================================
// Live Tests
// ============================================================================

const skipOpenAI = liveSkipReason('OPENAI_API_KEY')
const skipAnthropic = liveSkipReason('ANTHROPIC_API_KEY')
const skipBoth = liveSkipReason('OPENAI_API_KEY+ANTHROPIC_API_KEY')

describe('Blog Generation (Live)', () => {
  beforeEach(() => {
    fixture.enabled = false
    resetContext()
    db = createMemoryProvider()
    clearBatches()
    configureMemoryAdapter({})
  })

  afterEach(() => {
    fixture.enabled = true
    resetContext()
    clearBatches()
    db.clear()
  })

  const single = [
    ['openai', skipOpenAI],
    ['anthropic', skipAnthropic],
  ] as const

  for (const [provider, skipReason] of single) {
    it.skipIf(skipReason)(
      liveTitle(`generates titles and posts with ${provider}`, skipReason),
      async () => {
        configure({ provider, model: DIRECT_MODELS[provider], batchMode: 'immediate' })

        const { titles } = await generateTitles('building AI products', 2)
        expect(titles).toHaveLength(2)

        const { posts } = await generatePosts(titles)
        posts.forEach((post, i) => {
          expect(post).toContain(`# ${titles[i]}`)
          expect(post.length).toBeGreaterThan(200)
        })
      },
      120000
    )

    it.skipIf(skipReason)(
      liveTitle(`generates a batch of posts with ${provider}`, skipReason),
      async () => {
        configure({ provider, model: MODELS[provider], batchMode: 'deferred' })

        const { posts } = await generatePosts(['Batch Post 1', 'Batch Post 2'], 'batch')
        expect(posts[0]).toContain('# Batch Post 1')
        expect(posts[1]).toContain('# Batch Post 2')
      },
      120000
    )
  }

  it.skipIf(skipBoth)(
    liveTitle('switches providers mid-workflow', skipBoth),
    async () => {
      // Generate titles with OpenAI
      configure({ provider: 'openai', model: DIRECT_MODELS.openai })
      const { titles } = await generateTitles('cross-provider test', 2)

      // Generate posts with Anthropic
      const posts = await withContext(
        { provider: 'anthropic', model: DIRECT_MODELS.anthropic },
        async () => {
          expect(getProvider()).toBe('anthropic')
          return Promise.all(titles.slice(0, 1).map(generatePost))
        }
      )

      expect(posts).toHaveLength(1)
      expect(getProvider()).toBe('openai') // restored
    },
    60000
  )

  it.skipIf(skipBoth)(
    liveTitle('runs providers in parallel', skipBoth),
    async () => {
      const [openaiResult, anthropicResult] = await Promise.all([
        withContext({ provider: 'openai', model: DIRECT_MODELS.openai }, () =>
          generateTitles('OpenAI parallel', 2)
        ),
        withContext({ provider: 'anthropic', model: DIRECT_MODELS.anthropic }, () =>
          generateTitles('Anthropic parallel', 2)
        ),
      ])

      expect(openaiResult.titles).toHaveLength(2)
      expect(anthropicResult.titles).toHaveLength(2)
    },
    60000
  )
})
