/**
 * digital-tools - Tools that can be used by both humans and AI agents
 *
 * This package provides:
 * - Core Tool interface and types
 * - Tool ontology/categories for organization
 * - Tool registry for registration and discovery
 * - Tool definition helpers with type safety
 * - Common pre-built tool implementations
 * - MCP (Model Context Protocol) compatibility
 *
 * @packageDocumentation
 */

// Export all types from types.ts
export type * from './types.js'

// Re-export commonly used types explicitly for better discoverability
// Core types
export type {
  Tool,
  AnyTool,
  ToolCategory,
  ToolSubcategory,
  // Execution types
  ToolResult,
  ToolContext,
  // Configuration types
  ToolParameter,
  ToolOutput,
  ToolPermission,
  ToolAudience,
  // Registry types
  ToolRegistry,
  ToolQuery,
  // Builder types
  DefineToolOptions,
  // SVO co-design (aip-oejp): verb / frame / auth / pricing / handler ctx
  Frame,
  ActionRef,
  IdentityRef,
  PaymentRail,
  PaymentRequired,
  AuthRequirement,
  ToolHandlerContext,
  // id.org.ai canonical types re-exported via types.ts so consumers
  // don't need a second import. Populated on `ToolHandlerContext` by
  // `wrapTool()` (aip-lbtr).
  Identity,
  PaymentReceipt,
  // MCP compatibility
  MCPTool,
  MCPToolCall,
  MCPToolResult,
} from './types.js'

export { toolInputSchema } from './json-schema.js'

// Export entity type definitions (Nouns for digital tools)
export {
  // Email
  Email,
  EmailThread,

  // Spreadsheet
  Spreadsheet,
  Sheet,
  Cell,

  // Document
  Document,

  // Presentation
  Presentation,
  Slide,

  // Phone
  PhoneCall,
  Voicemail,

  // Team Messaging (Slack/Teams/Discord equivalent)
  Workspace,
  Channel,
  Message,
  Thread,
  DirectMessage,
  Member,
  Reaction,

  // Supporting
  Attachment,
  Contact,
  Comment,
  Revision,

  // Collections
  DigitalToolEntities,
  DigitalToolCategories,
} from './entities.js'

// Export registry
export {
  registry,
  createRegistry,
  registerTool,
  getTool,
  executeTool,
  toMCP,
  listMCPTools,
} from './registry.js'

// Export the $ extensions
export { tools, providers, type ToolSet, type ProviderSet } from './extension.js'

// Export tool definition helpers
export {
  defineTool,
  defineAndRegister,
  createToolExecutor,
  toolBuilder,
  ToolNotConfiguredError,
} from './define.js'

// Export broker-aware HTTP wrapper (aip-lbtr) — bridges Tool definitions
// to id.org.ai's AuthBroker + PaymentBroker so paid/auth-gated tools work
// declaratively without callers manually wiring brokers.
export { wrapTool } from './wrap.js'

// Export Verb auto-registration helpers (aip-47tm) — explicit, idempotent
// bridge from `defineTool({ verb, frame })` to `digital-objects`'
// provider-mediated `defineVerb()`. Callers wire this at startup
// (`registerToolVerbs`) or lazily per dispatch (`registerToolVerb`).
export {
  registerToolVerb,
  registerToolVerbs,
  bootstrapTools,
  VerbRegistrationConflictError,
} from './verb-registration.js'
export type { VerbRegistrationProvider } from './verb-registration.js'

// FunctionRef discriminated union (v3 §6) — the Four Functions promoted to
// a typed primitive. Additive alongside the legacy `Tool` interface; no
// existing tools are migrated.
export type {
  RewardSignal,
  PersonaRef,
  SignOffMode,
  OversightPolicy,
  BaseFunctionRef,
  CodeFunctionRef,
  GenerativeFunctionRef,
  AgenticFunctionRef,
  HumanFunctionRef,
  HumanRationale,
  HumanExpirationPolicy,
  HumanChannel,
  FunctionRef,
  FunctionKind,
} from './function-ref.js'

// Track-record + autonomy ladder primitives (shared with digital-workers
// once that package re-exports them).
export type {
  AgentMode,
  TrendDirection,
  TrackRecord,
  PromotionRule,
  PromotionPolicy,
} from './track-record.js'

// Sugar factories — top-level named exports per v3 §6 import style:
//   import { Code, Generative, Agentic, Human } from 'digital-tools'
export type {
  CodeFunctionSpec,
  GenerativeFunctionSpec,
  AgenticFunctionSpec,
  HumanFunctionSpec,
} from './function-sugar.js'
export { Code, Generative, Agentic, Human } from './function-sugar.js'

// Export pre-built tools
export {
  // Web tools
  fetchUrl,
  parseHtml,
  readUrl,
  webTools,

  // Data tools
  parseJson,
  stringifyJson,
  parseCsv,
  transformData,
  filterData,
  dataTools,

  // Communication tools
  sendEmail,
  sendSlackMessage,
  sendNotification,
  sendSms,
  communicationTools,
  createCommunicationTools,
  type CommunicationProviders,
  type NotificationSender,

  // System tools (fsx.do, gitx.do, bashx.do integration)
  // Filesystem (fsx.do)
  fsRead,
  fsWrite,
  fsList,
  fsDelete,
  fsGlob,
  fsGrep,
  fsxTools,

  // Git (gitx.do)
  gitInit,
  gitClone,
  gitStatus,
  gitAdd,
  gitCommit,
  gitLog,
  gitDiff,
  gitCheckout,
  gitPush,
  gitPull,
  gitxTools,

  // Bash (bashx.do)
  bashExec,
  bashAnalyze,
  bashScript,
  bashEnv,
  bashxTools,

  // All system tools
  systemTools,
  createSystemTools,
  type SystemToolHandlers,
} from './tools/index.js'

// Export providers (concrete implementations using third-party APIs)
export {
  // Provider types and registry
  type EmailProvider,
  type MessagingProvider,
  type SmsProvider,
  type SpreadsheetProvider,
  type DocumentProvider,
  type PresentationProvider,
  type PhoneProvider,
  type ProviderConfig,
  type ProviderInfo,
  type ProviderCategory,
  type BaseProvider,

  // Provider registry
  providerRegistry,
  createProviderRegistry,
  registerProvider,
  getProvider,
  createProvider,
  listProviders,
  defineProvider,
  type ProviderDefinition,

  // Email providers
  sendgridProvider,
  resendProvider,
  createSendGridProvider,
  createResendProvider,

  // Messaging providers
  slackProvider,
  twilioSmsProvider,
  createSlackProvider,
  createTwilioSmsProvider,

  // Spreadsheet providers
  xlsxProvider,
  googleSheetsProvider,
  createXlsxProvider,
  createGoogleSheetsProvider,

  // Registration helpers
  registerAllProviders,
  builtinProviders,
  emailProviders,
  messagingProviders,
  spreadsheetProviders,
  marketingProviders,
  mediaProviders,
  taskProviders,
  financeProviders,
  knowledgeProviders,
  supportProviders,
  projectManagementProviders,
  crmProviders,
  ecommerceProviders,
  developmentProviders,
  formsProviders,
  analyticsProviders,
  videoConferencingProviders,
  calendarProviders,
  storageProviders,
  registerEmailProviders,
  registerMessagingProviders,
  registerSpreadsheetProviders,
  allProviders,
} from './providers/index.js'

// Convenience function to register all built-in tools
import { registry } from './registry.js'
import type { AnyTool } from './types.js'
import { webTools } from './tools/web.js'
import { dataTools } from './tools/data.js'
import { createCommunicationTools, type CommunicationProviders } from './tools/communication.js'
import { createSystemTools, type SystemToolHandlers } from './tools/system.js'

/** What the built-in tools need from the host. The tools that lack it throw. */
export interface BuiltinToolHost {
  communication?: CommunicationProviders
  system?: SystemToolHandlers
}

/**
 * Register all built-in tools in the global registry
 */
export function registerBuiltinTools(host: BuiltinToolHost = {}): void {
  for (const tool of getBuiltinTools(host)) registry.register(tool)
}

/**
 * Get all built-in tools
 */
export function getBuiltinTools(host: BuiltinToolHost = {}): AnyTool[] {
  return [
    ...webTools,
    ...dataTools,
    ...createCommunicationTools(host.communication),
    ...createSystemTools(host.system),
  ]
}
