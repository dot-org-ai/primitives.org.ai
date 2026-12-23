/**
 * Tool Definition Utilities
 *
 * Provides helpers for defining tools with type safety
 * and automatic schema conversion.
 *
 * @packageDocumentation
 */

import { isZodSchema, type JSONSchema } from 'ai-functions'
import { zodToJsonSchema } from 'zod-to-json-schema'
import type {
  AnyTool,
  Tool,
  ToolParameter,
  DefineToolOptions,
  ToolContext,
  ToolResult,
  Schema,
  ToolRegistry,
} from './types.js'
import { registry } from './registry.js'
import { errorMessage } from './error-message.js'

/**
 * A tool needs something that the host did not give, such as a provider or a handler.
 * Nothing was done. `createToolExecutor` returns it with the code `TOOL_NOT_CONFIGURED`.
 */
export class ToolNotConfiguredError extends Error {
  readonly code = 'TOOL_NOT_CONFIGURED'

  constructor(readonly toolId: string, reason: string) {
    super(`The tool "${toolId}" is not available here: ${reason}. A retry will not help.`)
    this.name = 'ToolNotConfiguredError'
  }
}

/**
 * Convert a schema to JSON Schema format. A Zod schema gives what the caller must send,
 * before defaults and transforms.
 */
function toJSONSchema(schema: Schema, toolId: string): JSONSchema {
  if (isZodSchema(schema)) {
    if ('_zod' in schema) {
      throw new Error(
        `The input of the tool "${toolId}" is a schema of Zod 4, which cannot be converted here. Pass z.toJSONSchema(schema, { io: 'input' }) instead.`
      )
    }
    const { $schema: _, ...jsonSchema } = zodToJsonSchema(schema, {
      $refStrategy: 'none',
      pipeStrategy: 'input',
    }) as JSONSchema
    return jsonSchema
  }
  return schema as JSONSchema
}

/**
 * Convert a schema definition to tool parameters
 */
function schemaToParameters(schema: Schema, toolId: string): ToolParameter[] {
  const jsonSchema = toJSONSchema(schema, toolId)

  if (jsonSchema.type !== 'object' || !jsonSchema.properties) {
    // Single parameter
    return [
      {
        name: 'input',
        description: jsonSchema.description || 'Input value',
        schema: jsonSchema,
        required: true,
      },
    ]
  }

  const required = jsonSchema.required || []

  return Object.entries(jsonSchema.properties).map(([name, propSchema]) => ({
    name,
    description: (propSchema as JSONSchema).description || `Parameter: ${name}`,
    schema: propSchema as JSONSchema,
    required: required.includes(name),
    default: (propSchema as JSONSchema).default,
  }))
}

/**
 * Define a new tool with type safety
 *
 * @example
 * ```ts
 * const sendEmail = defineTool({
 *   id: 'communication.email.send',
 *   name: 'Send Email',
 *   description: 'Send an email to one or more recipients',
 *   category: 'communication',
 *   subcategory: 'email',
 *   input: {
 *     type: 'object',
 *     properties: {
 *       to: { type: 'array', items: { type: 'string' }, description: 'Recipients' },
 *       subject: { type: 'string', description: 'Email subject' },
 *       body: { type: 'string', description: 'Email body' },
 *     },
 *     required: ['to', 'subject', 'body'],
 *   },
 *   handler: async (input) => {
 *     // Send email logic
 *     return { success: true, messageId: 'msg_123' }
 *   },
 * })
 * ```
 */
export function defineTool<TInput, TOutput>(
  options: DefineToolOptions<TInput, TOutput>
): Tool<TInput, TOutput> {
  const tool: Tool<TInput, TOutput> = {
    id: options.id,
    name: options.name,
    description: options.description,
    category: options.category,
    ...(options.subcategory !== undefined && { subcategory: options.subcategory }),
    // SVO co-design (aip-oejp) — all optional. Verb auto-registration in
    // digital-objects is intentionally deferred (see bead aip-oejp follow-up):
    // we store the metadata here so dispatchers can resolve it, but we don't
    // mutate the cross-package Verb registry from a `defineTool()` side-effect.
    ...(options.verb !== undefined && { verb: options.verb }),
    ...(options.frame !== undefined && { frame: options.frame }),
    ...(options.auth !== undefined && { auth: options.auth }),
    ...(options.pricing !== undefined && { pricing: options.pricing }),
    parameters: schemaToParameters(options.input, options.id),
    ...(options.output && {
      output: {
        description: 'Tool output',
        schema: options.output,
      },
    }),
    handler: options.handler,
    ...options.options,
  }

  return tool
}

/**
 * Define and register a tool in one step
 */
export function defineAndRegister<TInput, TOutput>(
  options: DefineToolOptions<TInput, TOutput>
): Tool<TInput, TOutput> {
  const tool = defineTool(options)
  registry.register(tool)
  return tool
}

/**
 * Create a tool executor with context. It uses the global registry unless given
 * other tools, such as `$.tools`.
 *
 * @example
 * ```ts
 * const executor = createToolExecutor({
 *   executor: { type: 'agent', id: 'agent_123', name: 'Research Agent' },
 *   environment: 'production',
 * })
 *
 * const result = await executor.execute('communication.email.send', {
 *   to: ['user@example.com'],
 *   subject: 'Hello',
 *   body: 'World',
 * })
 * ```
 */
export function createToolExecutor(
  context: ToolContext,
  tools: Pick<ToolRegistry, 'get' | 'query'> = registry
) {
  return {
    /**
     * Execute a tool by ID with context tracking
     */
    async execute<TInput, TOutput>(toolId: string, input: TInput): Promise<ToolResult<TOutput>> {
      const tool = tools.get(toolId)

      if (!tool) {
        return {
          success: false,
          error: {
            code: 'TOOL_NOT_FOUND',
            message: `Tool "${toolId}" not found`,
          },
        }
      }

      // Check audience restrictions
      if (tool.audience && tool.audience !== 'both' && tool.audience !== context.executor.type) {
        return {
          success: false,
          error: {
            code: 'ACCESS_DENIED',
            message: `Tool "${toolId}" is not available for ${context.executor.type}`,
          },
        }
      }

      const startTime = Date.now()

      try {
        const data = (await tool.handler(input)) as TOutput
        const duration = Date.now() - startTime

        return {
          success: true,
          data,
          metadata: {
            duration,
            ...(context.requestId !== undefined && { requestId: context.requestId }),
          },
        }
      } catch (error) {
        const duration = Date.now() - startTime
        const failure = {
          code: error instanceof ToolNotConfiguredError ? error.code : 'EXECUTION_ERROR',
          message: errorMessage(error),
        }

        return {
          success: false,
          // Not enumerable, so that no JSON for a model has it: it can hold request headers
          error: Object.defineProperty(failure, 'details', { value: error }),
          metadata: {
            duration,
            ...(context.requestId !== undefined && { requestId: context.requestId }),
          },
        }
      }
    },

    /**
     * List available tools for this executor
     */
    listAvailable(): AnyTool[] {
      return tools.query({
        audience: context.executor.type,
      })
    },
  }
}

/**
 * Tool builder for fluent API
 *
 * @example
 * ```ts
 * const tool = toolBuilder('web.fetch')
 *   .name('Fetch URL')
 *   .description('Fetch content from a URL')
 *   .category('web')
 *   .subcategory('fetch')
 *   .input({
 *     type: 'object',
 *     properties: {
 *       url: { type: 'string', description: 'URL to fetch' },
 *     },
 *     required: ['url'],
 *   })
 *   .handler(async ({ url }) => {
 *     const response = await fetch(url)
 *     return response.text()
 *   })
 *   .build()
 * ```
 */
export function toolBuilder(id: string) {
  const config: Partial<DefineToolOptions<unknown, unknown>> = { id }

  return {
    name(name: string) {
      config.name = name
      return this
    },

    description(description: string) {
      config.description = description
      return this
    },

    category(category: DefineToolOptions<unknown, unknown>['category']) {
      config.category = category
      return this
    },

    subcategory(subcategory: NonNullable<DefineToolOptions<unknown, unknown>['subcategory']>) {
      config.subcategory = subcategory
      return this
    },

    input(schema: Schema) {
      config.input = schema
      return this
    },

    output(schema: Schema) {
      config.output = schema
      return this
    },

    handler<TInput, TOutput>(fn: (input: TInput) => TOutput | Promise<TOutput>) {
      config.handler = fn as (input: unknown) => unknown | Promise<unknown>
      return this as unknown as {
        build(): Tool<TInput, TOutput>
        register(): Tool<TInput, TOutput>
        options(opts: Partial<AnyTool>): ReturnType<typeof toolBuilder>
      }
    },

    options(opts: NonNullable<DefineToolOptions<unknown, unknown>['options']>) {
      config.options = opts
      return this
    },

    build<TInput, TOutput>(): Tool<TInput, TOutput> {
      if (
        !config.name ||
        !config.description ||
        !config.category ||
        !config.input ||
        !config.handler
      ) {
        throw new Error('Tool requires id, name, description, category, input, and handler')
      }
      return defineTool(config as DefineToolOptions<TInput, TOutput>)
    },

    register<TInput, TOutput>(): Tool<TInput, TOutput> {
      const tool = this.build<TInput, TOutput>()
      registry.register(tool)
      return tool
    },
  }
}
