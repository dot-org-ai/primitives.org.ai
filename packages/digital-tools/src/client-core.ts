/** Client contracts for digital-tools. The caller supplies the transport and endpoint. */
import type { AnyTool, ToolCategory, ToolQuery, MCPTool, ToolSubcategory } from './types.js'

/**
 * Client options for connecting to a digital-tools worker
 */
export interface ToolClientOptions {
  /** Authentication token */
  token?: string
  /** Custom headers */
  headers?: Record<string, string>
}

/**
 * API type matching ToolServiceCore's public RPC methods
 *
 * This interface mirrors the public methods of ToolServiceCore
 * from the worker, providing a typed contract for the RPC client.
 */
export interface ToolServiceAPI {
  /** Register a tool in the service registry */
  register(tool: AnyTool): void

  /** Unregister a tool */
  unregister(id: string): boolean

  /** Get a tool by ID */
  get(id: string): AnyTool | undefined

  /** Check if a tool exists */
  has(id: string): boolean

  /** List all tool IDs */
  list(): string[]

  /** Query tools with filtering */
  query(options: ToolQuery): AnyTool[]

  /** Get tools by category */
  byCategory(category: ToolCategory): AnyTool[]

  /** Execute a tool by ID */
  executeTool<TInput = unknown, TOutput = unknown>(id: string, input: TInput): Promise<TOutput>

  /** Convert a tool to MCP format */
  toMCP(tool: AnyTool): MCPTool

  /** Convert all registered tools to MCP format */
  listMCPTools(): MCPTool[]

  /** Import a tool from MCP format */
  fromMCP(
    mcpTool: MCPTool,
    handler: (input: unknown) => unknown | Promise<unknown>,
    options?: {
      category?: ToolCategory
      subcategory?: ToolSubcategory
      tags?: string[]
    }
  ): AnyTool

  /** Clear all tools */
  clear(keepBuiltins?: boolean): void
}

/** Remote methods always return a promise, including synchronous service methods. */
export type ToolClientProxy = {
  [K in keyof ToolServiceAPI]: ToolServiceAPI[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : ToolServiceAPI[K]
}

export interface ToolTransport<Client extends ToolClientProxy = ToolClientProxy> {
  connect(url: string, options?: ToolClientOptions): Client
}

/** Connect using the caller's transport, preserving its additional client features. */
export function createToolClient<Client extends ToolClientProxy>(
  transport: ToolTransport<Client>,
  url: string,
  options?: ToolClientOptions
): Client {
  return transport.connect(url, options)
}
