# Roadmap

What exists, what is broken, and what is left from earlier plans. Work is tracked in beads: run `bd ready` for issues that nothing blocks.

## Current status

Versions come from each `package.json`; npm may be behind. "Used by" counts packages here that list it in `dependencies` or `peerDependencies`.

This repository holds no evidence of production use, so nothing below is called production-ready. Every package also has an [executable contract](./verification/README.md), checked by `pnpm verify:primitives`. The stability badges in the package READMEs are the maintainers' own labels. `@org.ai/authority`, `digital-sites` and `hypothesis-evidence` have no test files.

### Five or more packages here depend on these

| Package                                           | Version | What it does                                                                                           | Used by |
| ------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------ | ------- |
| [`ai-functions`](./packages/ai-functions)         | 2.5.0   | Calls models through `ai`, `generateObject()` and `generateText()`, with batching, retries and budgets | 12      |
| [`digital-objects`](./packages/digital-objects)   | 1.1.0   | Stores nouns, verbs, things and actions; includes a Durable Object owner                               | 10      |
| [`@org.ai/types`](./packages/types)               | 2.5.0   | Foundation types                                                                                       | 15      |
| [`digital-workers`](./packages/digital-workers)   | 2.5.0   | One interface for people and AI agents                                                                 | 7       |
| [`ai-database`](./packages/ai-database)           | 2.5.0   | Database interface with generation and search                                                          | 6       |
| [`business-as-code`](./packages/business-as-code) | 2.5.0   | Describes a business: goals, processes, finance and metrics                                            | 5       |
| [`language-models`](./packages/language-models)   | 2.5.0   | Lists models and resolves aliases                                                                      | 5       |

### One to four packages here depend on these

| Package                                                   | Version | What it does                                           | Used by |
| --------------------------------------------------------- | ------- | ------------------------------------------------------ | ------- |
| [`ai-workflows`](./packages/ai-workflows)                 | 2.5.0   | Event-driven workflows, schedules and state machines   | 4       |
| [`digital-tools`](./packages/digital-tools)               | 2.5.0   | Tool types and providers for people and agents         | 4       |
| [`ai-providers`](./packages/ai-providers)                 | 2.5.0   | Provider registry with Cloudflare AI Gateway support   | 3       |
| [`ai-evaluate`](./packages/ai-evaluate)                   | 3.0.0   | Runs generated or untrusted code in V8 isolates        | 2       |
| [`services-as-software`](./packages/services-as-software) | 2.5.0   | Defines services with endpoints, pricing and orders    | 2       |
| [`@graphdl/core`](./packages/graphdl)                     | 0.4.0   | TypeScript DSL for entity graphs                       | 2       |
| [`digital-products`](./packages/digital-products)         | 2.5.0   | Defines apps, APIs, content, sites and other products  | 2       |
| [`digital-tasks`](./packages/digital-tasks)               | 2.5.0   | Task lifecycle, assignment and dependencies            | 2       |
| [`human-in-the-loop`](./packages/human-in-the-loop)       | 2.5.0   | Human approval, review and escalation                  | 1       |
| [`ai-props`](./packages/ai-props)                         | 2.5.0   | Fills in component props with AI                       | 1       |
| [`autonomous-agents`](./packages/autonomous-agents)       | 2.5.0   | Agents with roles, teams and goals                     | 1       |
| [`ai-experiments`](./packages/ai-experiments)             | 2.5.0   | A/B tests and parameter sweeps for AI variants         | 1       |
| [`@org.ai/authority`](./packages/authority)               | 0.1.0   | Types that turn authority mistakes into compile errors | 1       |

### No package here depends on these

| Package                                                 | Version | What it does                                                                |
| ------------------------------------------------------- | ------- | --------------------------------------------------------------------------- |
| [`org.ai`](./packages/org.ai)                           | 0.0.1   | Types for applications; re-exports `@org.ai/types`. Not published from here |
| [`autonomous-startups`](./packages/autonomous-startups) | 0.2.0   | Composes a startup from the other primitives                                |
| [`ai-tests`](./packages/ai-tests)                       | 2.5.0   | Assertions and a small test runner over RPC                                 |
| [`digital-specs`](./packages/digital-specs)             | 0.1.0   | Compiles readable specifications and replays evidence; private              |
| [`ai-primitives`](./packages/ai-primitives)             | 2.0.2   | Umbrella that re-exports 17 packages                                        |
| [`@org.ai/config`](./packages/config)                   | 0.0.2   | ESLint and TypeScript presets, used by the workspace root                   |
| [`worklists`](./packages/worklists)                     | 0.1.0   | Ordered views of the work a worker can see                                  |
| [`digital-sites`](./packages/digital-sites)             | 0.1.0   | A site as code; types only                                                  |
| [`hypothesis-evidence`](./packages/hypothesis-evidence) | 0.1.0   | Hypotheses, experiments and stage gates; types only                         |

## Near-term work

Open P0 and P1 bugs on 22 December 2026. `bd show <id>` has the details.

- **aip-43bj**: `ai-evaluate` is at 3.0.0 here and 2.4.0 on npm. Its next version is not decided.
- **aip-u0rx**: `HumanManager` can escalate a request that is already decided, and can accept a late answer from the wrong person.
- **aip-rfu1**: an email can decide an approval without proof of who sent it.
- **aip-j6ew**: Postgres and ClickHouse search ignores filters and offsets, and lists stop at 1,000 rows by default.
- **aip-ikyk**: `createWorkerProvider` in `ai-database` ignores its namespace option, so it gives no isolation.
- **aip-wqps**: `ai-database` does not check nested input for prototype keys.
- **aip-acgu**: the Workers of `autonomous-agents`, `digital-workers`, `digital-products` and `ai-workflows` share in-memory state between all callers of one deployment. Use one deployment per tenant.
- **aip-xye6**: `digital-workers` has one transport registry per process, so several customers in one process can send through each other's accounts.
- **aip-otz8**: the bundled `autonomous-agents` Worker did not start in local workerd.

## Done from the earlier roadmap

- **Strict TypeScript**: `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` in `tsconfig.base.json`.
- **Workflow timer cleanup**: `destroy()`, `dispose()` and `Symbol.dispose` on a `Workflow`, and `timer-registry.ts`.
- **State machines** in `ai-workflows`: `createStateMachine`, `runMachine`, `replayMachine`, storage adapters, and Mermaid diagrams through `fromMermaid` and `toMermaid`. Guards, nested states and parallel states come from XState.
- **`digital-workers`**: the `Worker` type, `Role`, `Team`, `Goals`, the action functions, `kpis` and `okrs`.
- **`human-in-the-loop`**: `Human`, `EscalationRouter`, review queues through `HumanManager.getQueue()`, `DecisionLogger`, `slackAdapter` and `emailAdapter`.
- **`business-as-code`**: `Business`, `Vision`, `Goals`, `Product`, `Service`, `Process`, `Workflow`, `financials`, `$`, `kpis`, `okrs`, and `validate*` functions.
- **`services-as-software`**: `Service` and helpers for every planned name except `schedule()`.

Some of these are now deprecated. The [business API inventory](./docs/business-api-inventory.md) covers `business-as-code`.

## Not scheduled

Left from the earlier roadmap, with no date:

- **Documentation**: one README template, a getting-started section and an API reference for every package, and guides for moving from raw SDK calls.
- **Stable APIs**: a decision on which package APIs are stable.
- **Performance**: optimization, beyond the limits and benchmarks that exist.
- **Types**: inferred results for `ai.do()` and `generate()`, which return `unknown`; errors as discriminated unions; a check that every public type is exported.
- **`ai-workflows`**: hooks that run user code when a workflow is cleaned up.
- **`human-in-the-loop`**: delivery from `HumanManager.notify()`, which returns a record but sends nothing.
- **`business-as-code`**: compliance hooks.
- **`services-as-software`**: a hosting layer. `Service` stores scheduled tasks but does not run them, and `asRPC()` returns a placeholder.
- **A 3.0 release**: remove deprecated APIs, merge overlapping ones, and add a migration guide, interactive examples and benchmarks.

## Upgrading

Unreleased changes, including breaking ones, are described in [`.changeset/`](./.changeset). Released changes are in each package's `CHANGELOG.md`, where it has one.

To contribute, see [CONTRIBUTING.md](./CONTRIBUTING.md).
