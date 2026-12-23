/**
 * AIPromise - Promise pipelining for AI functions
 *
 * This enables:
 * - Property access tracking for dynamic schema inference
 * - Promise pipelining without await
 * - Magical .map() for batch processing
 * - Dependency graph resolution
 *
 * @example
 * ```ts
 * // Dynamic schema from destructuring
 * const { summary, keyPoints, conclusion } = ai`write about ${topic}`
 *
 * // Pipeline without await
 * const isValid = is`${conclusion} is solid given ${keyPoints}`
 *
 * // Batch process with map
 * const ideas = list`startup ideas`
 * const evaluated = await ideas.map(idea => ({
 *   idea,
 *   viable: is`${idea} is viable`,
 *   market: ai`market size for ${idea}`,
 * }))
 *
 * // Only await at the end
 * if (await isValid) { ... }
 * ```
 *
 * @packageDocumentation
 */

import { generateObject, streamObject, streamText } from './generate.js'
import { completeText, streamEnd } from './output-limit.js'
import { shareStream } from './shared-stream.js'
import type { SimpleSchema } from './schema.js'
import type { FunctionOptions } from './template.js'
import {
  isInRecordingMode,
  captureOperation,
  createBatchMap,
  BatchMapPromise,
  type Answers,
  type BatchMapOptions,
} from './batch-map.js'
import {
  createPlaceholder,
  assertFilled,
  fill,
  notSettled,
  orLater,
  placeholdersIn,
  promisesIn,
  promptText,
  settle,
} from './prompt.js'

// ============================================================================
// Streaming Types
// ============================================================================

/**
 * Options for streaming
 */
export interface StreamOptions {
  /** Abort signal for cancellation */
  abortSignal?: AbortSignal
}

/**
 * Streaming result wrapper that provides both AsyncIterable interface
 * and access to the final result
 */
export interface StreamingAIPromise<T>
  extends AsyncIterable<T extends string ? string : Partial<T>> {
  /** Stream of text chunks (for text generation) */
  textStream: AsyncIterable<string>
  /** Stream of partial objects (for object generation) */
  partialObjectStream: AsyncIterable<Partial<T>>
  /** Promise that resolves to the final complete result */
  result: Promise<T>
  /** Promise interface - then() */
  then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2>
}

// ============================================================================
// Types
// ============================================================================

/** Symbol to identify AIPromise instances */
export const AI_PROMISE_SYMBOL = Symbol.for('ai-promise')

/** Symbol to get the raw AIPromise from a proxy */
export const RAW_PROMISE_SYMBOL = Symbol.for('ai-promise-raw')

/** Recording mode for map() */
export const RECORDING_MODE = Symbol.for('ai-promise-recording')

/** Dependency tracking */
interface Dependency {
  promise: AIPromise<unknown>
  path: string[]
  /** What the prompt has in its place. Without it: `${dep_0}` by position, or `${path}`. */
  placeholder?: string
}

/** The fields that were read, and the fields that were read of them */
type Fields = Map<string, Fields>

/** What a function asks of the model, and what it makes of the answer, however it is called */
export interface ResultRules {
  /** The schema, given the fields that the caller reads. It replaces the inferred one. */
  schema: (accessedProps: ReadonlySet<string>) => SimpleSchema
  /** The value for what the model generated. `done` is false for a part of a stream. */
  finish: (generated: unknown, done: boolean) => unknown
}

/** Options for AIPromise creation */
export interface AIPromiseOptions extends FunctionOptions {
  /** The type of generation */
  type?: 'text' | 'object' | 'list' | 'lists' | 'boolean' | 'extract'
  /** Base schema (can be extended by property access) */
  baseSchema?: SimpleSchema
  /** Fixed rules for the schema and the result */
  rules?: ResultRules
  /** Parent promise this was derived from */
  parent?: AIPromise<unknown>
  /** Property path from parent */
  propertyPath?: string[]
}

// ============================================================================
// AIPromise Implementation
// ============================================================================

/**
 * AIPromise - Promise wrapper for AI functions
 *
 * Acts as both a Promise AND a stub that:
 * - Tracks property accesses for dynamic schema inference
 * - Records dependencies for promise pipelining
 * - Supports .map() for batch processing
 */
export class AIPromise<T> implements PromiseLike<T> {
  /** Marker to identify AIPromise instances */
  readonly [AI_PROMISE_SYMBOL] = true

  /** The prompt that will generate this value */
  private _prompt: string

  /** Options for generation */
  private _options: AIPromiseOptions

  /** Properties accessed on this promise (for schema inference) */
  private _accessedProps = new Set<string>()

  /** The same with the properties accessed on those, which each new promise for a field shares */
  private _fields: Fields = new Map()

  /** Property path from parent (for nested access) */
  private _propertyPath: string[]

  /** Parent promise (if this is a property access) */
  private _parent: AIPromise<unknown> | null

  /** Dependencies (other AIPromises used in our prompt) */
  private _dependencies: Dependency[] = []

  /** Cached resolver promise */
  private _resolver: Promise<T> | null = null

  /** Resolution in progress, shared by every caller of resolve() */
  private _resolution: Promise<T> | null = null

  /** Resolved value (cached after first resolution) */
  private _resolvedValue: T | undefined

  /** Whether this promise has been resolved */
  private _isResolved = false

  /** Whether we're in recording mode */
  private _isRecording = false

  /** For an operation of `.map()`: who asks the model for it, so that only one does */
  private _asker: 'callback' | 'map' | undefined

  /** Whether a failure stays until the map is done, so that nobody asks again meanwhile */
  private _keepsFailure = false

  /** Whether somebody waits for the value with then(), and so gets a failure for good */
  private _isAwaited = false

  /** The promises of the fields that were read of an operation of `.map()` */
  private _fieldPromises: AIPromise<unknown>[] = []

  /** For an operation of `.map()` with a stream, which gives the value */
  private _untilAnswered: (() => Promise<void>) | undefined

  constructor(prompt: string, options: AIPromiseOptions = {}) {
    this._prompt = prompt
    this._options = options
    this._propertyPath = options.propertyPath || []
    this._parent = options.parent || null

    // Return a proxy that intercepts property access
    return new Proxy(this, PROXY_HANDLERS) as AIPromise<T>
  }

  /** Get the prompt */
  get prompt(): string {
    return this._prompt
  }

  /** Get the property path */
  get path(): string[] {
    return this._propertyPath
  }

  /** Check if resolved */
  get isResolved(): boolean {
    return this._isResolved
  }

  /** Get accessed properties */
  get accessedProps(): Set<string> {
    return this._accessedProps
  }

  /**
   * Add a dependency (another AIPromise used in this one's prompt)
   *
   * @param placeholder - What the prompt has in its place. By default `${dep_0}`, with the number of
   *   this dependency, or `${path}` if it has a path.
   */
  addDependency(promise: AIPromise<unknown>, path: string[] = [], placeholder?: string): void {
    this._dependencies.push({ promise, path, ...(placeholder !== undefined && { placeholder }) })
  }

  /** A template or a text that is not for an AI function cannot wait for the value */
  [Symbol.toPrimitive](): never {
    throw notSettled()
  }

  /**
   * Resolve this promise
   *
   * Callers that arrive while the model is answering share its answer, so reading several
   * properties of one promise makes one model call. A failure is not kept: resolving again retries.
   */
  async resolve(): Promise<T> {
    if (this._isResolved) {
      return this._resolvedValue as T
    }
    this._asker ??= 'callback'
    this._resolution ??= this._generate().finally(() => {
      if (!this._keepsFailure || this._isResolved) this._resolution = null
    })
    return this._resolution
  }

  /** Get the value from the parent promise or from the model */
  private async _generate(): Promise<T> {
    // If this is a property access on a parent, resolve the parent first
    if (this._parent) {
      const parentValue = await this._parent.resolve()
      // The parent has the value of its own path
      const ownPath = this._propertyPath.slice(this._parent.path.length)
      const value = getNestedValue(parentValue, ownPath)
      this._resolvedValue = value as T
      this._isResolved = true
      return this._resolvedValue
    }

    if (this._untilAnswered) {
      await this._untilAnswered()
      return this._resolvedValue as T
    }

    const finalPrompt = await this._fillPrompt()

    // Build schema from accessed properties
    const schema = this._buildSchema()

    // Generate the result
    const result = await generateObject({
      model: this._options.model || 'sonnet',
      schema,
      prompt: finalPrompt,
      ...(this._options.system !== undefined && { system: this._options.system }),
      ...(this._options.temperature !== undefined && { temperature: this._options.temperature }),
      ...(this._options.maxTokens !== undefined && { maxTokens: this._options.maxTokens }),
    })

    return this._accept(result.object)
  }

  /** Take what the model generated as the answer of this promise */
  private _accept(generated: unknown): T {
    // Extract the value based on type
    // Type assertions here are safe because:
    // 1. Runtime type checking validates the response structure
    // 2. The type parameter T corresponds to the expected output type for each mode
    let value = generated as T
    if (
      this._options.type === 'text' &&
      typeof value === 'object' &&
      value !== null &&
      'text' in value
    ) {
      value = (value as { text: T }).text
    } else if (
      this._options.type === 'boolean' &&
      typeof value === 'object' &&
      value !== null &&
      'answer' in value
    ) {
      const answer = (value as { answer: string | boolean }).answer
      // When type === 'boolean', T is constrained to boolean at the call site.
      // TypeScript can't express this dependent relationship, so we use a simple cast.
      // Runtime validation: answer is verified to be 'true', 'false', or boolean.
      const booleanValue = answer === 'true' || answer === true
      value = booleanValue as T
    } else if (
      (this._options.type === 'list' || this._options.type === 'extract') &&
      typeof value === 'object' &&
      value !== null &&
      'items' in value
    ) {
      value = (value as { items: T }).items
    }
    if (this._options.rules) value = this._options.rules.finish(value, true) as T

    this._resolvedValue = value
    this._isResolved = true

    return this._resolvedValue
  }

  /** The prompt with the values of its dependencies. Throws if one is missing. */
  private async _fillPrompt(): Promise<string> {
    const own = placeholdersIn(this._prompt)
    const texts = new Map<string, string>()
    for (const [i, { promise, path, placeholder }] of this._dependencies.entries()) {
      const text = promptText(await settle(promise))
      const byPosition = [own[i], `\${${path.length > 0 ? path.join('.') : `dep_${i}`}}`]
      for (const key of placeholder === undefined ? byPosition : [placeholder]) {
        if (key !== undefined && !texts.has(key)) texts.set(key, text)
      }
    }
    const prompt = fill(this._prompt, texts)
    assertFilled(prompt)
    return prompt
  }

  /**
   * Build schema from accessed properties and base schema
   */
  private _buildSchema(): SimpleSchema {
    if (this._options.rules) return this._options.rules.schema(this._accessedProps)
    const baseSchema = this._options.baseSchema || {}

    const isList = this._options.type === 'list' || this._options.type === 'extract'
    const item = isList ? itemFields(this._fields) : undefined

    // If no properties accessed, use base schema or infer from type. An item is not a property.
    if (this._accessedProps.size === 0 || item) {
      if (typeof baseSchema === 'object' && Object.keys(baseSchema).length > 0) {
        return baseSchema
      }

      // Infer from type
      switch (this._options.type) {
        case 'list':
          return { items: [item?.size ? inferSchema(item) : 'List items'] }
        case 'extract':
          return {
            items: [
              item?.size
                ? inferSchema(item)
                : 'Array of extracted items as strings - extract ALL matching items from the text',
            ],
          }
        case 'lists':
          return { categories: ['Category names'], data: 'JSON object with categorized lists' }
        case 'boolean':
          return { answer: 'true | false' }
        case 'text':
          return { text: 'The generated text' }
        default:
          return { result: 'The result' }
      }
    }

    return inferSchema(this._fields, baseSchema)
  }

  /**
   * Map over array results - automatically batches operations!
   *
   * When you map over a list, the operations are captured and
   * automatically batched when resolved. Uses provider batch APIs
   * for cost savings (50% discount) when beneficial.
   *
   * @example
   * ```ts
   * // Simple map - each title becomes a blog post
   * const titles = await list`10 blog post titles`
   * const posts = titles.map(title => write`blog post: # ${title}`)
   * console.log(await posts) // 10 blog posts via batch API
   *
   * // Complex map - multiple operations per item
   * const ideas = await list`startup ideas`
   * const evaluated = await ideas.map(idea => ({
   *   idea,
   *   viable: is`${idea} is viable`,
   *   market: ai`market size for ${idea}`,
   * }))
   * ```
   */
  map<U>(
    callback: (item: T extends (infer I)[] ? I : T, index: number) => U
  ): BatchMapPromise<Answers<U>> {
    return this._mapWith(callback, {})
  }

  private _mapWith<U>(
    callback: (item: T extends (infer I)[] ? I : T, index: number) => U,
    options: BatchMapOptions
  ): BatchMapPromise<Answers<U>> {
    // Create a wrapper that resolves this promise first, then maps
    const mapPromise = new BatchMapPromise<Answers<U>>([], [], options)
    /** The map of the list, which a second run goes on with */
    let actual: BatchMapPromise<Answers<U>> | undefined

    // Override the resolve to first get the list items
    Object.defineProperty(mapPromise, 'resolve', {
      value: async (): Promise<Answers<U>[]> => {
        const items = await this.resolve()
        if (!Array.isArray(items)) {
          throw new Error('Cannot map over non-array result')
        }
        actual ??= createBatchMap(items as (T extends (infer I)[] ? I : T)[], callback, options)
        return actual.resolve()
      },
      writable: true,
      configurable: true,
    })

    return mapPromise
  }

  /**
   * Map with explicit batch options
   *
   * @example
   * ```ts
   * // Force immediate execution (no batch API)
   * const posts = titles.mapImmediate(title => write`blog post: ${title}`)
   *
   * // Force batch API (even for small lists)
   * const posts = titles.mapDeferred(title => write`blog post: ${title}`)
   * ```
   */
  mapImmediate<U>(
    callback: (item: T extends (infer I)[] ? I : T, index: number) => U
  ): BatchMapPromise<Answers<U>> {
    return this._mapWith(callback, { immediate: true })
  }

  mapDeferred<U>(
    callback: (item: T extends (infer I)[] ? I : T, index: number) => U
  ): BatchMapPromise<Answers<U>> {
    return this._mapWith(callback, { deferred: true })
  }

  /**
   * ForEach with automatic batching
   *
   * @example
   * ```ts
   * await list`startup ideas`.forEach(async idea => {
   *   console.log(await is`${idea} is viable`)
   * })
   * ```
   */
  async forEach(
    callback: (item: T extends (infer I)[] ? I : T, index: number) => void | Promise<void>
  ): Promise<void> {
    const items = await this.resolve()
    if (Array.isArray(items)) {
      for (let i = 0; i < items.length; i++) {
        await callback(items[i], i)
      }
    } else {
      // When T is not an array, the conditional type T extends (infer I)[] ? I : T resolves to T
      await callback(items as T extends (infer I)[] ? I : T, 0)
    }
  }

  /**
   * Async iterator support with smart batching
   */
  async *[Symbol.asyncIterator](): AsyncIterator<T extends (infer I)[] ? I : T> {
    const items = await this.resolve()
    if (Array.isArray(items)) {
      for (const item of items) {
        // Each array item is the inferred element type I when T extends I[]
        yield item as T extends (infer I)[] ? I : T
      }
    } else {
      // When T is not an array, the item type is T itself
      yield items as T extends (infer I)[] ? I : T
    }
  }

  /**
   * Stream the AI generation - returns chunks as they arrive
   *
   * For text generation, yields string chunks.
   * For object generation, yields partial objects as they build up.
   * For list generation, yields items as they're generated.
   *
   * @example
   * ```ts
   * // Text streaming
   * const stream = write`Write a story`.stream()
   * for await (const chunk of stream.textStream) {
   *   process.stdout.write(chunk)
   * }
   *
   * // Object streaming with partial updates
   * const stream = ai`Generate a recipe`.stream()
   * for await (const partial of stream.partialObjectStream) {
   *   console.log('Building:', partial)
   * }
   *
   * // Get final result after streaming
   * const finalResult = await stream.result
   *
   * // Read a stream as often as you like: each reader gets all of it, from one request. It stops when
   * // all readers stopped, and so does the request to the model. Then the result and later readers get
   * // an error.
   * ```
   */
  stream(options?: StreamOptions): StreamingAIPromise<T> {
    return createStreamingAIPromise(this, options)
  }

  /**
   * Promise interface - then()
   */
  then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    if (!this._resolver) {
      // Before the next microtask, when a map may already collect what to ask
      const root = getRoot(this as AIPromise<unknown>)
      if (!root._isResolved) {
        root._asker ??= 'callback'
        root._isAwaited = true
      }
      // Schedule batch resolution on next microtask
      this._resolver = new Promise<T>((resolve, reject) => {
        queueMicrotask(async () => {
          try {
            const value = await this.resolve()
            resolve(value)
          } catch (error) {
            reject(error)
          }
        })
      })
    }

    return this._resolver.then(onfulfilled, onrejected)
  }

  /**
   * Promise interface - catch()
   */
  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null
  ): Promise<T | TResult> {
    return this.then(null, onrejected)
  }

  /**
   * Promise interface - finally()
   */
  finally(onfinally?: (() => void) | null): Promise<T> {
    return this.then(
      (value) => {
        onfinally?.()
        return value
      },
      (reason) => {
        onfinally?.()
        throw reason
      }
    )
  }
}

// ============================================================================
// Proxy Handlers
// ============================================================================

/** What JSON.stringify(), React and test tools read of every object. It is no use of a field. */
const PROBED = new Set(['toJSON', '$$typeof'])

/** Whether a schema has a field at a path. The items of a list have the schema of the first. */
function isInSchema(schema: unknown, path: string[]): boolean {
  let current = schema
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return false
    if (Array.isArray(current)) current = current[0]
    else if (Object.hasOwn(current, key)) current = (current as Record<string, unknown>)[key]
    else return false
  }
  return true
}

const PROXY_HANDLERS: ProxyHandler<AIPromise<unknown>> = {
  get(target, prop: string | symbol, _receiver) {
    // Handle symbols
    if (typeof prop === 'symbol') {
      if (prop === AI_PROMISE_SYMBOL) return true
      if (prop === RAW_PROMISE_SYMBOL) return target
      if (prop === Symbol.asyncIterator) return target[Symbol.asyncIterator].bind(target)
      return (target as unknown as Record<symbol, unknown>)[prop]
    }

    // Handle promise methods
    if (prop === 'then' || prop === 'catch' || prop === 'finally') {
      const method = (target as unknown as Record<string, (...args: unknown[]) => unknown>)[prop]
      return method?.bind(target)
    }

    // Handle AIPromise methods
    if (
      prop === 'map' ||
      prop === 'forEach' ||
      prop === 'resolve' ||
      prop === 'stream' ||
      prop === 'addDependency' ||
      prop === 'mapImmediate' ||
      prop === 'mapDeferred'
    ) {
      const method = (target as unknown as Record<string, (...args: unknown[]) => unknown>)[prop]
      return method?.bind(target)
    }

    // Handle internal properties
    if (
      prop.startsWith('_') ||
      prop === 'prompt' ||
      prop === 'path' ||
      prop === 'isResolved' ||
      prop === 'accessedProps'
    ) {
      return (target as unknown as Record<string, unknown>)[prop]
    }

    const isOfObject = Object.hasOwn(Object.prototype, prop)
    if (
      (isOfObject || PROBED.has(prop)) &&
      !isInSchema(target['_options'].baseSchema, [...target.path, prop])
    ) {
      // Which throws, because there is no text yet
      if (prop === 'toString' || prop === 'toLocaleString') return target[Symbol.toPrimitive]
      return isOfObject ? (target as unknown as Record<string, unknown>)[prop] : undefined
    }

    // Track property access for schema inference
    target.accessedProps.add(prop)
    const fields: Fields = target['_fields'].get(prop) ?? new Map()
    target['_fields'].set(prop, fields)

    // Return a new AIPromise for the property path
    const field = new AIPromise<unknown>(target.prompt, {
      ...target['_options'],
      parent: target,
      propertyPath: [...target.path, prop],
    })
    getRawPromise(field)['_fields'] = fields
    const root = getRoot(target)
    if (root['_keepsFailure']) root['_fieldPromises'].push(getRawPromise(field))
    return field
  },

  // Prevent mutation
  set() {
    throw new Error('AIPromise properties are read-only')
  },

  deleteProperty() {
    throw new Error('AIPromise properties cannot be deleted')
  },

  // Handle function calls (for chained methods)
  apply(target, _thisArg, args) {
    // If the target is callable (e.g., from a template function), call it
    const call = (target as unknown as Record<string, unknown>)['_call']
    if (typeof call === 'function') {
      return (call as (...args: unknown[]) => unknown)(...args)
    }
    throw new Error('AIPromise is not callable')
  },
}

// ============================================================================
// Helper Functions
// ============================================================================

/** The fields read of the items of a list, or undefined if the fields are not those of a list */
function itemFields(fields: Fields): Fields | undefined {
  const items = [...fields].filter(([name]) => /^\d+$/.test(name))
  const others = [...fields.keys()].filter((name) => !/^\d+$|^length$/.test(name))
  if (items.length === 0 || others.length > 0) return undefined
  const merged: Fields = new Map()
  const merge = (into: Fields, from: Fields): void => {
    for (const [name, inner] of from) {
      const known = into.get(name) ?? new Map()
      into.set(name, known)
      merge(known, inner)
    }
  }
  for (const [, inner] of items) merge(merged, inner)
  return merged
}

/** A schema for the fields that were read. The type of each comes from its use and its name. */
function inferSchema(fields: Fields, baseSchema: SimpleSchema = {}): SimpleSchema {
  const schema: { [key: string]: SimpleSchema } = {}
  for (const [prop, inner] of fields) {
    const base =
      typeof baseSchema === 'object' &&
      !Array.isArray(baseSchema) &&
      Object.hasOwn(baseSchema, prop)
        ? (baseSchema as { [key: string]: SimpleSchema })[prop]
        : undefined
    const item = itemFields(inner)
    if (base !== undefined) schema[prop] = base
    else if (item) schema[prop] = [item.size > 0 ? inferSchema(item) : `List of ${prop}`]
    else if ([...inner.keys()].some((name) => name !== 'length')) schema[prop] = inferSchema(inner)
    else schema[prop] = inferFromName(prop)
  }
  return schema
}

function inferFromName(prop: string): SimpleSchema {
  const name = prop.toLowerCase()
  const has = (...parts: string[]) => parts.some((part) => name.includes(part))
  if (name.endsWith('s') || has('list', 'items', 'array')) return [`List of ${prop}`]
  if (has('is', 'has', 'can', 'should')) return `Whether ${prop} (true/false)`
  if (has('count', 'number', 'total', 'amount')) return `The ${prop} (number)`
  return `The ${prop}`
}

/** The promise that asks the model, for a promise of one of its fields */
function getRoot(promise: AIPromise<unknown>): AIPromise<unknown> {
  let root = getRawPromise(promise)
  while (root['_parent']) root = getRawPromise(root['_parent'])
  return root
}

/**
 * Get a nested value from an object by path
 */
function getNestedValue(obj: unknown, path: string[]): unknown {
  let current = obj
  for (const key of path) {
    if (current === null || current === undefined) return undefined
    if (key === '__item__') continue // Skip internal markers
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

/**
 * Check if a value is an AIPromise
 */
export function isAIPromise(value: unknown): value is AIPromise<unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    AI_PROMISE_SYMBOL in value &&
    (value as Record<symbol, unknown>)[AI_PROMISE_SYMBOL] === true
  )
}

/**
 * Get the raw AIPromise from a proxied value
 */
export function getRawPromise<T>(value: AIPromise<T>): AIPromise<T> {
  const raw = (value as unknown as Record<symbol, AIPromise<T> | undefined>)[RAW_PROMISE_SYMBOL]
  return raw ?? value
}

// ============================================================================
// Factory Functions
// ============================================================================

/**
 * Create an AIPromise for text generation
 */
export function createTextPromise(prompt: string, options?: FunctionOptions): AIPromise<string> {
  return new AIPromise<string>(prompt, { ...options, type: 'text' })
}

/**
 * Create an AIPromise for object generation with dynamic schema
 */
export function createObjectPromise<T = unknown>(
  prompt: string,
  options?: FunctionOptions
): AIPromise<T> {
  return new AIPromise<T>(prompt, { ...options, type: 'object' })
}

/**
 * Create an AIPromise for list generation
 */
export function createListPromise(prompt: string, options?: FunctionOptions): AIPromise<string[]> {
  return new AIPromise<string[]>(prompt, { ...options, type: 'list' })
}

/**
 * Create an AIPromise for multiple lists generation
 */
export function createListsPromise(
  prompt: string,
  options?: FunctionOptions
): AIPromise<Record<string, string[]>> {
  return new AIPromise<Record<string, string[]>>(prompt, { ...options, type: 'lists' })
}

/**
 * Create an AIPromise for boolean/is check
 */
export function createBooleanPromise(
  prompt: string,
  options?: FunctionOptions
): AIPromise<boolean> {
  return new AIPromise<boolean>(prompt, { ...options, type: 'boolean' })
}

/**
 * Create an AIPromise for extraction
 */
export function createExtractPromise<T = unknown>(
  prompt: string,
  options?: FunctionOptions
): AIPromise<T[]> {
  return new AIPromise<T[]>(prompt, { ...options, type: 'extract' })
}

// ============================================================================
// Template Tag Helpers
// ============================================================================

/**
 * Parse template literals and track AIPromise dependencies
 */
export function parseTemplateWithDependencies(
  strings: TemplateStringsArray,
  ...values: unknown[]
): { prompt: string; dependencies: Dependency[] } {
  const dependencies: Dependency[] = []
  let prompt = strings[0] ?? ''

  for (const [i, given] of values.entries()) {
    const text = promisesIn(given).length === 0 ? orLater(() => promptText(given)) : undefined
    if (typeof text === 'string') {
      prompt += text
    } else {
      // The failure of promptText(), if that is what it gave
      const value = text ?? given
      const promises = promisesIn(value)
      // A rejection is reported when the prompt needs the value
      for (const each of promises) if (each instanceof Promise) each.catch(() => {})
      const promise = isAIPromise(value) ? getRawPromise(value) : laterValue(value)
      const placeholder = createPlaceholder(`dep_${dependencies.length}`)
      dependencies.push({ promise, path: isAIPromise(value) ? promise.path : [], placeholder })
      prompt += placeholder
    }
    prompt += strings[i + 1] ?? ''
  }

  return { prompt, dependencies }
}

/** A value with promises in it, or another thenable. Only `_fillPrompt` reads it, with settle(). */
const laterValue = (value: unknown): AIPromise<unknown> => value as AIPromise<unknown>

/**
 * An AIPromise for a prompt with dependencies. In the callback of `.map()` it is also one of the
 * operations of the batch.
 */
export function createPromptPromise<T>(
  { prompt, dependencies }: { prompt: string; dependencies: Dependency[] },
  options: AIPromiseOptions
): AIPromise<T> {
  const promise = new AIPromise<T>(prompt, options)
  for (const { promise: other, path, placeholder } of dependencies) {
    promise.addDependency(other, path, placeholder)
  }

  if (isInRecordingMode()) {
    const { type, rules } = options
    const raw = getRawPromise(promise)
    raw['_keepsFailure'] = true
    /** Settles the resolution that waits for the map */
    let waiting: { resolve: (value: T) => void; reject: (error: unknown) => void } | undefined
    /** Why there is no answer. It has the value `undefined` until the map is done. */
    let failure: { error: unknown } | undefined
    captureOperation({
      prompt,
      type: type === 'text' || type === 'boolean' || type === 'list' ? type : 'object',
      schema: rules ? rules.schema(new Set()) : options.baseSchema,
      system: options.system,
      maxTokens: options.maxTokens,
      finish: rules?.finish,
      source: {
        promise: raw,
        uses: dependencies.flatMap((dep) =>
          promisesIn(dep.promise).filter(isAIPromise).map(getRoot)
        ),
        fillPrompt: () => raw['_fillPrompt'](),
        resolve: () => raw.resolve(),
        schema: () => raw['_buildSchema'](),
        needsFields: () => !rules && raw['_accessedProps'].size > 0,
        hasAnswer: () => raw['_isResolved'],
        isAsked: () => raw['_asker'] === 'callback',
        reserve: () => {
          raw['_asker'] ??= 'map'
        },
        claim: () => {
          // Again when a run falls back to another way to ask
          if (waiting) return
          raw['_asker'] = 'map'
          const resolution = new Promise<T>((resolve, reject) => {
            waiting = { resolve, reject }
          })
          // Often nobody waits
          resolution.catch(() => {})
          raw['_resolution'] = resolution
        },
        accept: (generated) => {
          const value = raw['_accept'](generated)
          waiting?.resolve(value)
          return value
        },
        acceptNothing: (error) => {
          failure = { error }
          raw['_isResolved'] = true
          waiting?.reject(error)
        },
        release: (error) => {
          const isFailed = failure !== undefined || (waiting !== undefined && !raw['_isResolved'])
          const reason = failure ? failure.error : error
          waiting?.reject(reason)
          waiting = undefined
          failure = undefined
          // There is an answer, or the callback has its own failure
          if (!isFailed && (raw['_isResolved'] || raw['_asker'] === 'callback')) return

          // Forget the failure, also in the fields
          for (const each of [raw, ...raw['_fieldPromises']]) {
            each['_isResolved'] = false
            each['_resolver'] = null
            each['_resolution'] = null
          }
          if (isFailed && raw['_isAwaited']) {
            // The promise of the callback failed for good, so another answer would be of no use
            raw['_asker'] = 'callback'
            raw['_resolution'] = Promise.reject(reason)
            raw['_resolution'].catch(() => {})
          } else raw['_asker'] = undefined
        },
      },
    })
  }
  return promise
}

/**
 * Create a template function that returns AIPromise
 *
 * @param makeRules - Called once for each call of the function, with its options
 */
export function createAITemplateFunction<T>(
  type: AIPromiseOptions['type'],
  baseOptions?: FunctionOptions & { baseSchema?: SimpleSchema },
  makeRules?: (options: FunctionOptions) => ResultRules
): ((strings: TemplateStringsArray, ...values: unknown[]) => AIPromise<T>) &
  ((prompt: string, options?: FunctionOptions) => AIPromise<T>) {
  function templateFn(
    promptOrStrings: string | TemplateStringsArray,
    ...args: unknown[]
  ): AIPromise<T> {
    let prompt: string
    let dependencies: Dependency[] = []
    let options: FunctionOptions & { baseSchema?: SimpleSchema } = { ...baseOptions }

    if (Array.isArray(promptOrStrings) && 'raw' in promptOrStrings) {
      // Tagged template literal
      const parsed = parseTemplateWithDependencies(promptOrStrings, ...args)
      prompt = parsed.prompt
      dependencies = parsed.dependencies
    } else {
      // Regular function call
      prompt = promptOrStrings as string
      if (args.length > 0 && typeof args[0] === 'object') {
        options = { ...options, ...(args[0] as FunctionOptions) }
      }
    }

    // Last, so that no option of the caller can replace them
    const rules = makeRules?.(options)

    return createPromptPromise<T>(
      { prompt, dependencies },
      { ...options, ...(type !== undefined && { type }), ...(rules && { rules }) }
    )
  }

  // Return type matches the declared intersection type
  return templateFn as ((strings: TemplateStringsArray, ...values: unknown[]) => AIPromise<T>) &
    ((prompt: string, options?: FunctionOptions) => AIPromise<T>)
}

// ============================================================================
// Streaming Implementation
// ============================================================================

/** One of the two requests that a stream can make: for its text and for its partial objects */
interface StreamRequest {
  /** Of the caller and of `unread` */
  abortSignal: AbortSignal
  /** Aborted when all readers stopped before the end */
  unread: AbortSignal
  /**
   * Ends it with the value for the result, and with what the model generated if that is an answer to the
   * promise itself
   */
  complete: (value: unknown, generated?: unknown) => void
  fail: (error: unknown) => void
}

/**
 * Create a streaming wrapper for an AIPromise
 *
 * This function creates a StreamingAIPromise that:
 * - Resolves dependencies before streaming
 * - Streams text or partial objects based on the promise type
 * - Collects the final result as stream is consumed
 * - Supports cancellation via AbortSignal
 */
function createStreamingAIPromise<T>(
  promise: AIPromise<T>,
  options?: StreamOptions
): StreamingAIPromise<T> {
  const rawPromise = getRawPromise(promise)
  // A field streams from the answer to the prompt of its root
  const root = getRoot(rawPromise)
  const { path } = rawPromise
  const promiseOptions = root['_options']
  const isText = promiseOptions.type === 'text' && path.length === 0
  /** Else the text is not in the form of the answer: its request had no schema */
  const isTextAnswer = promiseOptions.type === 'text'
  /** Not if somebody asked already, or for a second stream */
  const isOfMap = root['_keepsFailure'] && root['_asker'] === undefined

  // Result promise state
  let resultResolve: (value: T) => void
  let resultReject: (error: unknown) => void
  const resultPromise = new Promise<T>((resolve, reject) => {
    resultResolve = resolve
    resultReject = reject
  })
  // Whoever reads the stream gets the failure from that, and may never look at the result
  resultPromise.catch(() => {})

  // Shared state to prevent multiple API calls
  /** Reads the stream that somebody read first, of the text or of the partial objects */
  let readStarted: (() => AsyncGenerator<unknown>) | undefined
  let streamError: { error: unknown } | undefined
  /** The ends of the streams that were read, in this order, without a text that is no answer */
  const answers: Promise<void>[] = []

  // Apply the rules of the function
  const finish = (value: unknown, done: boolean): unknown =>
    promiseOptions.rules ? promiseOptions.rules.finish(value, done) : value

  // Extract value based on type (same logic as resolve())
  // Type assertions here are safe because:
  // 1. Runtime type checking validates the response structure
  // 2. The type parameter T corresponds to the expected output type for each mode
  const extractFinalValue = (obj: unknown): T => {
    let value = obj as T
    if (
      promiseOptions.type === 'text' &&
      typeof value === 'object' &&
      value !== null &&
      'text' in value
    ) {
      value = (value as { text: T }).text
    } else if (
      promiseOptions.type === 'boolean' &&
      typeof value === 'object' &&
      value !== null &&
      'answer' in value
    ) {
      const answer = (value as { answer: string | boolean }).answer
      // When type === 'boolean', T is constrained to boolean at the call site.
      // TypeScript can't express this dependent relationship, so we use a simple cast.
      // Runtime validation: answer is verified to be 'true', 'false', or boolean.
      const booleanValue = answer === 'true' || answer === true
      value = booleanValue as T
    } else if (
      (promiseOptions.type === 'list' || promiseOptions.type === 'extract') &&
      typeof value === 'object' &&
      value !== null &&
      'items' in value
    ) {
      value = (value as { items: T }).items
    }
    return getNestedValue(finish(value, true), path) as T
  }

  // When all readers stopped, `unread` is aborted. The stream then ends in either way, with a part of the
  // answer or an error. The readers and the result have their error already, and the other stream can
  // still ask for itself, so both streams below only return.

  /** An aborted stream ends without an error, but what a map got of it is no answer */
  const assertNotAborted = (): void => {
    const signal = options?.abortSignal
    if (!isOfMap || !signal?.aborted) return
    throw new Error('The stream was aborted before the end of the answer', { cause: signal.reason })
  }

  // Create text stream that collects chunks for result
  async function* createTextStream({
    abortSignal,
    unread,
    complete,
    fail,
  }: StreamRequest): AsyncGenerator<string> {
    try {
      // Of the other stream
      if (streamError) throw streamError.error

      const finalPrompt = await root['_fillPrompt']()

      const result = await streamText({
        model: promiseOptions.model || 'sonnet',
        prompt: finalPrompt,
        ...(promiseOptions.system !== undefined && { system: promiseOptions.system }),
        ...(promiseOptions.temperature !== undefined && {
          temperature: promiseOptions.temperature,
        }),
        ...(promiseOptions.maxTokens !== undefined && { maxTokens: promiseOptions.maxTokens }),
        abortSignal,
      })

      let fullText = ''
      for await (const chunk of result.textStream) {
        fullText += chunk
        yield chunk
      }

      // An abort while this waits hides why the text ended, so look for one after it
      const end = await streamEnd(result)
      if (unread.aborted) return
      assertNotAborted()
      completeText({ text: fullText, ...end }, promiseOptions.maxTokens)
      const generated = isTextAnswer ? { text: fullText } : undefined
      complete(finish(fullText, true), generated)
    } catch (error) {
      if (unread.aborted) return
      fail(error)
      throw error
    }
  }

  // Create partial object stream that collects objects for result
  async function* createPartialObjectStream({
    abortSignal,
    unread,
    complete,
    fail,
  }: StreamRequest): AsyncGenerator<Partial<T>> {
    try {
      // Of the other stream
      if (streamError) throw streamError.error

      const finalPrompt = await root['_fillPrompt']()
      const schema = root['_buildSchema']()

      const result = await streamObject({
        model: promiseOptions.model || 'sonnet',
        schema,
        prompt: finalPrompt,
        ...(promiseOptions.system !== undefined && { system: promiseOptions.system }),
        ...(promiseOptions.temperature !== undefined && {
          temperature: promiseOptions.temperature,
        }),
        ...(promiseOptions.maxTokens !== undefined && { maxTokens: promiseOptions.maxTokens }),
        abortSignal,
      })

      let lastPartial: Partial<T> = {} as Partial<T>
      for await (const partial of result.partialObjectStream) {
        const part = getNestedValue(finish(partial, false), path) as Partial<T>
        lastPartial = partial as Partial<T>
        if (part === undefined) continue // The field is not there yet
        yield part
      }

      if (unread.aborted) return
      assertNotAborted()
      complete(extractFinalValue(lastPartial), lastPartial)
    } catch (error) {
      if (unread.aborted) return
      fail(error)
      throw error
    }
  }

  /** The first reader of either stream decides which one the result comes from */
  const share = <C>(
    start: (request: StreamRequest) => AsyncGenerator<C>,
    isAnswer: boolean
  ): (() => AsyncGenerator<C>) => {
    // Stops the request when nobody reads its answer any more, so that no more tokens are paid for
    const unread = new AbortController()
    // The other one does nothing to the result
    const isForResult = () => readStarted === read
    let end!: { resolve: () => void; reject: (error: unknown) => void }
    const isComplete = new Promise<void>((resolve, reject) => (end = { resolve, reject }))
    isComplete.catch(() => {})
    const signals = [unread.signal, ...(options?.abortSignal ? [options.abortSignal] : [])]
    const read: () => AsyncGenerator<C> = shareStream(
      () => {
        readStarted ??= read
        if (isAnswer) answers.push(isComplete)
        return start({
          abortSignal: AbortSignal.any(signals),
          unread: unread.signal,
          complete: (value, generated) => {
            if (isOfMap && isAnswer && !root.isResolved) root['_accept'](generated)
            end.resolve()
            if (isForResult()) resultResolve(value as T)
          },
          fail: (error) => {
            end.reject(error)
            if (!isForResult()) return
            streamError = { error }
            resultReject(error)
          },
        })
      },
      // The result of a map can need the answer although the callback leaves the stream open
      {
        isEager: isOfMap,
        onStop: (error) => {
          end.reject(error)
          if (isForResult()) resultReject(error)
          unread.abort()
        },
      }
    )
    return read
  }
  const readText = share(createTextStream, isTextAnswer)
  const readObjects = share(createPartialObjectStream, true)

  // Create main stream based on type
  async function* createMainStream(): AsyncGenerator<T extends string ? string : Partial<T>> {
    if (isText) {
      for await (const chunk of readText()) {
        // When type is 'text', T is string, so the conditional type resolves to string
        yield chunk as T extends string ? string : Partial<T>
      }
    } else if (promiseOptions.type === 'list' && path.length === 0) {
      // For lists, yield new items as they appear
      let lastLength = 0
      for await (const partial of readObjects()) {
        const items = (partial as { items?: string[] }).items || []
        for (let i = lastLength; i < items.length; i++) {
          // List items are strings, cast to the conditional return type
          yield items[i] as T extends string ? string : Partial<T>
        }
        lastLength = items.length
      }
    } else {
      for await (const partial of readObjects()) {
        // For object types, T is not string, so conditional type resolves to Partial<T>
        yield partial as T extends string ? string : Partial<T>
      }
    }
  }

  const consume = async (read: () => AsyncGenerator<unknown>): Promise<void> => {
    try {
      for await (const _ of read()) {
        // consume
      }
    } catch {
      // The result has the error
    }
  }

  // Who waits for the result is a reader too: it goes on when the others stop
  let isReadForResult = false
  const readForResult = (): void => {
    if (isReadForResult) return
    isReadForResult = true
    void consume(readStarted ?? (isText ? readText : readObjects))
  }

  /**
   * Until the promise of a map has its answer: from the first stream that gets to its end, or from a
   * request of its own. This does not keep a stream going that the callback stops.
   */
  const untilAnswered = async (): Promise<void> => {
    if (answers.length === 0) void consume(isTextAnswer ? readText : readObjects)
    let failure: { error: unknown } | undefined
    for (let i = 0; !root.isResolved && i < answers.length; i++) {
      await answers[i]!.catch((error) => (failure ??= { error }))
    }
    if (!root.isResolved && failure) throw failure.error
  }

  // Create a lazy result promise that starts streaming when accessed
  const lazyResult: Promise<T> & { _started?: boolean } = Object.assign({
    then<TResult1 = T, TResult2 = never>(
      onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
    ): Promise<TResult1 | TResult2> {
      readForResult()
      return resultPromise.then(onfulfilled, onrejected)
    },
    catch<TResult = never>(
      onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null
    ): Promise<T | TResult> {
      readForResult()
      return resultPromise.catch(onrejected)
    },
    finally(onfinally?: (() => void) | null): Promise<T> {
      readForResult()
      return resultPromise.finally(onfinally)
    },
    [Symbol.toStringTag]: 'Promise' as const,
  }) as Promise<T> & { _started?: boolean }

  // Create the streaming object
  const streamingPromise: StreamingAIPromise<T> = {
    textStream: {
      [Symbol.asyncIterator]: readText,
    },

    partialObjectStream: {
      [Symbol.asyncIterator]: readObjects,
    },

    result: lazyResult,

    [Symbol.asyncIterator]: createMainStream,

    then<TResult1 = T, TResult2 = never>(
      onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
    ): Promise<TResult1 | TResult2> {
      // If result is awaited before stream consumption, start the stream
      readForResult()
      return resultPromise.then(onfulfilled, onrejected)
    },
  }

  // In the callback of a map, the stream asks instead of the map
  if (isOfMap) {
    root['_asker'] = 'callback'
    root['_untilAnswered'] = untilAnswered
  }
  return streamingPromise
}
