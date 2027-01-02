# primitives.org.ai

Give developers open building blocks to define any business in code.

Use a capability on its own, then [check it in a composition](ROADMAP.md#make-an-open-capability-useful-alone-and-in-combination). For example, a support desk charges once on confirmation. What happens if the problem returns on day three but the team learns about it on day eight? The agent loses credit for the resolution. The customer’s accepted fee stays the same. Follow the [worked example](verification/business/README.md) to see how each rule is defined and checked.

[Roadmap](ROADMAP.md) · [Orchestrator brief](DEV.md) · [Shared vocabulary](CONTEXT.md)

## The Solution

Combine a [business definition](packages/business-as-code/README.md) with products, services and workflows. Each TypeScript package owns a specific part of the model. The [contract checks](verification/README.md) exercise how the packages behave.

## Quick Start

Start with [business-as-code](packages/business-as-code/README.md#quick-start) to define a business. The following example shows how to add an AI function.

**1. Install**

```bash
npm install ai-functions
```

**2. Import**

```typescript
import { is, list, summarize } from 'ai-functions'
```

**3. Ship**

```typescript
const isPositive = await is`${'This product is amazing!'} is a positive review`
// => true

const summary = await summarize`${longArticleText} in 3 bullet points`

const users = await list`5 realistic user personas for a fitness app`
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
| [`ai-functions`](./packages/ai-functions)                            | Type-safe AI function calls with `write`, `is`, `list`, and more                   |
| [`ai-database`](./packages/ai-database)                              | AI-powered database operations with semantic search and CRUD                       |
| [`ai-workflows`](./packages/ai-workflows)                            | Event-driven workflows and state machine orchestration                             |
| [`digital-specs`](./packages/digital-specs)                          | Compile readable specifications and replay evidence locally. Workspace preview.    |

### Foundation

| Package                                         | Description                                          |
| ----------------------------------------------- | ---------------------------------------------------- |
| [`language-models`](./packages/language-models) | Model listing and alias resolution                   |
| [`ai-providers`](./packages/ai-providers)       | Provider registry with Cloudflare AI Gateway support |
| [`org.ai`](./packages/org.ai)                   | Re-exports `@org.ai/types`; not published from here  |
| [`@org.ai/types`](./packages/types)             | Shared types, including roles, teams and goals       |
| [`@graphdl/core`](./packages/graphdl)           | TypeScript DSL for entity graphs                     |
| [`@org.ai/config`](./packages/config)           | ESLint and TypeScript presets for this repository    |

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
| [`digital-sites`](./packages/digital-sites)               | Types for a site as code. Types only; not published                               |
| [`hypothesis-evidence`](./packages/hypothesis-evidence)   | Types for hypotheses, experiments and stage gates. Types only; not published      |

## Why primitives.org.ai?

### Without primitives

When separate services each define a resolved support case, they can disagree about whether the customer owes another fee.

### With primitives

Define the rule once and test each implementation against it. Compare the two price plans in the [support example](verification/business/README.md) to see which checks change and which stay the same.

## Documentation

- [Getting Started](./docs/getting-started.md)
- [Upgrading from 2.4.0](./UPGRADING.md)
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
