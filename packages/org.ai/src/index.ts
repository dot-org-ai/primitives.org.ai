/**
 * org.ai - Types for AI-powered organizations
 *
 * This package re-exports `@org.ai/types` and adds the identity facade at `org.ai/identity`.
 * It is not published from this repository: `org.ai` on npm is a different package. Published
 * packages import from `@org.ai/types`.
 *
 * For business entity types (Business, Company, Organization), import from `business-as-code`.
 *
 * @example Importing types
 * ```typescript
 * import type {
 *   Thing, Worker, Agent, Human, Tool, Event, Noun, Verb,
 *   Startup, ICP, LeanCanvas, StoryBrand,
 *   Role, Team, Goal, KPI, OKR,
 * } from 'org.ai'
 *
 * // Business entity types from business-as-code
 * import type { Business, Company, Org, Goals, Employee, Customer } from 'business-as-code'
 * ```
 *
 * @example Using type guards
 * ```typescript
 * import { isAgent, isRole, isTeam } from 'org.ai'
 *
 * if (isAgent(worker)) {
 *   console.log(worker.model, worker.autonomous)
 * }
 * ```
 *
 * @example Creating entities with factory functions
 * ```typescript
 * import { createAgent, createHuman, createRole, createTeam } from 'org.ai'
 *
 * const agent = createAgent({
 *   model: 'claude-3-opus',
 *   autonomous: true,
 *   name: 'ResearchAgent',
 * })
 * ```
 *
 * @packageDocumentation
 */

// Foundation types, organizational types (Role, Team, Goal, KPI, OKR) and progress helpers.
// The `types` and `utils` subpaths export the last two groups on their own.
export * from '@org.ai/types'

// ============================================================================
// BUSINESS ENTITY TYPES
// ============================================================================
/**
 * Business entity types are available in the `business-as-code` package.
 *
 * For organizational hierarchy types (Business, and Organization with its other names Company and Org),
 * import directly from business-as-code:
 *
 * @example
 * ```typescript
 * import type { Business, Organization, Company } from 'business-as-code'
 * import { resolvePermissions, getApprovalChainForRequest } from 'business-as-code'
 * ```
 */
