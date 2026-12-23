/**
 * What a provider accepts as a tool of a model.
 *
 * @packageDocumentation
 */

import { jsonSchema, type LanguageModel } from 'ai'
import type { JSONSchema } from './types.js'

/** The longest name that OpenAI and Vertex AI accept. Anthropic accepts 128. */
const MAX_LENGTH = 64

/** The names of some tools for a model, and the way back. See {@link toolNamesForModel}. */
export interface ToolNames {
  /** The name to give to the model. An unknown name stays as it is. */
  toModel(name: string): string
  /** The own name of the tool that the model called. An unknown name stays as it is. */
  toOriginal(modelName: string): string
}

/** A short text that depends only on the name (FNV-1a) */
function hash(name: string): string {
  let value = 0x811c9dc5
  for (let i = 0; i < name.length; i++) {
    value = Math.imul(value ^ name.charCodeAt(i), 0x01000193)
  }
  return (value >>> 0).toString(36)
}

/**
 * Give each tool a name that Anthropic, OpenAI and Google all accept, such as
 * `communication_email_send` for `communication.email.send`.
 *
 * Such a name has at most 64 letters, digits, `_` and `-`, and starts with a letter or `_`:
 *
 * - Anthropic: `^[a-zA-Z0-9_-]{1,128}$`
 *   https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools
 * - OpenAI: letters, digits, `_` and `-`, at most 64
 *   https://github.com/openai/openai-node/blob/master/src/resources/shared.ts
 * - Google Vertex AI: also dots, at most 64, and starts with a letter or `_`
 *   https://docs.cloud.google.com/vertex-ai/generative-ai/docs/model-reference/function-calling
 *
 * A name that fits already stays the same, except `__proto__`. When two names would become the same, the changed ones
 * get a suffix that depends only on the name, so the order of the tools does not matter.
 *
 * @example
 * ```ts
 * const names = toolNamesForModel(['communication.email.send'])
 * names.toModel('communication.email.send') // 'communication_email_send'
 * names.toOriginal('communication_email_send') // 'communication.email.send'
 * ```
 */
export function toolNamesForModel(names: Iterable<string>): ToolNames {
  const originals = [...new Set(names)]
  const fitting = originals.map((name) => {
    const safe = name.replace(/[^a-zA-Z0-9_-]/g, '_')
    // As the key of an object, `__proto__` would set its prototype and the tool would be gone
    const isUsable = /^[a-zA-Z_]/.test(safe) && safe !== '__proto__'
    return (isUsable ? safe : `_${safe}`).slice(0, MAX_LENGTH)
  })
  const uses = new Map<string, number>()
  for (const name of fitting) uses.set(name, (uses.get(name) ?? 0) + 1)

  const toModel = new Map<string, string>()
  const toOriginal = new Map<string, string>()
  const add = (name: string, modelName: string) => {
    toModel.set(name, modelName)
    toOriginal.set(modelName, name)
  }
  const colliding: Array<[name: string, fit: string]> = []
  originals.forEach((name, i) => {
    const fit = fitting[i]!
    if (name === fit || uses.get(fit) === 1) add(name, fit)
    else colliding.push([name, fit])
  })
  for (const [name, fit] of colliding) {
    let modelName: string
    let salt = ''
    do {
      const suffix = `_${hash(name + salt)}`
      modelName = fit.slice(0, MAX_LENGTH - suffix.length) + suffix
      salt += '+'
    } while (toOriginal.has(modelName))
    add(name, modelName)
  }
  return {
    toModel: (name) => toModel.get(name) ?? name,
    toOriginal: (modelName) => toOriginal.get(modelName) ?? modelName,
  }
}

/**
 * The input of a tool for the AI SDK, from a JSON Schema of an object.
 *
 * The model gets the whole schema. Of what it sends, only the presence of the `required`
 * properties is checked. Properties that the schema does not name are left out, unless it allows them with
 * `additionalProperties`.
 */
export function toolInputForModel(schema: JSONSchema): ReturnType<typeof jsonSchema> {
  const { properties = {}, required = [] } = schema
  const { additionalProperties = false } = schema as { additionalProperties?: unknown }
  return jsonSchema(
    { additionalProperties: false, ...schema, type: 'object', properties } as Parameters<
      typeof jsonSchema
    >[0],
    {
      validate: (value) => {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          return { success: false, error: new Error('The arguments must be an object') }
        }
        const given = Object.entries(value).filter(([, item]) => item !== undefined)
        const missing = required.filter((name) => !given.some(([key]) => key === name))
        if (missing.length > 0) {
          return { success: false, error: new Error(`Missing: ${missing.join(', ')}`) }
        }
        const known = given.filter(
          ([key]) => additionalProperties !== false || Object.hasOwn(properties, key)
        )
        return { success: true, value: Object.fromEntries(known) }
      },
    }
  )
}

/** What this reads of a call of a model and of its answer, for all versions of the AI SDK */
type Named = { type?: string; name?: string; toolName?: string }
interface CallOptions {
  tools?: Named[]
  toolChoice?: Named
  prompt: Array<{ content: string | Named[] }>
}
interface Model {
  doGenerate(options: CallOptions): PromiseLike<{ content: Named[] }>
  doStream(options: CallOptions): PromiseLike<{ stream: ReadableStream<Named> }>
}

const withToolName = <T extends Named>(part: T, rename: (name: string) => string): T =>
  part.toolName === undefined ? part : { ...part, toolName: rename(part.toolName) }

/**
 * The model, which gets the names of {@link toolNamesForModel} for its tools. Whoever calls it only sees the
 * own names, in the answers too.
 */
export function withToolNames(model: LanguageModel): LanguageModel {
  if (typeof model === 'string') return model
  const target = model as unknown as Model
  const toRequest = (options: CallOptions) => {
    const used = options.prompt.flatMap(({ content }) => (Array.isArray(content) ? content : []))
    const own = [...(options.tools ?? []).map(({ name }) => name), ...used.map((p) => p.toolName)]
    const { toModel, toOriginal } = toolNamesForModel(own.filter((name) => name !== undefined))
    const request: CallOptions = {
      ...options,
      ...(options.tools && {
        tools: options.tools.map((tool) => ({ ...tool, name: toModel(tool.name!) })),
      }),
      ...(options.toolChoice && { toolChoice: withToolName(options.toolChoice, toModel) }),
      prompt: options.prompt.map((message) =>
        Array.isArray(message.content)
          ? { ...message, content: message.content.map((part) => withToolName(part, toModel)) }
          : message
      ),
    }
    return { request, toOriginal }
  }
  const doGenerate: Model['doGenerate'] = async (options) => {
    const { request, toOriginal } = toRequest(options)
    const result = await target.doGenerate(request)
    return { ...result, content: result.content.map((part) => withToolName(part, toOriginal)) }
  }
  const doStream: Model['doStream'] = async (options) => {
    const { request, toOriginal } = toRequest(options)
    const result = await target.doStream(request)
    const rename = new TransformStream<Named, Named>({
      transform: (part, controller) => controller.enqueue(withToolName(part, toOriginal)),
    })
    return { ...result, stream: result.stream.pipeThrough(rename) }
  }
  return new Proxy(model, {
    get: (object, key) =>
      key === 'doGenerate'
        ? doGenerate
        : key === 'doStream'
        ? doStream
        : Reflect.get(object, key, object),
  })
}
