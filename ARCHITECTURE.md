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
        org-ai["org.ai<br/><i>Re-exports types (not published)</i>"]
        authority["@org.ai/authority<br/><i>Authority kernel (types)</i>"]
        worklists["worklists<br/><i>Ordered views of work</i>"]
        digital-sites["digital-sites<br/><i>Site as code (types only, not published)</i>"]
        hypothesis-evidence["hypothesis-evidence<br/><i>Hypotheses and gates (types only, not published)</i>"]
    end

    subgraph "Provider Layer"
        ai-providers["ai-providers<br/><i>Unified provider registry</i>"]
    end

    subgraph "Core Layer"
        ai-functions["ai-functions<br/><i>AIPromise, generate, context, batch, resilience</i>"]
    end

    subgraph "Functions Layer"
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
        autonomous-startups["autonomous-startups<br/><i>Startup composition</i>"]
    end

    subgraph "Testing & Evaluation"
        ai-tests["ai-tests<br/><i>Test utilities</i>"]
        ai-evaluate["ai-evaluate<br/><i>Sandboxed execution</i>"]
        ai-experiments["ai-experiments<br/><i>A/B testing</i>"]
        ai-props["ai-props<br/><i>Component props</i>"]
        digital-specs["digital-specs<br/><i>Specification compiler (private)</i>"]
    end

    subgraph "Meta Packages"
        ai-primitives["ai-primitives<br/><i>Primary umbrella (this repo)</i>"]
    end

    %% Foundation
    digital-objects --> types
    org-ai --> types
    ai-workflows --> types
    ai-workflows --> digital-objects

    %% Provider
    ai-providers --> language-models

    %% Core
    ai-functions --> types
    ai-functions --> ai-evaluate
    ai-functions --> ai-providers
    ai-functions --> ai-workflows
    ai-functions --> digital-objects
    ai-functions --> language-models

    %% Functions layer
    ai-database --> graphdl
    ai-database --> types
    ai-database --> ai-functions
    ai-database --> digital-objects

    %% Workers layer
    digital-workers --> ai-functions
    digital-workers --> ai-workflows
    digital-workers --> digital-objects
    digital-workers --> types
    digital-tools --> types
    digital-tools --> ai-database
    digital-tools --> ai-functions
    digital-tools --> business-as-code
    digital-tools --> digital-objects
    digital-tasks --> types
    digital-tasks --> ai-functions
    digital-tasks --> digital-objects
    digital-tasks --> digital-tools
    digital-tasks --> digital-workers

    %% Application layer
    autonomous-agents --> ai-functions
    autonomous-agents --> digital-objects
    autonomous-agents --> digital-workers
    autonomous-agents --> types
    human-in-the-loop --> ai-functions
    human-in-the-loop --> business-as-code
    human-in-the-loop --> digital-objects
    human-in-the-loop --> digital-tasks
    human-in-the-loop --> digital-workers
    human-in-the-loop --> types
    business-as-code --> ai-database
    business-as-code --> ai-functions
    business-as-code --> ai-workflows
    business-as-code --> digital-workers
    business-as-code --> types
    services-as-software --> types
    services-as-software --> ai-database
    services-as-software --> ai-functions
    services-as-software --> business-as-code
    services-as-software --> digital-objects
    services-as-software --> digital-tools
    services-as-software --> digital-workers
    services-as-software --> language-models
    digital-products --> types
    digital-products --> ai-database
    digital-products --> ai-functions
    digital-products --> digital-objects
    autonomous-startups --> authority
    autonomous-startups --> types
    autonomous-startups --> business-as-code
    autonomous-startups --> digital-objects
    autonomous-startups --> digital-products
    autonomous-startups --> digital-tools
    autonomous-startups --> digital-workers
    autonomous-startups --> services-as-software

    %% Testing and evaluation
    ai-experiments --> ai-database
    ai-experiments --> ai-functions
    ai-props --> ai-functions
    ai-props --> ai-providers
    ai-props --> language-models
    digital-specs --> graphdl

    %% Meta package
    ai-primitives --> ai-database
    ai-primitives --> ai-evaluate
    ai-primitives --> ai-experiments
    ai-primitives --> ai-functions
    ai-primitives --> ai-props
    ai-primitives --> ai-providers
    ai-primitives --> ai-workflows
    ai-primitives --> autonomous-agents
    ai-primitives --> business-as-code
    ai-primitives --> digital-products
    ai-primitives --> digital-tasks
    ai-primitives --> digital-tools
    ai-primitives --> digital-workers
    ai-primitives --> human-in-the-loop
    ai-primitives --> language-models
    ai-primitives --> types
    ai-primitives --> services-as-software
```

## Package Layers

### Foundation Layer

| Package                     | Description                                                                                                                                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `language-models`           | Model listing and resolution for LLM providers (OpenRouter data)                                                                                                                                         |
| `@org.ai/types`             | Shared TypeScript type definitions                                                                                                                                                                       |
| `@org.ai/config`            | ESLint and TypeScript configuration presets                                                                                                                                                              |
| `digital-objects`           | SVO storage ontology — Nouns, Verbs (with Frames), Things, Actions. The substrate the runtime triangle (`digital-workers` / `digital-tools` / `digital-tasks`) realigns onto per the SVO co-design plan. |
| `@graphdl/core` (`graphdl`) | Pure TypeScript DSL for defining entity graphs with noun/verb semantics and relationship operators.                                                                                                      |
| `org.ai`                    | Re-exports `@org.ai/types` and adds the identity facade. Not published from here: `org.ai` on npm is a different package.                                                                                |
| `@org.ai/authority`         | Authority kernel: types that turn authority mistakes into compile errors.                                                                                                                                |
| `worklists`                 | Ordered views of assigned and claimable work.                                                                                                                                                            |
| `digital-sites`             | Types for a site as code. Types only.                                                                                                                                                                    |
| `hypothesis-evidence`       | Types for hypotheses, experiments, evidence and stage gates. Types only.                                                                                                                                 |

### Provider Layer

| Package        | Description                                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ai-providers` | Unified AI provider registry with Cloudflare AI Gateway support. Integrates with OpenAI, Anthropic, Google, and AWS Bedrock. |

### Core Layer

| Package        | Description                                                                                                                                                                                                           |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai-functions` | AI primitives: `generate()`, `AIPromise`, template literals and context management, plus batch processing, retry/resilience, caching, budget tracking, and tool orchestration. Replaces the former `ai-core` package. |

### Functions Layer

| Package        | Description                                                           |
| -------------- | --------------------------------------------------------------------- |
| `ai-database`  | AI-powered database interface with mdxld conventions for linked data. |
| `ai-workflows` | Event-driven workflows with state machine support.                    |

### Workers Layer

| Package           | Description                                          |
| ----------------- | ---------------------------------------------------- |
| `digital-workers` | Common abstract interface over AI agents and humans. |
| `digital-tools`   | Tools that can be used by both humans and AI agents. |
| `digital-tasks`   | Task management primitives with queue support.       |

### Application Layer

| Package                | Description                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `autonomous-agents`    | Primitives for building autonomous AI agents.                                      |
| `human-in-the-loop`    | Primitives for human oversight and intervention.                                   |
| `business-as-code`     | Express business logic and processes as code.                                      |
| `services-as-software` | Build AI-powered services that operate as software.                                |
| `digital-products`     | Define and build digital products.                                                 |
| `autonomous-startups`  | Compose a startup from the other primitives, with authority-gated lifecycle steps. |

### Testing & Evaluation

| Package          | Description                                                                       |
| ---------------- | --------------------------------------------------------------------------------- |
| `ai-tests`       | Test utilities with Chai-based assertions via RPC.                                |
| `ai-evaluate`    | Secure code execution in sandboxed environments (Miniflare).                      |
| `ai-experiments` | A/B testing and experimentation with ClickHouse storage.                          |
| `ai-props`       | AI-powered props for intelligent component properties.                            |
| `digital-specs`  | Compiles readable specifications and replays evidence. Private to this workspace. |

### Meta Package

| Package         | Description                                                  |
| --------------- | ------------------------------------------------------------ |
| `ai-primitives` | Umbrella for this repo. Re-exports 17 of the packages above. |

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
const analyses = await items.map((item) => ai`analyze ${item}`)
// Operations are recorded and batched automatically
```

### Resilience Patterns

The `ai-functions` package provides resilience patterns:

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
const result = await withRetry(() => ai`complex task`, {
  maxAttempts: 3,
  baseDelay: 1000,
  maxDelay: 30000,
  jitter: 'decorrelated',
})
```

## Cross-Cutting Concerns

### Error Handling

Errors are classified for intelligent handling:

| Category         | Description                 | Retryable                 |
| ---------------- | --------------------------- | ------------------------- |
| `Network`        | Connection issues, timeouts | Yes                       |
| `RateLimit`      | Quota exceeded              | Yes (with backoff)        |
| `Server`         | 5xx errors                  | Yes                       |
| `InvalidInput`   | Bad request, validation     | No                        |
| `Authentication` | Auth failures               | No                        |
| `ContextLength`  | Token limit exceeded        | No (without modification) |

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
  model: 'sonnet', // Alias resolved by language-models
  schema: mySchema,
  prompt: 'Generate data',
})

// Works with any configured provider
configure({ provider: 'anthropic' }) // or 'openai', 'google', 'bedrock'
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

| Package                                                                   | Upstream                                                                  | Purpose                                                               |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [`id.org.ai`](https://www.npmjs.com/package/id.org.ai) (`^0.3.0`)         | [`dot-org-ai/id.org.ai`](https://github.com/dot-org-ai/id.org.ai)         | Agent-first identity SDK (auth, OAuth, MCP, JWT, WorkOS).             |
| [`schema.org.ai`](https://www.npmjs.com/package/schema.org.ai) (`^0.1.0`) | [`dot-org-ai/schema.org.ai`](https://github.com/dot-org-ai/schema.org.ai) | Shared schema types referenced by id.org.ai and downstream consumers. |

> Note: `packages/org.ai/src/identity.ts` re-exports named identity, auth and
> payment symbols from `id.org.ai`.

> Historical: `id.org.ai` was previously integrated as a git submodule under
> `external/id.org.ai` (bead `aip-erex`). Migrated to npm in `aip-isod` once
> `id.org.ai@0.3.0` and `schema.org.ai@0.1.0` were published.

## Stratified Package Layers

This section provides detailed layer analysis with actual package.json dependencies and layer rules.
The "External Deps" columns leave out peer dependencies.

### Layer 0: Foundation

These packages have no workspace dependencies, or depend only on others in this layer.

| Package                     | Internal Deps                  | External Deps                 | Purpose                                                                                                                                                                                                       |
| --------------------------- | ------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@org.ai/types`             | None                           | zod                           | Shared types with their guards, factories and progress helpers (scoped)                                                                                                                                       |
| `@org.ai/config`            | None                           | @eslint/js, typescript-eslint | Build tooling configuration (scoped)                                                                                                                                                                          |
| `language-models`           | None                           | None                          | Model listing and resolution                                                                                                                                                                                  |
| `ai-tests`                  | None                           | chai                          | Test assertion utilities                                                                                                                                                                                      |
| `@graphdl/core` (`graphdl`) | None                           | None                          | Pure TypeScript DSL for entity graphs with noun/verb semantics and relationship operators. The ratified graph-substrate binding per org.ai ADR 0006.                                                          |
| `@org.ai/authority`         | None                           | None                          | Authority kernel (types)                                                                                                                                                                                      |
| `worklists`                 | None                           | None                          | Ordered views of work                                                                                                                                                                                         |
| `digital-sites`             | None                           | None                          | Site as code (types only, not published)                                                                                                                                                                      |
| `hypothesis-evidence`       | None                           | None                          | Hypotheses and stage gates (types only, not published)                                                                                                                                                        |
| `digital-objects`           | @org.ai/types                  | rpc.do, zod                   | SVO storage ontology — Nouns, Verbs (with Frames), Things, Actions. Substrate for the runtime triangle (`digital-workers` / `digital-tools` / `digital-tasks`); see `docs/plans/2026-05-05-svo-co-design.md`. |
| `org.ai`                    | @org.ai/types                  | id.org.ai, schema.org.ai, zod | Re-exports `@org.ai/types` and the identity facade                                                                                                                                                            |
| `ai-workflows`              | @org.ai/types, digital-objects | xstate                        | Event-driven workflow primitives                                                                                                                                                                              |

**Layer Rule**: Layer 0 packages MUST NOT import from any other workspace packages. `digital-objects`, `org.ai` and `ai-workflows` are exceptions; see [Dependency Analysis](#dependency-analysis).

**Transport Rule** (all layers): only `src/transports/rpc.ts` may import `rpc.do`, and only the compatibility entry `src/client.ts` may import that adapter. Other source uses the transport port in `src/client-core.ts`. `packages/config/test/adapter-law.test.mjs` enforces this.

### Layer 1: Provider Infrastructure

Depends only on Layer 0.

| Package        | Internal Deps   | External Deps | Purpose                   |
| -------------- | --------------- | ------------- | ------------------------- |
| `ai-providers` | language-models | ai (vercel)   | Unified provider registry |

**Layer Rule**: Layer 1 packages may only import from Layer 0.

### Layer 2: Core Primitives

Depends on Layer 0-1.

| Package        | Internal Deps                                                                            | External Deps                                                               | Purpose                                           |
| -------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------- |
| `ai-functions` | @org.ai/types, ai-evaluate, ai-providers, ai-workflows, digital-objects, language-models | @ai-sdk/amazon-bedrock, @ai-sdk/provider, ai, yaml, zod, zod-to-json-schema | AIPromise, generate(), context, resilience, batch |

**Layer Rule**: Layer 2 packages may import from Layers 0-1.

### Layer 3: Extended Functions

Depends on Layer 0-2.

| Package       | Internal Deps                                               | External Deps                       | Purpose                   |
| ------------- | ----------------------------------------------------------- | ----------------------------------- | ------------------------- |
| `ai-database` | @graphdl/core, @org.ai/types, ai-functions, digital-objects | hyparquet, hyparquet-writer, rpc.do | AI-powered data interface |

**Layer Rule**: Layer 3 packages may import from Layers 0-2.

### Layer 4: Workers Infrastructure

Depends on Layer 0-3.

| Package           | Internal Deps                                                                | Purpose                   |
| ----------------- | ---------------------------------------------------------------------------- | ------------------------- |
| `digital-workers` | @org.ai/types, ai-functions, ai-workflows, digital-objects                   | Abstract worker interface |
| `digital-tools`   | @org.ai/types, ai-database, ai-functions, business-as-code, digital-objects  | Tools for workers         |
| `digital-tasks`   | @org.ai/types, ai-functions, digital-objects, digital-tools, digital-workers | Task management           |

**Layer Rule**: Layer 4 packages may import from Layers 0-3. Within Layer 4, `digital-tasks` may depend on both `digital-tools` and `digital-workers`.

### Layer 5: Applications

Depends on Layer 0-4.

| Package                | Internal Deps                                                                                                                               | Purpose                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `autonomous-agents`    | @org.ai/types, ai-functions, digital-objects, digital-workers                                                                               | Autonomous agent primitives |
| `human-in-the-loop`    | @org.ai/types, ai-functions, business-as-code, digital-objects, digital-tasks, digital-workers                                              | Human oversight primitives  |
| `business-as-code`     | @org.ai/types, ai-database, ai-functions, ai-workflows, digital-workers                                                                     | Business logic as code      |
| `services-as-software` | @org.ai/types, ai-database, ai-functions, business-as-code, digital-objects, digital-tools, digital-workers, language-models                | AI-powered services         |
| `digital-products`     | @org.ai/types, ai-database, ai-functions, digital-objects                                                                                   | Digital product primitives  |
| `autonomous-startups`  | @org.ai/authority, @org.ai/types, business-as-code, digital-objects, digital-products, digital-tools, digital-workers, services-as-software | Startup composition         |

**Layer Rule**: Layer 5 packages may import from Layers 0-4.

### Testing Layer (Parallel)

These packages exist parallel to the main stack for testing/evaluation.

| Package          | Internal Deps                               | Purpose                          |
| ---------------- | ------------------------------------------- | -------------------------------- |
| `ai-evaluate`    | None                                        | Sandboxed code execution         |
| `ai-experiments` | ai-database, ai-functions                   | A/B testing with ClickHouse      |
| `ai-props`       | ai-functions, ai-providers, language-models | AI-powered component props       |
| `digital-specs`  | @graphdl/core                               | Specification compiler (private) |

### Meta Package (Top Level)

| Package         | Internal Deps                                                                                                                                                                                                                                                               | Purpose                |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `ai-primitives` | @org.ai/types, ai-database, ai-evaluate, ai-experiments, ai-functions, ai-props, ai-providers, ai-workflows, autonomous-agents, business-as-code, digital-products, digital-tasks, digital-tools, digital-workers, human-in-the-loop, language-models, services-as-software | Umbrella for this repo |

## Dependency Analysis

The tables and diagram above list the workspace `dependencies` and `peerDependencies` in each `package.json`. There are no circular dependencies among them.

### Exceptions to the Layer Rules

1. **Within Layer 0**: `digital-objects` and `org.ai` import `@org.ai/types`; `ai-workflows` imports `@org.ai/types` and `digital-objects`.
2. **`ai-functions` imports `ai-evaluate`**: a core package uses the sandbox from the testing layer. `ai-evaluate` has no workspace dependencies.
3. **`digital-tools` (Layer 4) imports `business-as-code` (Layer 5)**: accepted for the `business-as-code/finance` types; see `CLAUDE.md`.
4. **Within Layer 5**: `human-in-the-loop` and `services-as-software` import `business-as-code`; `autonomous-startups` composes several Layer 5 packages.

No published package may depend on `org.ai` or another package that is not published from this repository. `packages/config/test/publishing-law.test.mjs` enforces this, and `pnpm verify:installable` installs every public package with npm.

### Architectural Notes

1. **ai-tests Independence**: `ai-tests` is pure (Chai-based assertions only) making it usable at any layer.

2. **Proper Re-export Pattern**: `ai-functions/providers/cloudflare.ts` correctly re-exports from `ai-providers/cloudflare` rather than duplicating code.

3. **Clear Worker Hierarchy**: `digital-tasks` depends on both `digital-workers` and `digital-tools`, establishing it as the highest package within Layer 4.

## Enforcing Layer Rules

To maintain layer integrity:

1. **CI Check**: Consider adding a dependency-cruiser or similar tool to verify layer rules
2. **PR Review**: Check that new imports don't violate layer boundaries
3. **Package Addition**: New packages must be assigned an explicit layer before implementation
