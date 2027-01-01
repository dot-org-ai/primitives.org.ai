/**
 * Offline tests for the path from a generation call to a language model and back.
 *
 * The live suites judge what a real model answers. These cover the parts that are ours: model
 * lookup, the schema sent to the model, parsing and validation of its reply, streaming, and the
 * functions built on top. The AI SDK runs for real on its mock language model.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV3 } from 'ai/test'
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider'
import { z } from 'zod'
import {
  AI,
  ai,
  decide,
  define,
  functions,
  generateObject,
  generateText,
  is,
  list,
  resetGlobalRegistry,
  streamObject,
  streamText,
  write,
} from '../src/index.js'
import type * as aiProvidersModule from 'ai-providers'

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}
const finishReason = { unified: 'stop' as const, raw: 'stop' }

const fixture = vi.hoisted(() => ({
  /** What the model answers. An object is sent as JSON. */
  reply: '' as unknown,
  /** Model names that were looked up. */
  names: [] as string[],
  calls: [] as unknown[],
}))

const calls = fixture.calls as LanguageModelV3CallOptions[]

function replyText() {
  return typeof fixture.reply === 'string' ? fixture.reply : JSON.stringify(fixture.reply)
}

function createFixtureModel() {
  return new MockLanguageModelV3({
    doGenerate: async (options) => {
      calls.push(options)
      return {
        content: [{ type: 'text', text: replyText() }],
        finishReason,
        usage,
        warnings: [],
      }
    },
    doStream: async (options) => {
      calls.push(options)
      const deltas = replyText().match(/.{1,8}/gs) ?? []
      const parts: LanguageModelV3StreamPart[] = [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: '1' },
        ...deltas.map((delta) => ({ type: 'text-delta' as const, id: '1', delta })),
        { type: 'text-end', id: '1' },
        { type: 'finish', finishReason, usage },
      ]
      return {
        stream: new ReadableStream({
          start(controller) {
            parts.forEach((part) => controller.enqueue(part))
            controller.close()
          },
        }),
      }
    },
  })
}

vi.mock('ai-providers', async (importActual) => ({
  ...(await importActual<typeof aiProvidersModule>()),
  model: async (name: string) => {
    fixture.names.push(name)
    return createFixtureModel()
  },
}))

/** The JSON schema of the last call. */
function sentSchema() {
  const format = calls.at(-1)?.responseFormat
  return format?.type === 'json' ? format.schema : undefined
}

beforeEach(() => {
  fixture.reply = ''
  fixture.names.length = 0
  calls.length = 0
  resetGlobalRegistry()
  functions.clear()
})

describe('generateObject', () => {
  it('sends a simple schema as JSON schema and returns the parsed reply', async () => {
    fixture.reply = { style: 'pirate', tags: ['sea'], count: 2 }

    const { object } = await generateObject({
      model: 'sonnet',
      schema: { style: 'pirate | robot', tags: ['Tags'], count: 'How many? (number)' },
      system: 'Be brief.',
      prompt: 'Pick a style',
    })

    expect(object).toEqual(fixture.reply)
    expect(fixture.names).toEqual(['sonnet'])
    expect(sentSchema()).toMatchObject({
      type: 'object',
      properties: {
        style: { enum: ['pirate', 'robot'] },
        tags: { type: 'array', items: { type: 'string' } },
        count: { type: 'number' },
      },
    })
    expect(JSON.stringify(calls[0]!.prompt)).toContain('Pick a style')
    expect(JSON.stringify(calls[0]!.prompt)).toContain('Be brief.')
  })

  it('accepts a Zod schema and a model instance', async () => {
    fixture.reply = { valid: true }

    const { object } = await generateObject({
      model: createFixtureModel(),
      schema: z.object({ valid: z.boolean() }),
      prompt: 'Is it valid?',
    })

    expect(object).toEqual({ valid: true })
    expect(fixture.names).toEqual([])
  })

  it.each([
    ['a value outside the enum', { sentiment: 'furious' }],
    ['text that is not JSON', 'It is positive.'],
  ])('rejects %s', async (_, reply) => {
    fixture.reply = reply

    await expect(
      generateObject({
        model: 'sonnet',
        schema: { sentiment: 'positive | negative' },
        prompt: 'Judge',
      })
    ).rejects.toThrow('No object generated')
  })
})

describe('generateText', () => {
  it('passes messages and options to the model', async () => {
    fixture.reply = 'Your name is Alice.'

    const { text } = await generateText({
      model: 'haiku',
      messages: [
        { role: 'user', content: 'My name is Alice.' },
        { role: 'assistant', content: 'Hello.' },
        { role: 'user', content: 'What is my name?' },
      ],
      temperature: 0.2,
    })

    expect(text).toBe('Your name is Alice.')
    expect(calls[0]!.prompt.map((message) => message.role)).toEqual(['user', 'assistant', 'user'])
    expect(calls[0]!.temperature).toBe(0.2)
  })
})

describe('streaming', () => {
  it('streams text in chunks', async () => {
    fixture.reply = 'A story about a lighthouse.'

    const { textStream } = await streamText({ model: 'sonnet', prompt: 'Tell a story' })
    const chunks: string[] = []
    for await (const chunk of textStream) chunks.push(chunk)

    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.join('')).toBe(fixture.reply)
  })

  it('streams partial objects that end with the full object', async () => {
    fixture.reply = { title: 'Lighthouse', body: 'It stood on the rocks.' }

    const { partialObjectStream } = await streamObject({
      model: 'sonnet',
      schema: { title: 'Title', body: 'Body' },
      prompt: 'Write',
    })
    const partials: unknown[] = []
    for await (const partial of partialObjectStream) partials.push(partial)

    expect(partials.length).toBeGreaterThan(1)
    expect(partials.at(-1)).toEqual(fixture.reply)
  })

  it('streams an AIPromise and still resolves its result', async () => {
    fixture.reply = 'Hello from the fixture.'

    const stream = write`a greeting`.stream()
    let text = ''
    for await (const chunk of stream.textStream) text += chunk

    expect(text).toBe(fixture.reply)
    expect(await stream.result).toBe(fixture.reply)
  })
})

describe('template functions', () => {
  it('list returns the items, in order', async () => {
    fixture.reply = { items: ['red', 'green', 'blue'] }

    expect(await list`exactly ${3} colors`).toEqual(['red', 'green', 'blue'])
    expect(JSON.stringify(calls[0]!.prompt)).toContain('exactly 3 colors')
  })

  it.each([true, false])('is returns the boolean answer %s', async (answer) => {
    fixture.reply = { answer: String(answer) }

    expect(await is`red a color`).toBe(answer)
  })

  it('infers the schema from the fields that are read, in one model call', async () => {
    fixture.reply = { summary: 'Short', score: 'high' }

    const { summary, score } = ai`review this` as unknown as Record<string, Promise<string>>

    expect(await Promise.all([summary, score])).toEqual(['Short', 'high'])
    expect(Object.keys(sentSchema()?.properties ?? {})).toEqual(
      expect.arrayContaining(['summary', 'score'])
    )
    expect(calls).toHaveLength(1)
  })

  it('asks the model again after a failure', async () => {
    const promise = is`red a color`
    fixture.reply = 'not JSON'
    await expect(promise.resolve()).rejects.toThrow('No object generated')

    fixture.reply = { answer: 'true' }
    expect(await promise.resolve()).toBe(true)
  })

  it('decide returns the chosen option itself', async () => {
    fixture.reply = { chosenIndex: '2', reasoning: 'Shorter' }
    const options = [{ headline: 'Long headline' }, { headline: 'Short' }] as const

    expect(await decide`better headline`(...options)).toBe(options[1])
  })
})

describe('functions defined by schema or by name', () => {
  it('AI() returns the object that its schema describes', async () => {
    const client = AI({
      profile: { user: { name: 'Name' }, theme: 'light | dark', active: 'Active? (boolean)' },
    })
    fixture.reply = { user: { name: 'Alice' }, theme: 'dark', active: true }

    expect(await client.profile('Alice, dark mode')).toEqual(fixture.reply)
    expect(sentSchema()).toMatchObject({
      properties: {
        user: { type: 'object', properties: { name: { type: 'string' } } },
        theme: { enum: ['light', 'dark'] },
        active: { type: 'boolean' },
      },
    })
  })

  it('a generative function fills its prompt template', async () => {
    const analyze = define.generative({
      name: 'analyze',
      args: { text: 'Text to analyze' },
      output: 'object',
      returnType: { sentiment: 'positive | negative', confidence: 'Confidence (number)' },
      promptTemplate: 'Analyze the sentiment of: {{text}}',
    })
    fixture.reply = { sentiment: 'positive', confidence: 0.9 }

    expect(await analyze.call({ text: 'I love this!' })).toEqual(fixture.reply)
    expect(JSON.stringify(calls[0]!.prompt)).toContain('Analyze the sentiment of: I love this!')
  })
})
