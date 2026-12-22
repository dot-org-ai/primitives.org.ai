# primitives.org.ai

**Building AI apps shouldn't mean sacrificing code quality.**

Your AI code is scattered across files, riddled with inconsistent patterns, and nearly impossible to maintain. Every new feature feels like adding another layer to an already fragile house of cards. You're not alone - developers everywhere are drowning in AI complexity, but software doesn't have to be this way.

## The Solution

**primitives.org.ai** provides building blocks for AI applications: TypeScript primitives designed to compose. Maturity differs by package; the [roadmap](./ROADMAP.md) lists each version and the evidence behind it.

## Quick Start

**1. Install**

```bash
npm install ai-functions
```

**2. Import**

```typescript
import { ai } from 'ai-functions'
```

**3. Ship**

```typescript
const sentiment = await ai.is('This product is amazing!', {
  positive: 'Expresses satisfaction or enthusiasm',
  negative: 'Expresses disappointment or frustration',
  neutral: 'Neither positive nor negative',
})
// => 'positive'

const summary = await ai.do('Summarize this article in 3 bullet points', {
  article: longArticleText,
})

const users = await ai.list('Generate 5 realistic user personas for a fitness app')
```

## Packages

For stateful applications, start with [the durable owner and assembly example](./docs/adr/0013-durable-primitives.md).
Every package under `packages/` has an [executable contract](./verification/README.md) checked by `pnpm verify:primitives`.

### Core Primitives

| Package                                                              | Description                                                                        |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [`ai-primitives`](./packages/ai-primitives)                          | Umbrella package that re-exports most of the packages below                        |
| [`ai-primitives/assembly`](./packages/ai-primitives/src/assembly.ts) | Bind versioned operations and check current grants at discovery and invocation     |
| [`digital-objects`](./packages/digital-objects)                      | SQLite Durable Object owner, command receipts, private journal delivery and replay |
| [`ai-functions`](./packages/ai-functions)                            | Type-safe AI function calls with `ai.do()`, `ai.is()`, `ai.list()`, and more       |
| [`ai-database`](./packages/ai-database)                              | AI-powered database operations with semantic search and CRUD                       |
| [`ai-workflows`](./packages/ai-workflows)                            | Event-driven workflows and state machine orchestration                             |
| [`digital-specs`](./packages/digital-specs)                          | Compile readable specifications and replay evidence locally. Workspace preview.    |

### Foundation

| Package                                         | Description                                                     |
| ----------------------------------------------- | --------------------------------------------------------------- |
| [`language-models`](./packages/language-models) | Model listing and alias resolution                              |
| [`ai-providers`](./packages/ai-providers)       | Provider registry with Cloudflare AI Gateway support            |
| [`org.ai`](./packages/org.ai)                   | Shared types for applications, including roles, teams and goals |
| [`@org.ai/types`](./packages/types)             | Foundation types that `org.ai` re-exports                       |
| [`@graphdl/core`](./packages/graphdl)           | TypeScript DSL for entity graphs                                |
| [`@org.ai/config`](./packages/config)           | ESLint and TypeScript presets for this repository               |

### Testing and Evaluation

| Package                                       | Description                                    |
| --------------------------------------------- | ---------------------------------------------- |
| [`ai-evaluate`](./packages/ai-evaluate)       | Run generated or untrusted code in V8 isolates |
| [`ai-tests`](./packages/ai-tests)             | Assertions and a small test runner over RPC    |
| [`ai-experiments`](./packages/ai-experiments) | A/B tests and parameter sweeps for AI variants |
| [`ai-props`](./packages/ai-props)             | Fill in component props with AI                |

### Workers and Tasks

| Package                                         | Description                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------- |
| [`digital-workers`](./packages/digital-workers) | Unified interface for AI agents and human workers                   |
| [`digital-tasks`](./packages/digital-tasks)     | Task queues with dependencies, priorities, and lifecycle management |
| [`worklists`](./packages/worklists)             | Ordered views of a worker’s assignments and available tasks         |
| [`digital-tools`](./packages/digital-tools)     | Tool definitions compatible with MCP and function calling           |

### Human-AI Collaboration

| Package                                             | Description                                                                                                                                   |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [`autonomous-agents`](./packages/autonomous-agents) | Build and orchestrate autonomous AI agents with goals                                                                                         |
| [`human-in-the-loop`](./packages/human-in-the-loop) | Integrate human oversight and approval workflows                                                                                              |
| [`@org.ai/authority`](./packages/authority)         | Zero-dependency authority kernel - five-axis tokens, register discipline, and competence-typed gates ([docs](./packages/authority/README.md)) |

### Business Logic

| Package                                                   | Description                                                                       |
| --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [`business-as-code`](./packages/business-as-code)         | Model business processes, KPIs, and OKRs in code                                  |
| [`services-as-software`](./packages/services-as-software) | Transform services into programmable software interfaces                          |
| [`digital-products`](./packages/digital-products)         | Define apps, APIs, content, sites and other digital products                      |
| [`autonomous-startups`](./packages/autonomous-startups)   | Compose a startup from the other primitives, with authority-gated lifecycle steps |
| [`digital-sites`](./packages/digital-sites)               | Types for a site as code. Types only.                                             |
| [`hypothesis-evidence`](./packages/hypothesis-evidence)   | Types for hypotheses, experiments and stage gates. Types only.                    |

## Why primitives.org.ai?

### Without primitives

- Spaghetti code that nobody wants to touch
- Budget overruns from reinventing wheels
- Security vulnerabilities in custom AI handling
- Inconsistent behavior across your application
- Tests that are impossible to write

### With primitives

- Clean, composable functions that read like documentation
- Type-safe interfaces that catch errors at compile time
- Consistent abstractions from prototype to production
- An executable contract for every package

## Documentation

- [Getting Started](https://primitives.org.ai/docs)
- [API Reference](https://primitives.org.ai/docs/api)
- [Examples](./examples)

## Installation

```bash
# Core package (most users start here)
npm install ai-functions

# Additional packages as needed
npm install ai-database ai-workflows digital-tasks
```

## License

MIT
