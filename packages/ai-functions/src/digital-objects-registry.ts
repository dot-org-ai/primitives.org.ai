/**
 * DigitalObjectsFunctionRegistry - Persistent function registry using digital-objects
 *
 * This implementation stores function definitions as Things and function calls as Actions,
 * providing full persistence and audit trail capabilities.
 *
 * Nouns:
 * - CodeFunction: Functions that generate executable code
 * - GenerativeFunction: Functions that use AI to generate content
 * - AgenticFunction: Functions that run in a loop with tools
 * - HumanFunction: Functions that require human input/approval
 *
 * Verbs:
 * - define: Function definition action
 * - call: Function invocation action
 * - complete: Successful completion action
 * - fail: Failed execution action
 *
 * @packageDocumentation
 */

import type { DigitalObjectsProvider, Thing, Action } from 'digital-objects'

import { readFetchConfig } from './sandbox.js'
import { argsToToolParameters } from './function-registry.js'
import type {
  FunctionRegistry,
  DefinedFunction,
  FunctionDefinition,
  FunctionKind,
  CodeFunctionDefinition,
  GenerativeFunctionDefinition,
  AgenticFunctionDefinition,
  HumanFunctionDefinition,
} from './types.js'
import { getLogger } from './logger.js'
import { thrownError } from '@org.ai/types'

/**
 * Noun names for function types
 */
export const FUNCTION_NOUNS = {
  CODE: 'CodeFunction',
  GENERATIVE: 'GenerativeFunction',
  AGENTIC: 'AgenticFunction',
  HUMAN: 'HumanFunction',
} as const

/**
 * Verb names for function actions
 */
export const FUNCTION_VERBS = {
  DEFINE: 'define',
  CALL: 'call',
  COMPLETE: 'complete',
  FAIL: 'fail',
} as const

/**
 * Stored function definition shape. In the storage, an optional field can be `null`: a newer definition of
 * the function left it out.
 */
export interface StoredFunctionDefinition {
  /** The name that `set()` got, which finds the function. Up to 2.6.0, that of its definition. */
  name: string
  /** The name in the definition, if it is another one */
  definitionName?: string
  /** The kind axis — canonical vocabulary from `@org.ai/types` */
  type: FunctionKind
  description?: string
  args: unknown
  returnType?: unknown
  // Type-specific fields
  /** Inline deterministic code body for a `code` function (handlers are not persistable). */
  code?: string
  language?: string
  /** What the inline `code` may reach over the network. `'default'`: the definition does not say */
  fetch?: CodeFunctionDefinition['fetch'] | 'default'
  instructions?: string
  /** @deprecated Legacy code-authoring fields; retained only for back-compat reads. */
  includeTests?: boolean
  /** @deprecated Legacy code-authoring fields; retained only for back-compat reads. */
  includeExamples?: boolean
  output?: string
  system?: string
  promptTemplate?: string
  model?: string
  temperature?: number
  tools?: unknown[]
  maxIterations?: number
  stream?: boolean
  channel?: string
  timeout?: number
  assignee?: string
}

/**
 * Function call data stored in actions
 */
export interface FunctionCallData {
  args: unknown
  result?: unknown
  error?: string
  duration?: number
}

/**
 * Options for creating a DigitalObjectsFunctionRegistry
 */
export interface DigitalObjectsRegistryOptions {
  /** The digital-objects provider to use for storage */
  provider: DigitalObjectsProvider
  /** Whether to auto-initialize nouns and verbs (default: true) */
  autoInitialize?: boolean
}

/**
 * Map function type to noun name
 */
function typeToNoun(type: FunctionDefinition['type']): string {
  switch (type) {
    case 'code':
      return FUNCTION_NOUNS.CODE
    case 'generative':
      return FUNCTION_NOUNS.GENERATIVE
    case 'agentic':
      return FUNCTION_NOUNS.AGENTIC
    case 'human':
      return FUNCTION_NOUNS.HUMAN
  }
}

/**
 * Convert a FunctionDefinition to storable data
 */
function definitionToData(name: string, definition: FunctionDefinition): StoredFunctionDefinition {
  const base: StoredFunctionDefinition = {
    name,
    ...(definition.name !== name && { definitionName: definition.name }),
    type: definition.type,
    ...(definition.description !== undefined && { description: definition.description }),
    args: definition.args,
    ...(definition.returnType !== undefined && { returnType: definition.returnType }),
  }

  switch (definition.type) {
    case 'code': {
      const codeDef = definition as CodeFunctionDefinition
      const fetch = readFetchConfig(codeDef.fetch)
      // A `handler` is a live function reference and cannot be persisted; only
      // an inline `code` body round-trips. Definitions stored with a handler
      // (no `code`) must be re-supplied with their handler when reloaded.
      return {
        ...base,
        ...(codeDef.code !== undefined && { code: codeDef.code }),
        ...(codeDef.language !== undefined && { language: codeDef.language }),
        // Always written: an update merges, so the `fetch` of an older definition would stay
        fetch: fetch === undefined ? 'default' : fetch,
        ...(codeDef.instructions !== undefined && { instructions: codeDef.instructions }),
      }
    }
    case 'generative': {
      const genDef = definition as GenerativeFunctionDefinition
      return {
        ...base,
        ...(genDef.output !== undefined && { output: genDef.output }),
        ...(genDef.system !== undefined && { system: genDef.system }),
        ...(genDef.promptTemplate !== undefined && { promptTemplate: genDef.promptTemplate }),
        ...(genDef.model !== undefined && { model: genDef.model }),
        ...(genDef.temperature !== undefined && { temperature: genDef.temperature }),
      }
    }
    case 'agentic': {
      const agentDef = definition as AgenticFunctionDefinition
      return {
        ...base,
        instructions: agentDef.instructions,
        ...(agentDef.promptTemplate !== undefined && { promptTemplate: agentDef.promptTemplate }),
        ...(agentDef.tools !== undefined && { tools: agentDef.tools }),
        ...(agentDef.maxIterations !== undefined && { maxIterations: agentDef.maxIterations }),
        ...(agentDef.model !== undefined && { model: agentDef.model }),
        ...(agentDef.stream !== undefined && { stream: agentDef.stream }),
      }
    }
    case 'human': {
      const humanDef = definition as HumanFunctionDefinition
      return {
        ...base,
        ...(humanDef.channel !== undefined && { channel: humanDef.channel }),
        instructions: humanDef.instructions,
        ...(humanDef.promptTemplate !== undefined && { promptTemplate: humanDef.promptTemplate }),
        ...(humanDef.timeout !== undefined && { timeout: humanDef.timeout }),
        ...(humanDef.assignee !== undefined && { assignee: humanDef.assignee }),
      }
    }
  }
}

/** What a definition can leave out. `fetch` has its own word for that, `'default'`. */
const OPTIONAL_FIELDS = [
  'definitionName',
  'description',
  'returnType',
  'code',
  'language',
  'instructions',
  'output',
  'system',
  'promptTemplate',
  'model',
  'temperature',
  'tools',
  'maxIterations',
  'stream',
  'channel',
  'timeout',
  'assignee',
] as const satisfies ReadonlyArray<keyof StoredFunctionDefinition>

/**
 * The update that leaves only `data`. An update merges, so each optional field that is stored but not in
 * `data` becomes `null`: `undefined` gets lost on the way to a provider in another process.
 */
function replacing(
  stored: StoredFunctionDefinition,
  data: StoredFunctionDefinition
): StoredFunctionDefinition {
  const gone = OPTIONAL_FIELDS.filter((key) => stored[key] != null && data[key] === undefined)
  return { ...data, ...Object.fromEntries(gone.map((key) => [key, null])) }
}

/**
 * Convert stored data back to a FunctionDefinition
 */
function dataToDefinition(stored: StoredFunctionDefinition): FunctionDefinition {
  // `null` says that a newer definition left the field out
  const data = { ...stored }
  for (const key of OPTIONAL_FIELDS) if (data[key] === null) delete data[key]
  const name = data.definitionName ?? data.name

  switch (data.type) {
    case 'code': {
      const def = {
        type: 'code' as const,
        name,
        args: data.args,
      } as CodeFunctionDefinition
      if (data.description !== undefined)
        (def as { description: string }).description = data.description
      if (data.returnType !== undefined)
        (def as { returnType: unknown }).returnType = data.returnType
      if (data.code !== undefined) (def as { code: string }).code = data.code
      if (data.language !== undefined)
        (def as { language: CodeFunctionDefinition['language'] }).language =
          data.language as CodeFunctionDefinition['language']
      if (data.fetch !== undefined && data.fetch !== 'default') def.fetch = data.fetch
      if (data.instructions !== undefined)
        (def as { instructions: string }).instructions = data.instructions
      return def
    }
    case 'generative': {
      const def: GenerativeFunctionDefinition = {
        type: 'generative',
        name,
        args: data.args,
        output: (data.output ?? 'string') as GenerativeFunctionDefinition['output'],
      }
      if (data.description !== undefined) def.description = data.description
      if (data.returnType !== undefined) def.returnType = data.returnType
      if (data.system !== undefined) def.system = data.system
      if (data.promptTemplate !== undefined) def.promptTemplate = data.promptTemplate
      if (data.model !== undefined) def.model = data.model
      if (data.temperature !== undefined) def.temperature = data.temperature
      return def
    }
    case 'agentic': {
      const def = {
        type: 'agentic' as const,
        name,
        args: data.args,
        instructions: data.instructions ?? '',
      } as AgenticFunctionDefinition
      if (data.description !== undefined)
        (def as { description: string }).description = data.description
      if (data.returnType !== undefined)
        (def as { returnType: unknown }).returnType = data.returnType
      if (data.promptTemplate !== undefined)
        (def as { promptTemplate: string }).promptTemplate = data.promptTemplate
      if (data.tools !== undefined)
        (def as { tools: AgenticFunctionDefinition['tools'] }).tools =
          data.tools as AgenticFunctionDefinition['tools']
      if (data.maxIterations !== undefined)
        (def as { maxIterations: number }).maxIterations = data.maxIterations
      if (data.model !== undefined) (def as { model: string }).model = data.model
      if (data.stream !== undefined) (def as { stream: boolean }).stream = data.stream
      return def
    }
    case 'human': {
      const def: HumanFunctionDefinition = {
        type: 'human',
        name,
        args: data.args,
        channel: (data.channel ?? 'web') as HumanFunctionDefinition['channel'],
        instructions: data.instructions ?? '',
      }
      if (data.description !== undefined) def.description = data.description
      if (data.returnType !== undefined) def.returnType = data.returnType
      if (data.promptTemplate !== undefined) def.promptTemplate = data.promptTemplate
      if (data.timeout !== undefined) def.timeout = data.timeout
      if (data.assignee !== undefined) def.assignee = data.assignee
      return def
    }
  }
}

/** When clearAsync() gives up on a kind. A provider returns up to 1,000 functions for each round. */
const MAX_CLEAR_ROUNDS = 1_000

/**
 * Read every record, page by page. Without a limit, a provider returns the first 100 records only,
 * and never more than 1,000 in one call. A page has only an offset, so a record that somebody else
 * deletes during the read can make this miss another one.
 */
async function readAll<Item extends { id: string }>(
  read: (page: { limit: number; offset: number }) => Promise<Item[]>
): Promise<Item[]> {
  const all = new Map<string, Item>()
  for (let offset = 0; ; ) {
    const page = await read({ limit: 1000, offset })
    const known = all.size
    for (const item of page) all.set(item.id, item)
    // Nothing new: the last page, or a provider that ignores the offset
    if (all.size === known) return [...all.values()]
    offset += page.length
  }
}

/**
 * DigitalObjectsFunctionRegistry - Persistent function registry using digital-objects
 *
 * This class implements the FunctionRegistry interface using digital-objects for storage.
 * Function definitions are stored as Things, and function calls are tracked as Actions.
 *
 * @example
 * ```ts
 * import { createMemoryProvider } from 'digital-objects'
 * import { createDigitalObjectsRegistry, defineFunction } from 'ai-functions'
 *
 * const provider = createMemoryProvider()
 * const registry = await createDigitalObjectsRegistry({ provider })
 *
 * // Define a function
 * const summarize = defineFunction({
 *   type: 'generative',
 *   name: 'summarize',
 *   args: { text: 'Text to summarize' },
 *   output: 'string',
 * })
 *
 * // Store it in the registry
 * registry.set('summarize', summarize)
 *
 * // Later, retrieve it
 * const fn = registry.get('summarize')
 * if (fn) {
 *   const result = await fn.call({ text: 'Long article...' })
 * }
 * ```
 */
export class DigitalObjectsFunctionRegistry implements FunctionRegistry {
  private provider: DigitalObjectsProvider
  private initialized = false
  private autoInitialize: boolean
  private initPromise: Promise<void> | null = null

  // In-memory cache for DefinedFunction instances (they contain the call implementation)
  private functionCache = new Map<string, DefinedFunction>()

  /** The last write of each name, and of clearAsync(), which later ones wait for. They never reject. */
  private writes = new Map<string, Promise<unknown>>()
  private clearing: Promise<unknown> = Promise.resolve()

  constructor(options: DigitalObjectsRegistryOptions) {
    this.provider = options.provider
    this.autoInitialize = options.autoInitialize ?? true
  }

  /**
   * Initialize the registry by defining all necessary nouns and verbs
   */
  async initialize(): Promise<void> {
    if (this.initialized) return
    if (this.initPromise) return this.initPromise

    this.initPromise = this._initialize()
    await this.initPromise
    this.initialized = true
  }

  private async _initialize(): Promise<void> {
    // Define function type nouns
    await Promise.all([
      this.provider.defineNoun({
        name: FUNCTION_NOUNS.CODE,
        description: 'Function that generates executable code',
        schema: {
          name: 'string',
          description: 'string?',
          language: 'string?',
          instructions: 'string?',
        },
      }),
      this.provider.defineNoun({
        name: FUNCTION_NOUNS.GENERATIVE,
        description: 'Function that uses AI to generate content',
        schema: {
          name: 'string',
          description: 'string?',
          output: 'string',
          system: 'string?',
          promptTemplate: 'string?',
        },
      }),
      this.provider.defineNoun({
        name: FUNCTION_NOUNS.AGENTIC,
        description: 'Function that runs in a loop with tools',
        schema: {
          name: 'string',
          description: 'string?',
          instructions: 'string',
          maxIterations: 'number?',
        },
      }),
      this.provider.defineNoun({
        name: FUNCTION_NOUNS.HUMAN,
        description: 'Function that requires human input or approval',
        schema: {
          name: 'string',
          description: 'string?',
          channel: 'string',
          instructions: 'string',
        },
      }),
    ])

    // Define function action verbs
    await Promise.all([
      this.provider.defineVerb({
        name: FUNCTION_VERBS.DEFINE,
        description: 'Define a new function',
      }),
      this.provider.defineVerb({
        name: FUNCTION_VERBS.CALL,
        description: 'Call/invoke a function',
      }),
      this.provider.defineVerb({
        name: FUNCTION_VERBS.COMPLETE,
        description: 'Mark a function call as successfully completed',
      }),
      this.provider.defineVerb({
        name: FUNCTION_VERBS.FAIL,
        description: 'Mark a function call as failed',
      }),
    ])
  }

  /**
   * Ensure the registry is initialized before operations
   */
  private async ensureInitialized(): Promise<void> {
    if (this.autoInitialize && !this.initialized) {
      await this.initialize()
    }
  }

  /**
   * All records of this name, the newest last. There should be one. Older versions left one for each kind
   * that the function had, and a crash or two writers at once can leave more too. If two are equally old,
   * that of a person's function comes last, because the nouns are in that order.
   */
  private async findAll(name: string): Promise<Thing<StoredFunctionDefinition>[]> {
    const found = await Promise.all(
      Object.values(FUNCTION_NOUNS).map((noun) =>
        this.provider.find<StoredFunctionDefinition>(noun, { name })
      )
    )
    // Not every provider makes dates of the times that it got as JSON
    const time = ({ updatedAt }: Thing<StoredFunctionDefinition>) =>
      new Date(updatedAt).getTime() || 0
    return found.flat().sort((a, b) => time(a) - time(b))
  }

  /** Writes a name after the writes of it that came before, so that the last one stays */
  private inTurn<T>(name: string, write: () => Promise<T>): Promise<T> {
    const result = (this.writes.get(name) ?? this.clearing).then(write)
    const settled = result.catch(() => {})
    this.writes.set(name, settled)
    void settled.then(() => {
      if (this.writes.get(name) === settled) this.writes.delete(name)
    })
    return result
  }

  /**
   * Get a function by name
   */
  get(name: string): DefinedFunction | undefined {
    // Return from cache if available
    return this.functionCache.get(name)
  }

  /**
   * Get a function by name (async version for loading from storage)
   */
  async getAsync(name: string): Promise<DefinedFunction | undefined> {
    await this.ensureInitialized()

    // Check cache first
    const cached = this.functionCache.get(name)
    if (cached) return cached

    const newest = (await this.findAll(name)).at(-1)
    if (!newest) return undefined
    const definition = dataToDefinition(newest.data)
    // Note: The caller needs to provide the call implementation
    // This returns the definition info but not a callable function
    return {
      definition,
      call: async () => {
        throw new Error(
          `Function '${name}' was loaded from storage but has no call implementation. ` +
            'Use defineFunction() to create a callable function.'
        )
      },
      asTool: () => ({
        name: definition.name,
        description: definition.description ?? `Execute ${definition.name}`,
        parameters: argsToToolParameters(definition.args),
        handler: async () => {
          throw new Error('Function loaded from storage is not callable')
        },
      }),
    }
  }

  /**
   * Store a function definition
   */
  set(name: string, fn: DefinedFunction): void {
    // Throws for a definition that cannot be stored, which would only be logged below
    definitionToData(name, fn.definition)

    // Store in cache for immediate access
    this.functionCache.set(name, fn)

    // Store in digital-objects asynchronously (fire and forget for sync interface)
    this.setAsync(name, fn).catch((err) => {
      getLogger().error(
        `Failed to persist function '${name}' to digital-objects:`,
        thrownError(err, 'The storage')
      )
    })
  }

  /**
   * Store a function definition (async version)
   *
   * It replaces the function with this name, also one of another kind, such as code by a person's approval.
   */
  async setAsync(name: string, fn: DefinedFunction): Promise<Thing<StoredFunctionDefinition>> {
    // Before anything waits, so that a later change of the definition is not stored
    const data = definitionToData(name, fn.definition)

    const stored = this.inTurn(name, () =>
      this.store(name, data, () => {
        // Not if somebody defined, deleted or cleared it meanwhile
        if (this.writes.get(name) === turn) this.functionCache.set(name, fn)
      })
    )
    const turn = this.writes.get(name)
    return stored
  }

  /** Nothing if the provider has no put(), or is a client whose server does not know it yet */
  private async putIfSupported(
    noun: string,
    data: StoredFunctionDefinition,
    id: string
  ): Promise<Thing<StoredFunctionDefinition> | undefined> {
    try {
      return await this.provider.put?.<StoredFunctionDefinition>(noun, data, id)
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== 'UNSUPPORTED') throw error
      return undefined
    }
  }

  private async store(
    name: string,
    data: StoredFunctionDefinition,
    onStored: () => void
  ): Promise<Thing<StoredFunctionDefinition>> {
    await this.ensureInitialized()

    const noun = typeToNoun(data.type)
    const old = await this.findAll(name)
    const newest = old.pop()

    let thing: Thing<StoredFunctionDefinition>
    if (newest?.noun === noun) {
      thing = await this.provider.update<StoredFunctionDefinition>(
        newest.id,
        replacing(newest.data, data)
      )
    } else {
      // With the same ID, so that the calls of the function stay with it
      const renewed = newest && (await this.putIfSupported(noun, data, newest.id))
      if (renewed) {
        thing = renewed
      } else {
        // The new one first: after a crash there are rather two than none, and the newest counts
        thing = await this.provider.create<StoredFunctionDefinition>(noun, data)
        if (newest) old.push(newest)
      }
    }
    onStored()

    try {
      for (const { id } of old) await this.provider.delete(id)
    } catch (error) {
      // The new function is there and counts. The next write tries again.
      getLogger().warn(
        `An older record of the function '${name}' could not be deleted:`,
        thrownError(error, 'The storage')
      )
    }

    if (newest?.noun !== noun) {
      // Record the define action
      await this.provider.perform(
        FUNCTION_VERBS.DEFINE,
        undefined, // subject (could be user ID in future)
        thing.id,
        { name, type: data.type }
      )
    }
    return thing
  }

  /**
   * Check if a function exists
   */
  has(name: string): boolean {
    return this.functionCache.has(name)
  }

  /**
   * Check if a function exists (async version that also checks storage)
   */
  async hasAsync(name: string): Promise<boolean> {
    if (this.functionCache.has(name)) return true

    await this.ensureInitialized()

    return (await this.findAll(name)).length > 0
  }

  /**
   * List all function names
   */
  list(): string[] {
    return Array.from(this.functionCache.keys())
  }

  /**
   * List all function names (async version that includes storage)
   *
   * With more than 1,000 functions of one kind, it can miss some when others delete functions at
   * the same time.
   */
  async listAsync(): Promise<string[]> {
    await this.ensureInitialized()

    const names = new Set<string>(this.functionCache.keys())

    // Get all functions from storage
    for (const noun of Object.values(FUNCTION_NOUNS)) {
      const things = await readAll((page) =>
        this.provider.list<StoredFunctionDefinition>(noun, page)
      )
      for (const thing of things) {
        names.add(thing.data.name)
      }
    }

    return Array.from(names)
  }

  /**
   * Delete a function
   */
  delete(name: string): boolean {
    const existed = this.functionCache.has(name)
    this.functionCache.delete(name)

    // Delete from storage asynchronously
    this.deleteAsync(name).catch((err) => {
      getLogger().error(
        `Failed to delete function '${name}' from digital-objects:`,
        thrownError(err, 'The storage')
      )
    })

    return existed
  }

  /**
   * Delete a function (async version), with all its records
   */
  async deleteAsync(name: string): Promise<boolean> {
    this.functionCache.delete(name)
    return this.inTurn(name, async () => {
      await this.ensureInitialized()
      const things = await this.findAll(name)
      // The newest last, so that a crash does not bring an older one back
      for (const { id } of things) await this.provider.delete(id)
      return things.length > 0
    })
  }

  /**
   * Clear all functions
   */
  clear(): void {
    this.functionCache.clear()

    // Clear storage asynchronously
    this.clearAsync().catch((err) => {
      getLogger().error(
        'Failed to clear functions from digital-objects:',
        thrownError(err, 'The storage')
      )
    })
  }

  /**
   * Clear all functions (async version)
   *
   * Rejects when the provider does not delete a function, and when others keep adding functions so
   * fast that there is no end. It still clears the other kinds of function then. With more than one
   * error, it rejects with an `AggregateError`.
   */
  async clearAsync(): Promise<void> {
    this.functionCache.clear()

    // After the writes that came before, and before those that come later
    const before = [this.clearing, ...this.writes.values()]
    this.writes.clear()
    const cleared = Promise.all(before).then(() => this.clearStorage())
    this.clearing = cleared.catch(() => {})
    return cleared
  }

  private async clearStorage(): Promise<void> {
    await this.ensureInitialized()

    // Delete all functions from storage
    const errors: unknown[] = []
    for (const noun of Object.values(FUNCTION_NOUNS)) {
      await this.clearNoun(noun).catch((error: unknown) => errors.push(error))
    }
    if (errors.length === 1) throw errors[0]
    if (errors.length > 1) {
      const messages = errors.map((error) =>
        error instanceof Error ? error.message : String(error)
      )
      throw new AggregateError(errors, `Could not clear all functions: ${messages.join('; ')}`)
    }
  }

  /** Always reads the first page, because deletions, also those of others, move the later ones */
  private async clearNoun(noun: string): Promise<void> {
    const deleted = new Set<string>()
    for (let round = 0; round < MAX_CLEAR_ROUNDS; round++) {
      const page = await this.provider.list<StoredFunctionDefinition>(noun, { limit: 1000 })
      if (page.length === 0) return
      const next = page.filter(({ id }) => !deleted.has(id))
      if (next.length === 0) {
        throw new Error(
          `${page.length} ${noun} are still there: the provider did not delete them, or somebody ` +
            'created them again'
        )
      }
      for (const { id } of next) {
        await this.provider.delete(id)
        deleted.add(id)
      }
    }
    throw new Error(`Could not clear ${noun}: others keep adding functions`)
  }

  // ============================================================================
  // Function Call Tracking (Actions)
  // ============================================================================

  /**
   * Record a function call as an Action
   */
  async trackCall(functionName: string, args: unknown): Promise<Action<FunctionCallData>> {
    await this.ensureInitialized()

    // Find the function thing
    const functionId = (await this.findAll(functionName)).at(-1)?.id

    return this.provider.perform<FunctionCallData>(
      FUNCTION_VERBS.CALL,
      undefined, // subject (caller)
      functionId, // object (the function)
      { args }
    )
  }

  /**
   * Record a successful function completion
   */
  async trackCompletion(
    callActionId: string,
    result: unknown,
    duration?: number
  ): Promise<Action<FunctionCallData>> {
    await this.ensureInitialized()

    const data: FunctionCallData = { args: undefined, result }
    if (duration !== undefined) data.duration = duration
    return this.provider.perform<FunctionCallData>(
      FUNCTION_VERBS.COMPLETE,
      undefined,
      callActionId,
      data
    )
  }

  /**
   * Record a function failure
   */
  async trackFailure(
    callActionId: string,
    error: string,
    duration?: number
  ): Promise<Action<FunctionCallData>> {
    await this.ensureInitialized()

    const data: FunctionCallData = { args: undefined, error }
    if (duration !== undefined) data.duration = duration
    return this.provider.perform<FunctionCallData>(
      FUNCTION_VERBS.FAIL,
      undefined,
      callActionId,
      data
    )
  }

  /**
   * Get call history for a function: every call, the oldest first
   */
  async getCallHistory(functionName: string): Promise<Action<FunctionCallData>[]> {
    await this.ensureInitialized()

    const calls: Action<FunctionCallData>[] = []
    for (const { id } of await this.findAll(functionName)) {
      calls.push(
        ...(await readAll((page) =>
          this.provider.listActions<FunctionCallData>({
            verb: FUNCTION_VERBS.CALL,
            object: id,
            ...page,
          })
        ))
      )
    }
    // Those of one record are in this order already
    return calls.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
  }

  /**
   * Get the latest calls of all functions, the newest first.
   *
   * Providers list the oldest call first and cannot count, so this reads every call.
   */
  async getRecentCalls(limit = 10): Promise<Action<FunctionCallData>[]> {
    await this.ensureInitialized()

    const calls = await readAll((page) =>
      this.provider.listActions<FunctionCallData>({ verb: FUNCTION_VERBS.CALL, ...page })
    )
    return calls.reverse().slice(0, Math.max(0, limit))
  }

  /**
   * Get the underlying provider for advanced operations
   */
  getProvider(): DigitalObjectsProvider {
    return this.provider
  }
}

/**
 * Create a DigitalObjectsFunctionRegistry
 *
 * @param options - Configuration options including the provider
 * @returns An initialized DigitalObjectsFunctionRegistry
 *
 * @example
 * ```ts
 * import { createMemoryProvider } from 'digital-objects'
 * import { createDigitalObjectsRegistry } from 'ai-functions'
 *
 * const provider = createMemoryProvider()
 * const registry = await createDigitalObjectsRegistry({ provider })
 *
 * // Use the registry
 * registry.set('myFunc', definedFunction)
 * const fn = registry.get('myFunc')
 * ```
 */
export async function createDigitalObjectsRegistry(
  options: DigitalObjectsRegistryOptions
): Promise<DigitalObjectsFunctionRegistry> {
  const registry = new DigitalObjectsFunctionRegistry(options)
  if (options.autoInitialize !== false) {
    await registry.initialize()
  }
  return registry
}
