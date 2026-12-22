# Architecture

This document describes the high-level architecture of the primitives.org.ai monorepo, a collection of composable AI primitives for building intelligent applications.

## Overview

The primitives.org.ai project provides a layered architecture of TypeScript packages that enable developers to build AI-powered applications with:

- **Promise pipelining**: Chain AI operations without explicit awaits using `AIPromise`
- **Dynamic schema inference**: Automatically infer output schemas from property access
- **Context-aware execution**: Configuration flows through the call stack via `AsyncLocalStorage`
- **Provider abstraction**: Unified interface across OpenAI, Anthropic, Google, Bedrock, and Cloudflare
- **Batch processing**: Automatic batching for cost optimization
- **Resilience patterns**: Retry policies, circuit breakers, and fallback chains

## Package Dependency Diagram

```mermaid
graph TD
    subgraph "Foundation Layer"
        language-models["language-models<br/><i>Model listing & resolution</i>"]
        types["@org.ai/types<br/><i>Shared type definitions</i>"]
        config["@org.ai/config<br/><i>Build tooling config</i>"]
        digital-objects["digital-objects<br/><i>SVO storage ontology</i>"]
        graphdl["@graphdl/core<br/><i>Entity-graph DSL (ratified binding)</i>"]
    end

    subgraph "Provider Layer"
        ai-providers["ai-providers<br/><i>Unified provider registry</i>"]
    end

    subgraph "Core Layer"
        ai-core["ai-core<br/><i>AIPromise, generate, context</i>"]
    end

    subgraph "Functions Layer"
        ai-functions["ai-functions<br/><i>Full feature set</i>"]
        ai-database["ai-database<br/><i>AI-powered data interface</i>"]
        ai-workflows["ai-workflows<br/><i>Event-driven state machines</i>"]
    end

    subgraph "Workers Layer"
        digital-workers["digital-workers<br/><i>Agent/Human abstraction</i>"]
        digital-tools["digital-tools<br/><i>Tools for workers</i>"]
        digital-tasks["digital-tasks<br/><i>Task management</i>"]
    end

    subgraph "Application Layer"
        autonomous-agents["autonomous-agents<br/><i>Autonomous AI agents</i>"]
        human-in-the-loop["human-in-the-loop<br/><i>Human oversight</i>"]
        business-as-code["business-as-code<br/><i>Business logic</i>"]
        services-as-software["services-as-software<br/><i>AI services</i>"]
        digital-products["digital-products<br/><i>Product primitives</i>"]
    end

    subgraph "Testing & Evaluation"
        ai-tests["ai-tests<br/><i>Test utilities</i>"]
        ai-evaluate["ai-evaluate<br/><i>Sandboxed execution</i>"]
        ai-experiments["ai-experiments<br/><i>A/B testing</i>"]
        ai-props["ai-props<br/><i>Component props</i>"]
    end

    subgraph "Meta Packages"
        ai-primitives["ai-primitives<br/><i>Primary umbrella (this repo)</i>"]
        org-ai["org.ai<br/><i>Cross-repo umbrella w/ subpath exports</i>"]
    end

    %% Foundation dependencies
    ai-providers --> language-models

    %% Core dependencies
    ai-core --> ai-providers
    ai-core --> language-models

    %% Functions layer
    ai-functions --> ai-core
    ai-functions --> ai-providers
    ai-functions --> language-models
    ai-database --> ai-functions

    %% Workers layer
    digital-workers --> ai-functions
    digital-workers --> ai-workflows
    digital-tools --> ai-functions
    digital-tools --> ai-database
    digital-tasks --> ai-functions
    digital-tasks --> digital-tools
    digital-tasks --> digital-workers

    %% Application layer
    autonomous-agents --> ai-functions
    autonomous-agents --> digital-objects
    autonomous-agents --> digital-workers
    human-in-the-loop --> ai-functions
    human-in-the-loop --> digital-workers
    business-as-code --> ai-functions
    business-as-code --> ai-database
    services-as-software --> ai-functions
    services-as-software --> ai-database
    services-as-software --> digital-workers
    digital-products --> ai-functions
    digital-products --> ai-database

    %% Testing dependencies
    ai-evaluate --> ai-functions
    ai-evaluate --> ai-tests
    ai-experiments --> ai-functions
    ai-props --> ai-functions

    %% Meta packages
    ai-primitives --> ai-functions
    ai-primitives --> ai-database
    ai-primitives --> ai-workflows
    ai-primitives --> digital-workers
    ai-primitives --> digital-tools
    ai-primitives --> digital-tasks
    ai-primitives --> autonomous-agents
    ai-primitives --> human-in-the-loop
    ai-primitives --> business-as-code
    ai-primitives --> services-as-software
    ai-primitives --> digital-products
    org-ai --> ai-functions
    org-ai --> ai-database
    org-ai --> ai-workflows
    org-ai --> digital-workers
    org-ai --> digital-tools
    org-ai --> digital-tasks
    org-ai --> autonomous-agents
    org-ai --> human-in-the-loop
    org-ai --> business-as-code
    org-ai --> services-as-software
    org-ai --> digital-products
```

## Package Layers

### Foundation Layer

| Package | Description |
|---------|-------------|
| `language-models` | Model listing and resolution for LLM providers (OpenRouter data) |
| `@org.ai/types` | Shared TypeScript type definitions |
| `@org.ai/config` | ESLint and TypeScript configuration presets |
| `digital-objects` | SVO storage ontology — Nouns, Verbs (with Frames), Things, Actions. The substrate the runtime triangle (`digital-workers` / `digital-tools` / `digital-tasks`) realigns onto per the SVO co-design plan. |
| `@graphdl/core` (`graphdl`) | Pure TypeScript DSL for defining entity graphs with noun/verb semantics and relationship operators. **Interim** in this repo — slated for its own repo when stable. |

### Provider Layer

| Package | Description |
|---------|-------------|
| `ai-providers` | Unified AI provider registry with Cloudflare AI Gateway support. Integrates with OpenAI, Anthropic, Google, and AWS Bedrock. |

### Core Layer

| Package | Description |
|---------|-------------|
| `ai-core` | Foundational primitives: `generate()`, `AIPromise`, template literals, and context management. Lightweight package for basic usage. |

### Functions Layer

| Package | Description |
|---------|-------------|
| `ai-functions` | Full-featured AI primitives including batch processing, retry/resilience, caching, budget tracking, and tool orchestration. Re-exports all of `ai-core`. |
| `ai-database` | AI-powered database interface with mdxld conventions for linked data. |
| `ai-workflows` | Event-driven workflows with state machine support. |

### Workers Layer

| Package | Description |
|---------|-------------|
| `digital-workers` | Common abstract interface over AI agents and humans. |
| `digital-tools` | Tools that can be used by both humans and AI agents. |
| `digital-tasks` | Task management primitives with queue support. |

### Application Layer

| Package | Description |
|---------|-------------|
| `autonomous-agents` | Primitives for building autonomous AI agents. |
| `human-in-the-loop` | Primitives for human oversight and intervention. |
| `business-as-code` | Express business logic and processes as code. |
| `services-as-software` | Build AI-powered services that operate as software. |
| `digital-products` | Define and build digital products. |

### Testing & Evaluation

| Package | Description |
|---------|-------------|
| `ai-tests` | Test utilities with Chai-based assertions via RPC. |
| `ai-evaluate` | Secure code execution in sandboxed environments (Miniflare). |
| `ai-experiments` | A/B testing and experimentation with ClickHouse storage. |
| `ai-props` | AI-powered props for intelligent component properties. |

### Meta Packages

Two umbrellas remain canonical: `ai-primitives` (this repo's primary umbrella) and `org.ai` (cross-repo umbrella with subpath exports). All other historical bundles have been retired.

| Package | Description |
|---------|-------------|
| `ai-primitives` | Primary umbrella for this repo — bundles all primitives. |
| `org.ai` | Cross-repo umbrella; all primitives bundled with subpath exports. |

## Key Concepts

### AIPromise

`AIPromise` is the core abstraction for promise pipelining, inspired by Cap'n Proto's RPC promise pipelining. It enables:

```typescript
// Property access tracking for dynamic schema inference
const { summary, keyPoints, conclusion } = ai`write about ${topic}`

// Pipeline without await - dependencies are tracked
const isValid = is`${conclusion} is solid given ${keyPoints}`

// Only await at the end - batch resolution happens automatically
if (await isValid) {
  console.log(await summary)
}
```

**Key Features:**
- **Dynamic schema inference**: Properties accessed on the promise are tracked and used to build the output schema
- **Dependency tracking**: AIPromises used in template literals are tracked as dependencies
- **Deferred execution**: Resolution happens when awaited, enabling batch optimization
- **Streaming support**: `.stream()` method for real-time output

### Context Management

Execution context flows through the call stack using `AsyncLocalStorage`, enabling configuration without polluting function signatures:

```typescript
// Global configuration
configure({
  model: 'claude-sonnet-4-20250514',
})

// Scoped configuration
await withContext({ model: 'gpt-4o' }, async () => {
  const titles = await list`10 blog titles`
  return titles
})
```

**Context Hierarchy:**
1. Environment variables (`AI_MODEL`, `AI_PROVIDER`, API keys)
2. Global context (via `configure()`)
3. Local context (via `withContext()`)

### Batch Processing

Two complementary batching mechanisms:

**BatchQueue** - Explicit batch operations for provider batch APIs:
```typescript
const batch = createBatch({ provider: 'anthropic' })
batch.add('prompt1', schema1)
batch.add('prompt2', schema2)
const results = await batch.execute()
```

**BatchMapPromise** - Automatic batching with recording mode:
```typescript
const items = await list`startup ideas`
const analyses = await items.map(item => ai`analyze ${item}`)
// Operations are recorded and batched automatically
```

### Resilience Patterns

The `ai-functions` package provides enterprise-grade resilience:

**Retry Policy:**
- Exponential backoff with configurable base delay and multiplier
- Jitter strategies: equal, full, decorrelated
- Error classification for intelligent retry decisions

**Circuit Breaker:**
- Fail-fast behavior after repeated failures
- Half-open state for recovery testing
- Configurable failure thresholds

**Fallback Chain:**
- Model failover (e.g., sonnet -> opus -> gpt-4o)
- Automatic fallback on errors or timeouts

```typescript
const result = await withRetry(
  () => ai`complex task`,
  {
    maxAttempts: 3,
    baseDelay: 1000,
    maxDelay: 30000,
    jitter: 'decorrelated',
  }
)
```

## Cross-Cutting Concerns

### Error Handling

Errors are classified for intelligent handling:

| Category | Description | Retryable |
|----------|-------------|-----------|
| `Network` | Connection issues, timeouts | Yes |
| `RateLimit` | Quota exceeded | Yes (with backoff) |
| `Server` | 5xx errors | Yes |
| `InvalidInput` | Bad request, validation | No |
| `Authentication` | Auth failures | No |
| `ContextLength` | Token limit exceeded | No (without modification) |

Custom error classes (`RetryableError`, `NonRetryableError`, `RateLimitError`, etc.) enable fine-grained error handling.

### Type Safety

The architecture emphasizes TypeScript type safety throughout:

- **Zod schemas** for runtime validation and type inference
- **Generic type parameters** on AIPromise for typed results
- **Strict null checks** and exhaustive pattern matching
- **Type-safe configuration** with discriminated unions

### Provider Abstraction

The `ai-providers` package provides a unified interface:

```typescript
// Provider-agnostic code
const result = await generateObject({
  model: 'sonnet',  // Alias resolved by language-models
  schema: mySchema,
  prompt: 'Generate data',
})

// Works with any configured provider
configure({ provider: 'anthropic' })  // or 'openai', 'google', 'bedrock'
```

Model aliases (e.g., 'sonnet', 'opus', 'gpt-4o') are resolved to provider-specific model IDs by the `language-models` package.

## Build System

The monorepo uses:

- **pnpm** for package management with workspaces
- **Turborepo** for build orchestration and caching
- **TypeScript** with project references
- **Vitest** for testing
- **Changesets** for versioning and publishing

```bash
pnpm build      # Build all packages (topologically sorted)
pnpm test       # Run tests across packages
pnpm typecheck  # Type-check all packages
```

### External npm dependencies

Some primitives are developed in separate repositories and consumed here as
regular npm dependencies:

| Package | Upstream | Purpose |
|---------|----------|---------|
| [`id.org.ai`](https://www.npmjs.com/package/id.org.ai) (`^0.3.0`) | [`dot-org-ai/id.org.ai`](https://github.com/dot-org-ai/id.org.ai) | Agent-first identity SDK (auth, OAuth, MCP, JWT, WorkOS). |
| [`schema.org.ai`](https://www.npmjs.com/package/schema.org.ai) (`^0.1.0`) | [`dot-org-ai/schema.org.ai`](https://github.com/dot-org-ai/schema.org.ai) | Shared schema types referenced by id.org.ai and downstream consumers. |

> Note: the `org.ai` package (`packages/org.ai`) re-exports from `id.org.ai`.
> The remote `id.org.ai` SDK has a different API surface than the previous
> local stub (auth/OAuth-focused vs. the prior identity-record shape with
> `User`, `AgentIdentity`, `Credential`, `Session`). Until `org.ai`'s identity
> layer is reconciled with the upstream SDK, its tests against those legacy
> symbols will fail. Source typechecks pass because `org.ai/src/identity.ts`
> is a wildcard re-export.

> Historical: `id.org.ai` was previously integrated as a git submodule under
> `external/id.org.ai` (bead `aip-erex`). Migrated to npm in `aip-isod` once
> `id.org.ai@0.3.0` and `schema.org.ai@0.1.0` were published.

## Stratified Package Layers

This section provides detailed layer analysis with actual package.json dependencies and layer rules.

### Layer 0: Foundation (No Internal Dependencies)

These packages have zero dependencies on other workspace packages. They form the absolute foundation.

| Package | Internal Deps | External Deps | Purpose |
|---------|--------------|---------------|---------|
| `@org.ai/types` | None | None | Shared TypeScript type definitions (scoped) |
| `@org.ai/config` | None | eslint, typescript-eslint | Build tooling configuration (scoped) |
| `language-models` | None | None | Model listing and resolution |
| `ai-workflows` | None | None | Event-driven workflow primitives |
| `ai-tests` | None | chai | Test assertion utilities |
| `digital-objects` | None | rpc.do, zod | SVO storage ontology — Nouns, Verbs (with Frames), Things, Actions. Substrate for the runtime triangle (`digital-workers` / `digital-tools` / `digital-tasks`); see `docs/plans/2026-05-05-svo-co-design.md`. |
| `@graphdl/core` (`graphdl`) | None | None | Pure TypeScript DSL for entity graphs with noun/verb semantics and relationship operators. **Interim** — co-located here for now, extracts to its own repo when stable. |

**Layer Rule**: Layer 0 packages MUST NOT import from any other workspace packages.

**Transport Rule** (all layers): only `src/transports/rpc.ts` may import `rpc.do`, and only the compatibility entry `src/client.ts` may import that adapter. Other source uses the transport port in `src/client-core.ts`. `packages/config/test/adapter-law.test.mjs` enforces this.

### Layer 1: Provider Infrastructure

Depends only on Layer 0.

| Package | Internal Deps | External Deps | Purpose |
|---------|--------------|---------------|---------|
| `ai-providers` | language-models | ai (vercel) | Unified provider registry |

**Layer Rule**: Layer 1 packages may only import from Layer 0.

### Layer 2: Core Primitives

Depends on Layer 0-1.

| Package | Internal Deps | External Deps | Purpose |
|---------|--------------|---------------|---------|
| `ai-core` | ai-providers, language-models | ai, yaml, zod | Core AIPromise, generate(), context |

**Layer Rule**: Layer 2 packages may import from Layers 0-1.

### Layer 3: Extended Functions

Depends on Layer 0-2.

| Package | Internal Deps | External Deps | Purpose |
|---------|--------------|---------------|---------|
| `ai-functions` | ai-core, ai-providers, language-models | ai, yaml, zod | Full feature set, resilience, batch |
| `ai-database` | ai-functions | mdxld | AI-powered data interface |

**Layer Rule**: Layer 3 packages may import from Layers 0-2. `ai-database` can import `ai-functions`.

### Layer 4: Workers Infrastructure

Depends on Layer 0-3.

| Package | Internal Deps | Purpose |
|---------|--------------|---------|
| `digital-workers` | ai-functions, ai-workflows | Abstract worker interface |
| `digital-tools` | ai-functions, ai-database | Tools for workers |
| `digital-tasks` | ai-functions, digital-tools, digital-workers | Task management |

**Layer Rule**: Layer 4 packages may import from Layers 0-3. Within Layer 4, `digital-tasks` may depend on both `digital-tools` and `digital-workers`.

### Layer 5: Applications

Depends on Layer 0-4.

| Package | Internal Deps | Purpose |
|---------|--------------|---------|
| `autonomous-agents` | ai-functions, digital-objects, digital-workers | Autonomous agent primitives |
| `human-in-the-loop` | ai-functions, digital-workers | Human oversight primitives |
| `business-as-code` | ai-functions, ai-database | Business logic as code |
| `services-as-software` | ai-functions, ai-database, digital-workers | AI-powered services |
| `digital-products` | ai-functions, ai-database | Digital product primitives |

**Layer Rule**: Layer 5 packages may import from Layers 0-4.

### Testing Layer (Parallel)

These packages exist parallel to the main stack for testing/evaluation.

| Package | Internal Deps | Purpose |
|---------|--------------|---------|
| `ai-evaluate` | ai-functions, ai-tests | Sandboxed code execution |
| `ai-experiments` | ai-functions | A/B testing with ClickHouse |
| `ai-props` | ai-functions | AI-powered component props |

### Meta Packages (Top Level)

Bundle packages for convenience. The two canonical umbrellas are `ai-primitives` (primary, this repo) and `org.ai` (cross-repo with subpath exports).

| Package | Internal Deps | Purpose |
|---------|--------------|---------|
| `ai-primitives` | All packages | Primary umbrella for this repo |
| `org.ai` | All packages | Cross-repo umbrella with subpath exports |

## Dependency Analysis

### Current Layer Compliance

Analysis based on actual package.json dependencies:

**Compliant Packages:**
- `@org.ai/types`: No workspace deps (Layer 0, scoped)
- `@org.ai/config`: No workspace deps (Layer 0, scoped)
- `language-models`: No workspace deps (Layer 0)
- `ai-workflows`: No workspace deps (Layer 0)
- `ai-tests`: No workspace deps (Layer 0)
- `digital-objects`: No workspace deps (Layer 0)
- `@graphdl/core` (`graphdl`): No workspace deps (Layer 0; the ratified graph-substrate binding per org.ai ADR 0006 — permanent law, not interim)
- `ai-providers`: Only depends on `language-models` (Layer 1)
- `ai-core`: Depends on `ai-providers`, `language-models` (Layer 2)
- `ai-functions`: Depends on `ai-core`, `ai-providers`, `language-models` (Layer 3)
- `ai-database`: Depends on `ai-functions` (Layer 3)
- `digital-workers`: Depends on `ai-functions`, `ai-workflows` (Layer 4)
- `digital-tools`: Depends on `ai-functions`, `ai-database` (Layer 4)
- `digital-tasks`: Depends on `ai-functions`, `digital-tools`, `digital-workers` (Layer 4)
- All Layer 5 packages follow correct dependency rules

### No Layer Violations Detected

The codebase currently follows proper layer stratification:

1. **No circular dependencies**: Each package only depends on lower layers
2. **No skip-layer imports**: All imports follow the layer hierarchy
3. **Foundation packages are pure**: Layer 0 packages have no internal deps
4. **Re-exports are proper**: `ai-functions` re-exports from `ai-providers` (not vice versa)

### Architectural Notes

1. **ai-workflows Independence**: Notable that `ai-workflows` has no internal dependencies despite being a "Functions Layer" package in the diagram. This is actually correct - it provides standalone workflow primitives.

2. **ai-tests Independence**: `ai-tests` is pure (Chai-based assertions only) making it usable at any layer.

3. **Proper Re-export Pattern**: `ai-functions/providers/cloudflare.ts` correctly re-exports from `ai-providers/cloudflare` rather than duplicating code.

4. **Clear Worker Hierarchy**: `digital-tasks` depends on both `digital-workers` and `digital-tools`, establishing it as the highest package within Layer 4.

## Enforcing Layer Rules

To maintain layer integrity:

1. **CI Check**: Consider adding a dependency-cruiser or similar tool to verify layer rules
2. **PR Review**: Check that new imports don't violate layer boundaries
3. **Package Addition**: New packages must be assigned an explicit layer before implementation
