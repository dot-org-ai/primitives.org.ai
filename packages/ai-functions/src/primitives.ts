/**
 * AI Function Primitives with Promise Pipelining
 *
 * All functions return AIPromise for:
 * - Dynamic schema inference from destructuring
 * - Promise pipelining without await
 * - Magical .map() for batch processing
 * - Dependency graph resolution
 *
 * @example
 * ```ts
 * // No await needed until the end!
 * const { summary, keyPoints, conclusion } = ai`write about ${topic}`
 * const isValid = is`${conclusion} is solid given ${keyPoints}`
 * const improved = ai`improve ${conclusion} using ${keyPoints}`
 *
 * // Batch processing with map
 * const ideas = list`startup ideas`
 * const evaluated = await ideas.map(idea => ({
 *   idea,
 *   viable: is`${idea} is viable`,
 *   market: ai`market size for ${idea}`,
 * }))
 *
 * // Only await at the end
 * if (await isValid) {
 *   console.log(await improved)
 * }
 * ```
 *
 * @packageDocumentation
 */

import type { AIPromise } from './ai-promise.js'
import {
  createAITemplateFunction,
  type FieldsFunction,
  createPromptPromise,
  parseTemplateWithDependencies,
  type ResultRules,
} from './ai-promise.js'
import { generateObject, generateText } from './generate.js'
import { LISTS_SCHEMA, listsFrom } from './lists.js'
import { jsonText, Later, orLater, promisesIn, settle } from './prompt.js'
import type { SimpleSchema } from './schema.js'
import type { FunctionOptions } from './template.js'
import { completeText } from './output-limit.js'
import type {
  AgenticFunctionDefinition,
  AutoDefineOptions,
  AutoDefineResult,
  CodeFunctionDefinition,
  DefinedFunction,
  FunctionDefinition,
  FunctionRegistry,
  GenerativeFunctionDefinition,
  HumanChannel,
  HumanFunctionDefinition,
} from './types.js'
import {
  createDefinedFunction,
  defineFunction,
  functions,
  generateCode,
} from './function-registry.js'
import { readFetchConfig } from './sandbox.js'

// ============================================================================
// Types
// ============================================================================

export type GenerateType =
  | 'text'
  | 'json'
  | 'code'
  | 'list'
  | 'lists'
  | 'markdown'
  | 'yaml'
  | 'diagram'
  | 'slides'
  | 'boolean'
  | 'summary'
  | 'extract'

export interface GenerateOptions {
  /** Model to use */
  model?: string
  /** System prompt */
  system?: string
  /** Temperature (0-2) */
  temperature?: number
  /** Max tokens */
  maxTokens?: number
  /** Schema for JSON output */
  schema?: SimpleSchema
  /** Language for code generation */
  language?: string
  /** Format for diagrams */
  format?: 'mermaid' | 'svg' | 'ascii'
  /** Number of slides for presentations */
  slides?: number
}

// ============================================================================
// Core generate() primitive
// ============================================================================

/**
 * Core generate primitive - all other functions use this under the hood
 */
export async function generate(
  type: GenerateType,
  prompt: string,
  options?: GenerateOptions
): Promise<unknown> {
  const { model = 'sonnet', schema, language, format, slides: slideCount, ...rest } = options || {}

  switch (type) {
    case 'text':
    case 'markdown':
      return generateTextContent(prompt, model, rest)
    case 'json':
      return generateJsonContent(prompt, model, schema, rest)
    case 'code':
      return generateCodeContent(prompt, model, language || 'typescript', rest)
    case 'list':
      return generateListContent(prompt, model, rest)
    case 'lists':
      return generateListsContent(prompt, model, rest)
    case 'boolean':
      return generateBooleanContent(prompt, model, rest)
    case 'summary':
      return generateSummaryContent(prompt, model, rest)
    case 'extract':
      return generateExtractContent(prompt, model, schema, rest)
    case 'yaml':
      return generateYamlContent(prompt, model, rest)
    case 'diagram':
      return generateDiagramContent(prompt, model, format || 'mermaid', rest)
    case 'slides':
      return generateSlidesContent(prompt, model, slideCount || 10, rest)
    default:
      throw new Error(`Unknown generate type: ${type}`)
  }
}

// Helper functions
async function generateTextContent(
  prompt: string,
  model: string,
  options: GenerateOptions
): Promise<string> {
  const result = await generateText({
    model,
    prompt,
    ...(options.system !== undefined && { system: options.system }),
    ...(options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return completeText(result, options.maxTokens)
}

async function generateJsonContent(
  prompt: string,
  model: string,
  schema: SimpleSchema | undefined,
  options: GenerateOptions
): Promise<unknown> {
  const effectiveSchema = schema || { result: 'The generated result' }
  const result = await generateObject({
    model,
    schema: effectiveSchema,
    prompt,
    ...(options.system !== undefined && { system: options.system }),
    ...(options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return result.object
}

async function generateCodeContent(
  prompt: string,
  model: string,
  language: string,
  options: GenerateOptions
): Promise<string> {
  const result = await generateObject({
    model,
    schema: { code: `The ${language} implementation code` },
    prompt: `Generate ${language} code for: ${prompt}`,
    system: `You are an expert ${language} developer. Generate clean, well-documented code.`,
    ...(options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return (result.object as { code: string }).code
}

async function generateListContent(
  prompt: string,
  model: string,
  options: GenerateOptions
): Promise<string[]> {
  const result = await generateObject({
    model,
    schema: { items: ['List items'] },
    prompt,
    system: options.system || 'Generate a list of items based on the prompt.',
    ...(options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return (result.object as { items: string[] }).items
}

async function generateListsContent(
  prompt: string,
  model: string,
  options: GenerateOptions
): Promise<Record<string, string[]>> {
  const result = await generateObject({
    model,
    schema: LISTS_SCHEMA,
    prompt: `Generate categorized lists for: ${prompt}\n\nFirst identify appropriate category names, then provide the lists as a JSON object.`,
    system:
      options.system ||
      'Generate multiple categorized lists. Determine appropriate categories based on the prompt.',
    ...(options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return listsFrom(result.object)
}

async function generateBooleanContent(
  prompt: string,
  model: string,
  options: GenerateOptions
): Promise<boolean> {
  const result = await generateObject({
    model,
    schema: { answer: 'true | false' },
    prompt,
    system: options.system || 'Answer the question with true or false.',
    temperature: options.temperature ?? 0,
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return (result.object as { answer: string }).answer === 'true'
}

async function generateSummaryContent(
  prompt: string,
  model: string,
  options: GenerateOptions
): Promise<string> {
  const result = await generateObject({
    model,
    schema: { summary: 'A concise summary of the content' },
    prompt: `Summarize the following:\n\n${prompt}`,
    system: options.system || 'Create a clear, concise summary.',
    ...(options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return (result.object as { summary: string }).summary
}

async function generateExtractContent(
  prompt: string,
  model: string,
  schema: SimpleSchema | undefined,
  options: GenerateOptions
): Promise<unknown[]> {
  const effectiveSchema = schema || {
    items: ['Array of extracted items as strings - extract ALL matching items from the text'],
  }
  const result = await generateObject({
    model,
    schema: effectiveSchema,
    prompt: `Extract the following from the text below. Return ALL matching items in the items array.

Task: ${prompt}

IMPORTANT: Return the extracted items as an array. If the task asks for email addresses, return all email addresses found. If it asks for names, return all names found. Do not return an empty array if there are items to extract.`,
    system:
      options.system ||
      'You are a precise data extraction assistant. Extract exactly what is requested and return it as an array of items. Be thorough - find ALL matching items in the text.',
    temperature: options.temperature ?? 0, // Use low temperature for extraction tasks
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  const obj = result.object as Record<string, unknown>
  if ('items' in obj && Array.isArray(obj['items'])) {
    return obj['items']
  }
  return Object.values(obj).flat() as unknown[]
}

async function generateYamlContent(
  prompt: string,
  model: string,
  options: GenerateOptions
): Promise<string> {
  const result = await generateObject({
    model,
    schema: { yaml: 'The YAML content' },
    prompt: `Generate YAML for: ${prompt}`,
    system: options.system || 'Generate valid YAML content.',
    ...(options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return (result.object as { yaml: string }).yaml
}

async function generateDiagramContent(
  prompt: string,
  model: string,
  format: string,
  options: GenerateOptions
): Promise<string> {
  const result = await generateObject({
    model,
    schema: { diagram: `The ${format} diagram code` },
    prompt: `Generate a ${format} diagram for: ${prompt}`,
    system: options.system || `Generate ${format} diagram syntax.`,
    ...(options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return (result.object as { diagram: string }).diagram
}

async function generateSlidesContent(
  prompt: string,
  model: string,
  slideCount: number,
  options: GenerateOptions
): Promise<string> {
  const result = await generateObject({
    model,
    schema: { slides: `Slidev/Marp markdown with ${slideCount} slides` },
    prompt: `Generate a ${slideCount}-slide presentation about: ${prompt}`,
    system: options.system || 'Generate markdown slides in Slidev/Marp format.',
    ...(options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.maxTokens !== undefined && { maxTokens: options.maxTokens }),
  })
  return (result.object as { slides: string }).slides
}

// ============================================================================
// AIPromise-based Functions
// ============================================================================

/**
 * General-purpose AI function with dynamic schema inference
 *
 * @example
 * ```ts
 * // Without a field, the answer is in `result`. For a text, use `write`
 * const { result } = await ai`write a poem about ${topic}`
 *
 * // Dynamic schema from destructuring - no await needed!
 * const { summary, keyPoints, conclusion } = ai`write about ${topic}`
 * console.log(await summary)
 *
 * // Chain with other functions
 * const isValid = is`${conclusion} is solid`
 * const improved = ai`improve ${conclusion}`
 * ```
 */
export const ai = createAITemplateFunction<unknown>('object') as FieldsFunction<unknown, any>

/**
 * Generate text content
 *
 * @example
 * ```ts
 * const post = await write`blog post about ${topic}`
 * ```
 */
export const write = createAITemplateFunction<string>('text')

/**
 * Generate code
 *
 * @example
 * ```ts
 * const source = await code`email validation function`
 * ```
 */
export const code = createAITemplateFunction<string>('text', {
  system: 'You are an expert programmer. Generate clean, well-documented code.',
})

/**
 * Generate a list of items with .map() support
 *
 * @example
 * ```ts
 * // Simple list
 * const ideas = await list`startup ideas`
 *
 * // With map - batch processes in ONE call!
 * const evaluated = await list`startup ideas`.map(idea => ({
 *   idea,
 *   viable: is`${idea} is viable`,
 *   market: ai`market size for ${idea}`,
 * }))
 *
 * // Async iteration
 * for await (const idea of list`startup ideas`) {
 *   console.log(idea)
 * }
 * ```
 */
export const list = createAITemplateFunction<string[]>('list')

/**
 * Generate multiple named lists with dynamic schema
 *
 * @example
 * ```ts
 * // Destructuring infers the schema, so do it before `await`
 * const { pros, cons } = lists`pros and cons of ${topic}`
 * console.log(await pros, await cons)
 *
 * // Pipeline with other functions
 * const { benefits, risks, costs } = lists`analysis of ${project}`
 * const summary = write`summarize: benefits=${benefits}, risks=${risks}`
 * console.log(await summary)
 * ```
 */
export const lists = createAITemplateFunction<Record<string, string[]>>('lists') as FieldsFunction<
  Record<string, string[]>,
  string[]
>

/**
 * Extract a list of texts
 *
 * @example
 * ```ts
 * const emails = await extract`email addresses from ${text}`
 *
 * // For objects, use `generate`
 * const contacts = await generate('extract', `contacts from ${text}`, {
 *   schema: { items: [{ name: 'Full name', email: 'Email address' }] },
 * })
 * ```
 */
export const extract = createAITemplateFunction<unknown[]>('extract')

/**
 * Summarize text
 *
 * @example
 * ```ts
 * const summary = await summarize`${longArticle}`
 * ```
 */
export const summarize = createAITemplateFunction<string>('text', {
  system: 'Create a clear, concise summary.',
})

/**
 * Check if something is true/false
 *
 * @example
 * ```ts
 * // Simple check
 * const isColor = await is`${topic} a color`
 *
 * // Pipeline - no await needed!
 * const { conclusion } = ai`write about ${topic}`
 * const isValid = is`${conclusion} is well-argued`
 * if (await isValid) { ... }
 * ```
 */
export const is = createAITemplateFunction<boolean>('boolean')

/**
 * Generate a diagram
 *
 * @example
 * ```ts
 * const authentication = await diagram`user authentication flow`
 * ```
 */
export const diagram = createAITemplateFunction<string>('text', {
  system: 'Generate a Mermaid diagram.',
})

/**
 * Generate presentation slides
 *
 * @example
 * ```ts
 * const deck = await slides`quarterly review`
 * ```
 */
export const slides = createAITemplateFunction<string>('text', {
  system: 'Generate markdown slides in Slidev/Marp format.',
})

/**
 * Generate an image
 *
 * Not supported yet: it always throws. It used to ask a model for text and returned that, not a `Buffer`.
 * `image()` of `digital-workers` generates images.
 */
export const image: ReturnType<typeof createAITemplateFunction<Buffer>> = () => {
  throw new Error('image() is not supported yet: it cannot generate an image.')
}

/**
 * Generate a video
 *
 * Not supported yet: it always throws. It used to ask a model for text and returned that, not a `Buffer`.
 * `video()` of `digital-workers` generates videos.
 */
export const video: ReturnType<typeof createAITemplateFunction<Buffer>> = () => {
  throw new Error('video() is not supported yet: it cannot generate a video.')
}

// ============================================================================
// Agentic Functions
// ============================================================================

/**
 * Describe how a task would be done. Calls no tools and does nothing itself
 *
 * @example
 * ```ts
 * import { do as act } from 'ai-functions'
 *
 * const { summary, actions } = await act`send welcome email to ${user}`
 * ```
 */
const doImpl = createAITemplateFunction<{ summary: string; actions: string[] }>('object', {
  baseSchema: {
    summary: 'Summary of what was done',
    actions: ['List of actions taken'],
  },
  system: 'You are a task executor. Describe what actions you would take.',
})

export { doImpl as do }

/**
 * Write what a model knows about a topic. Does not search or read the web
 *
 * @example
 * ```ts
 * const { summary, findings, sources } = await research`${competitor} vs our product`
 * ```
 */
export const research = createAITemplateFunction<{
  summary: string
  findings: string[]
  sources: string[]
}>('object', {
  baseSchema: {
    summary: 'Summary of the research',
    findings: ['List of findings'],
    sources: ['List of sources'],
  },
  system: 'You are a research analyst. Provide thorough research.',
})

// ============================================================================
// Web Functions
// ============================================================================

/**
 * Read a URL and convert to markdown
 *
 * Not supported yet: it always throws. It used to ask a model, which cannot open the URL and made the
 * content up. Fetch the page yourself and pass its text to another function, such as `summarize`.
 */
export const read: ReturnType<typeof createAITemplateFunction<string>> = () => {
  throw new Error(
    'read() is not supported yet: it cannot open a URL. Fetch the page and pass its text instead.'
  )
}

/**
 * Browse a URL with browser automation
 *
 * Not supported yet: it always rejects. It used to return an object whose methods did nothing and
 * returned made-up data.
 */
export async function browse(
  _urlOrStrings: string | TemplateStringsArray,
  ..._args: unknown[]
): Promise<{
  do: (action: string) => Promise<void>
  extract: (query: string) => Promise<unknown>
  screenshot: () => Promise<Buffer>
  close: () => Promise<void>
}> {
  throw new Error('browse() is not supported yet: it has no browser to open a page with.')
}

// ============================================================================
// Decision Functions
// ============================================================================

/**
 * LLM as judge - compare options and pick the best
 *
 * Throws if the model does not give the number of one of the options.
 *
 * @example
 * ```ts
 * const winner = await decide`higher click-through rate`(headlineA, headlineB)
 * ```
 */
export function decide(
  criteriaOrStrings: string | TemplateStringsArray,
  ...templateArgs: unknown[]
): <T>(...options: T[]) => AIPromise<T> {
  const isTemplate = Array.isArray(criteriaOrStrings) && 'raw' in criteriaOrStrings
  const strings: readonly string[] = isTemplate ? criteriaOrStrings : [criteriaOrStrings as string]
  const values = isTemplate ? templateArgs.map((value) => value ?? '') : []

  return <T>(...options: T[]): AIPromise<T> => {
    const descriptions = options.map((option) => {
      const promises = promisesIn(option)
      return promises.length > 0
        ? new Later(async () => jsonText(await settle(option)), promises)
        : orLater(() => jsonText(option))
    })
    const parts = [
      'Given these options:\n',
      ...options.map((_option, i) => `${i > 0 ? '\n' : ''}Option ${i + 1}: `),
    ]
    const [start = '', ...rest] = strings
    parts.push(`\n\nChoose the best option based on: ${start}`, ...rest)
    // The first two texts have no value between them
    const texts = [`${parts[0]}${parts[1]}`, ...parts.slice(2)]

    return createPromptPromise<T>(
      parseTemplateWithDependencies(
        texts as unknown as TemplateStringsArray,
        ...descriptions,
        ...values
      ),
      {
        type: 'object',
        rules: {
          schema: () => ({
            chosenIndex: 'The index (1-based) of the best option as a number',
            reasoning: 'Brief explanation of why this option is best',
          }),
          finish: (generated, done) => (done ? chosenOption(options, generated) : generated),
        },
      }
    )
  }
}

/** The option with the 1-based number that a model gave. Throws if there is none. */
function chosenOption<T>(options: T[], generated: unknown): T {
  const { chosenIndex } = (generated ?? {}) as { chosenIndex?: unknown }
  const index =
    typeof chosenIndex === 'string' && /^\s*\d+\s*$/.test(chosenIndex)
      ? Number(chosenIndex)
      : chosenIndex
  if (Number.isInteger(index) && (index as number) >= 1 && (index as number) <= options.length) {
    return options[(index as number) - 1] as T
  }
  throw new Error(
    `The model chose none of the ${options.length} options: ${JSON.stringify(chosenIndex)}`
  )
}

// ============================================================================
// Human-in-the-Loop Functions
// ============================================================================

/**
 * A request for a person, which nobody has received or answered.
 *
 * `ask`, `approve` and `review` only write it. Send it yourself, or use `digital-workers` or
 * `human-in-the-loop`, which ask a person and return the answer.
 */
export interface HumanResult<T = unknown> {
  /** Always true: nobody was asked */
  pending: true
  /** An ID for this request, to match an answer with it. Not made by the model. */
  requestId: string
  /** The request, as the person will read it. A part of a stream may not have it yet. */
  text?: string
  /** Never set. No model can answer for a person. */
  response?: T
  /** Never set */
  respondedBy?: string
  /** Never set */
  respondedAt?: Date
  /** The request for one channel: see `channel` of `HumanRequestOptions` */
  artifacts?: {
    slackBlocks?: unknown[]
    emailHtml?: string
    webComponent?: string
    smsText?: string
  }
}

export interface HumanRequestOptions extends FunctionOptions {
  /**
   * Also write `artifacts` for this channel: `slackBlocks` for workspace, `emailHtml` for email,
   * `smsText` for sms, and `webComponent` for web and chat. Nothing is sent.
   */
  channel?: HumanChannel
}

/** @deprecated Use `HumanRequestOptions`. `ask`, `approve` and `review` take no other options. */
export type HumanOptions = HumanRequestOptions

type Artifact = keyof NonNullable<HumanResult['artifacts']>

const ARTIFACTS: Record<Artifact, SimpleSchema> = {
  slackBlocks: ['Slack Block Kit block, as JSON'],
  emailHtml: 'The request as the HTML body of an email',
  webComponent: 'The request as a React component',
  smsText: 'The request as an SMS of at most 160 characters',
}

const CHANNEL_ARTIFACT: Partial<Record<HumanChannel, Artifact>> = {
  workspace: 'slackBlocks',
  email: 'emailHtml',
  sms: 'smsText',
  web: 'webComponent',
  chat: 'webComponent',
}

/** Let the model write a request, and take nothing else from it */
function humanRequestRules({ channel }: HumanRequestOptions): ResultRules {
  const requestId = crypto.randomUUID()
  const artifact = channel && CHANNEL_ARTIFACT[channel]
  return {
    schema: (accessedProps) => {
      const text = 'The request, as the person will read it'
      if (artifact) return { text, artifacts: { [artifact]: ARTIFACTS[artifact] } }
      return accessedProps.has('artifacts') ? { text, artifacts: ARTIFACTS } : { text }
    },
    finish: (generated): HumanResult => {
      const { text, artifacts } = (
        typeof generated === 'string' ? { text: generated } : generated ?? {}
      ) as { text?: unknown; artifacts?: Record<string, unknown> | null }
      const written = Object.keys(ARTIFACTS).flatMap((key) =>
        artifacts?.[key] === undefined ? [] : [[key, artifacts[key]]]
      )
      return {
        pending: true,
        requestId,
        ...(typeof text === 'string' && { text }),
        ...(written.length > 0 && { artifacts: Object.fromEntries(written) }),
      }
    },
  }
}

type HumanRequestFunction<T> = ((
  strings: TemplateStringsArray,
  ...values: unknown[]
) => AIPromise<HumanResult<T>>) &
  ((prompt: string, options?: HumanRequestOptions) => AIPromise<HumanResult<T>>)

const createHumanRequestFunction = <T>(what: string): HumanRequestFunction<T> =>
  createAITemplateFunction<HumanResult<T>>(
    'object',
    {
      system: `Write ${what} for a person. Nobody has read or answered it yet, so state no answer.`,
    },
    humanRequestRules
  )

/**
 * Write a question for a person. **This asks nobody**, so the result is always `pending`.
 *
 * For an answer, use `ask` of `digital-workers`, or `human-in-the-loop`.
 */
export const ask = createHumanRequestFunction<string>('a question')

/**
 * Write an approval request for a person. **This asks nobody**, so the result is always
 * `pending` and never an approval. The result is an object, so `if (await approve(…))` is
 * always true.
 *
 * For a decision, use `approve` of `digital-workers`, or `human-in-the-loop`.
 */
export const approve = createHumanRequestFunction<{ approved: boolean; notes?: string }>(
  'an approval request'
)

/**
 * Write a review request for a person. **This asks nobody**, so the result is always `pending`.
 *
 * For a review, use `human-in-the-loop`.
 */
export const review = createHumanRequestFunction<{
  rating?: number
  feedback: string
  approved?: boolean
}>('a review request')

// ============================================================================
// Auto-Define Functions
//
// Inlined from former ai-proxy.ts. These helpers provide the auto-define
// convenience layer (analyze a name + example args, infer a function type and
// schema, register it). Property-access tracking lives entirely in
// ai-promise.ts; this section is a shallow dispatch over define() and
// generateObject().
// ============================================================================

const FUNCTION_TYPES = ['code', 'generative', 'agentic', 'human'] as const
const HUMAN_CHANNELS = ['chat', 'email', 'phone', 'sms', 'workspace', 'web'] as const

/** The type that a model chose. Throws if there is none, because a guess could answer for a person. */
function chosenType(name: string, type: unknown): AutoDefineResult['type'] {
  const text = typeof type === 'string' ? type.trim().toLowerCase() : undefined
  const chosen = FUNCTION_TYPES.find((each) => each === text)
  if (chosen) return chosen
  throw new Error(
    `The model gave no known type for the function '${name}': ${JSON.stringify(type)}. ` +
      'Define it with define.code(), define.generative(), define.agentic() or define.human().'
  )
}

/** The channel that a model chose, or web */
const chosenChannel = (channel: unknown): HumanChannel =>
  channel === 'slack' ? 'workspace' : HUMAN_CHANNELS.find((each) => each === channel) ?? 'web'

/**
 * Analyze a function call and determine what type of function it should be
 */
async function analyzeFunction(
  name: string,
  args: Record<string, unknown>,
  fetch: AutoDefineOptions['fetch']
): Promise<AutoDefineResult> {
  // Convert camelCase/snake_case to readable name
  const readableName = name
    .replace(/([A-Z])/g, ' $1')
    .replace(/_/g, ' ')
    .toLowerCase()
    .trim()

  const argDescriptions = Object.entries(args)
    .map(([key, value]) => {
      const type = Array.isArray(value) ? 'array' : typeof value
      return `  - ${key}: ${type} (example: ${JSON.stringify(value).slice(0, 50)})`
    })
    .join('\n')

  const result = await generateObject({
    model: 'sonnet',
    schema: {
      type: FUNCTION_TYPES.join(' | '),
      reasoning: 'Why this function type is appropriate (1-2 sentences)',
      description: 'What this function does',
      output: 'string | object | image | video | audio',
      returnType: 'Schema for the return type as a SimpleSchema object',
      system: 'System prompt for the AI (if generative/agentic)',
      promptTemplate: 'Prompt template with {{arg}} placeholders',
      instructions: 'Instructions for agentic/human functions',
      needsTools: 'true | false',
      suggestedTools: ['Names of tools that might be needed'],
      channel: HUMAN_CHANNELS.join(' | '),
    },
    system: `You are an expert at designing AI functions. Analyze the function name and arguments to determine the best function type.

Function Types:
- "code": A DETERMINISTIC algorithm with no model at run time — a pure calculation, data transformation, or rule that always produces the same output for the same input (e.g. tax math, parsing, formatting). A self-contained TypeScript body can be written for it once.
- "generative": For generating content (text, summaries, translations, creative writing, structured data) — needs a model on every call
- "agentic": For complex tasks requiring multiple steps, research, or tool use (research, planning, multi-step workflows)
- "human": For tasks requiring human judgment, approval, or input (approvals, reviews, decisions)

Guidelines:
- Most functions should be "generative" - they generate content or structured data
- Use "code" ONLY when the task is a deterministic algorithm expressible as a self-contained function body (no model, no external state). If it needs a model at run time, it is "generative", not "code".
- Use "agentic" when the task requires research, multiple steps, or external tool use
- Use "human" when human judgment/approval is essential. If the result says what a person approved, decided, reviewed or answered, it is "human", and never another type. No model may answer for a person`,
    prompt: `Analyze this function call and determine how to define it:

Function Name: ${name}
Readable Name: ${readableName}
Arguments:
${argDescriptions || '  (no arguments)'}

Determine:
1. What type of function this should be
2. What it should return
3. How it should be implemented`,
  })

  const analysis = result.object as {
    type: unknown
    reasoning: string
    description: string
    output: string
    returnType: unknown
    system: string
    promptTemplate: string
    instructions: string
    needsTools: string
    suggestedTools: string[]
    channel: unknown
  }
  const type = chosenType(name, analysis.type)

  // Build the function definition based on the analysis
  let definition: FunctionDefinition

  const baseDefinition = {
    name,
    description: analysis.description,
    args: inferArgsSchema(args),
    returnType: analysis.returnType as SimpleSchema,
  }

  switch (type) {
    case 'code': {
      // `Code` is deterministic — it cannot be a call-time model invocation.
      // Author a self-contained TS body ONCE here (at define time), then carry
      // it as an inline `code` body so every subsequent call is deterministic.
      const authored = await generateCode(
        {
          name,
          description: analysis.description,
          args: baseDefinition.args,
          returnType: baseDefinition.returnType,
          language: 'typescript',
          instructions: `${
            analysis.instructions ?? ''
          }\n\nWrite the body of a single function that receives a parameter named \`args\` (an object with the keys above) and \`return\`s the result. Do not include the function signature, imports, or surrounding declarations — only the statements that go inside the function body.`.trim(),
        },
        args
      )
      definition = {
        ...baseDefinition,
        type: 'code' as const,
        language: 'typescript' as const,
        instructions: analysis.instructions,
        code: authored,
        ...(fetch !== undefined && { fetch }),
      }
      break
    }

    case 'agentic':
      definition = {
        ...baseDefinition,
        type: 'agentic' as const,
        instructions: analysis.instructions || `Complete the ${readableName} task`,
        promptTemplate: analysis.promptTemplate,
        tools: [], // Tools would need to be provided separately
        maxIterations: 10,
      }
      break

    case 'human':
      definition = {
        ...baseDefinition,
        type: 'human' as const,
        channel: chosenChannel(analysis.channel),
        instructions:
          analysis.instructions || `Please review and respond to this ${readableName} request`,
        promptTemplate: analysis.promptTemplate,
      }
      break

    case 'generative':
      definition = {
        ...baseDefinition,
        type: 'generative' as const,
        output: (analysis.output || 'object') as 'string' | 'object' | 'image' | 'video',
        system: analysis.system,
        promptTemplate: analysis.promptTemplate || `{{${Object.keys(args)[0] || 'input'}}}`,
      }
      break
  }

  return {
    type,
    reasoning: analysis.reasoning,
    definition,
  }
}

/**
 * Infer a schema from example arguments
 */
function inferArgsSchema(
  args: Record<string, unknown>
): Record<string, string | string[] | Record<string, unknown>> {
  const schema: Record<string, string | string[] | Record<string, unknown>> = {}

  for (const [key, value] of Object.entries(args)) {
    if (typeof value === 'string') {
      schema[key] = `The ${key.replace(/([A-Z])/g, ' $1').toLowerCase()}`
    } else if (typeof value === 'number') {
      schema[key] = `The ${key.replace(/([A-Z])/g, ' $1').toLowerCase()} (number)`
    } else if (typeof value === 'boolean') {
      schema[key] = `Whether ${key.replace(/([A-Z])/g, ' $1').toLowerCase()} (boolean)`
    } else if (Array.isArray(value)) {
      if (value.length > 0 && typeof value[0] === 'string') {
        schema[key] = [`List of ${key.replace(/([A-Z])/g, ' $1').toLowerCase()}`]
      } else {
        schema[key] = [`Items for ${key.replace(/([A-Z])/g, ' $1').toLowerCase()}`]
      }
    } else if (typeof value === 'object' && value !== null) {
      schema[key] = inferArgsSchema(value as Record<string, unknown>)
    } else {
      schema[key] = `The ${key.replace(/([A-Z])/g, ' $1').toLowerCase()}`
    }
  }

  return schema
}

/** The same text for a `fetch` with the same effect: no value is `true`, and `null` is `false` */
const networkOf = (fetch: AutoDefineOptions['fetch'] = true): string =>
  JSON.stringify(Array.isArray(fetch) ? [...new Set(fetch)].sort() : fetch ?? false)

/**
 * Auto-define a function based on its name and arguments, or define with explicit definition
 *
 * When called with (name, args), uses AI to analyze and determine:
 * - What type of function it should be (code, generative, agentic, human)
 * - What it should return
 * - How it should be implemented
 *
 * If it is a code function, a model writes the code, and by default that code can reach the network.
 * `{ fetch: false }` as the third argument prevents that. The `ai` proxy has no such option.
 *
 * @example
 * ```ts
 * // Auto-define from name and example args
 * const planTrip = await define('planTrip', { destination: 'Tokyo', travelers: 2 })
 *
 * // If a model writes code for it, that code gets no network
 * const addTax = await define('addTax', { amount: 100, rate: 0.2 }, { fetch: false })
 *
 * // Or define explicitly
 * const summarize = define.generative({
 *   name: 'summarize',
 *   args: { text: 'Text to summarize' },
 *   output: 'string',
 * })
 *
 * // Or with full definition
 * const fn = defineFunction({
 *   type: 'generative',
 *   name: 'translate',
 *   args: { text: 'Text', lang: 'Target language' },
 *   output: 'string',
 * })
 * ```
 */
async function autoDefineImpl(
  name: string,
  args: Record<string, unknown>,
  options?: AutoDefineOptions | null
): Promise<DefinedFunction> {
  const fetch = readFetchConfig(options?.fetch)

  // Check if already defined
  const existing = functions.get(name)
  if (existing) {
    const { definition } = existing
    if (
      fetch !== undefined &&
      definition.type === 'code' &&
      definition.handler === undefined &&
      networkOf(definition.fetch) !== networkOf(fetch)
    ) {
      throw new Error(
        `Function '${name}' is already defined with another \`fetch\`. ` +
          `Delete it first with functions.delete('${name}'), or use another name.`
      )
    }
    return existing
  }

  // Analyze and define the function
  const { definition } = await analyzeFunction(name, args, fetch)

  // Create the defined function
  const definedFn = createDefinedFunction(definition)

  // Store in registry
  functions.set(name, definedFn)

  return definedFn
}

/**
 * Define functions - auto-define or use typed helpers
 */
export const define = Object.assign(autoDefineImpl, {
  /**
   * Define a **deterministic** code function (a handler — no LLM at call time).
   *
   * Supply a `handler` (canonical) or an inline `code` body. To have a model
   * *author* code instead, use {@link generateCode} or `define.generative`.
   */
  code: <TOutput, TInput>(
    definition: Omit<CodeFunctionDefinition<TOutput, TInput>, 'type'>
  ): DefinedFunction<TOutput, TInput> => {
    // By name, because the spread misses one that is inherited, and then the network is open
    const { fetch } = definition
    const fn = defineFunction({
      type: 'code',
      ...definition,
      ...(fetch !== undefined && { fetch }),
    } as CodeFunctionDefinition<TOutput, TInput>)
    functions.set(definition.name, fn as DefinedFunction)
    return fn
  },

  /**
   * Define a generative function
   */
  generative: <TOutput, TInput>(
    definition: Omit<GenerativeFunctionDefinition<TOutput, TInput>, 'type'>
  ): DefinedFunction<TOutput, TInput> => {
    const fn = defineFunction({ type: 'generative', ...definition } as GenerativeFunctionDefinition<
      TOutput,
      TInput
    >)
    functions.set(definition.name, fn as DefinedFunction)
    return fn
  },

  /**
   * Define an agentic function
   */
  agentic: <TOutput, TInput>(
    definition: Omit<AgenticFunctionDefinition<TOutput, TInput>, 'type'>
  ): DefinedFunction<TOutput, TInput> => {
    const fn = defineFunction({ type: 'agentic', ...definition } as AgenticFunctionDefinition<
      TOutput,
      TInput
    >)
    functions.set(definition.name, fn as DefinedFunction)
    return fn
  },

  /**
   * Define a human-in-the-loop function
   */
  human: <TOutput, TInput>(
    definition: Omit<HumanFunctionDefinition<TOutput, TInput>, 'type'>
  ): DefinedFunction<TOutput, TInput> => {
    const fn = defineFunction({ type: 'human', ...definition } as HumanFunctionDefinition<
      TOutput,
      TInput
    >)
    functions.set(definition.name, fn as DefinedFunction)
    return fn
  },
})

// ============================================================================
// AI Proxy - Smart AI Client with Auto-Definition
// ============================================================================

/** Known built-in method names that should not be auto-defined */
const BUILTIN_METHODS = new Set([
  'do',
  'is',
  'code',
  'decide',
  'diagram',
  'generate',
  'image',
  'video',
  'write',
  'list',
  'lists',
  'functions',
  'define',
  'defineFunction',
  'then',
  'catch',
  'finally',
])

/**
 * Type for the AI proxy with auto-define capability
 */
export interface AIProxy {
  /** Function registry */
  functions: FunctionRegistry
  /** Define functions */
  define: typeof define
  /** Define a function with full definition */
  defineFunction: typeof defineFunction
  /** Dynamic function calls */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any
}

/**
 * Create a smart AI client that auto-defines functions on first call
 *
 * @example
 * ```ts
 * const ai = createSmartAI()
 *
 * // First call - auto-defines the function
 * const trip = await ai.planTrip({
 *   destination: 'Tokyo',
 *   dates: { start: '2024-03-01', end: '2024-03-10' },
 *   travelers: 2,
 * })
 *
 * // Second call - uses cached definition (in-memory)
 * const trip2 = await ai.planTrip({
 *   destination: 'Paris',
 *   dates: { start: '2024-06-01', end: '2024-06-07' },
 *   travelers: 4,
 * })
 *
 * // Access registry and define
 * console.log(ai.functions.list()) // ['planTrip']
 * ai.define.generative({ name: 'summarize', ... })
 * ```
 */
export function createSmartAI(): AIProxy {
  const base = {
    functions,
    define,
    defineFunction,
  }

  return new Proxy(base as AIProxy, {
    get(target, prop: string) {
      // Return built-in properties
      if (prop in target) {
        return (target as Record<string, unknown>)[prop]
      }

      // Skip internal properties
      if (typeof prop === 'symbol' || prop.startsWith('_') || BUILTIN_METHODS.has(prop)) {
        return undefined
      }

      // Return a function that auto-defines and calls
      return async (args: Record<string, unknown> = {}) => {
        // Check if function is already defined
        let fn = functions.get(prop)

        if (!fn) {
          // Auto-define the function
          fn = await define(prop, args)
        }

        // Call the function
        return fn.call(args)
      }
    },
  })
}

/**
 * Default AI proxy instance with auto-define capability.
 *
 * This is the smart proxy `aiProxy` (re-exported from index.ts as `aiProxy`).
 * It is intentionally distinct from the `ai` template-tag primitive above —
 * see `ai` (line ~354) for the template function used like `ai\`...\``.
 *
 * @example
 * ```ts
 * import { aiProxy } from 'ai-functions'
 *
 * // Auto-define and call
 * const result = await aiProxy.summarize({ text: 'Long article...' })
 *
 * // Access functions registry
 * aiProxy.functions.list()
 *
 * // Define explicitly
 * aiProxy.define.generative({ name: 'translate', ... })
 * ```
 */
export const aiProxy: AIProxy = createSmartAI()
