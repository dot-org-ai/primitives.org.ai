# Roadmap

Give developers open building blocks to define any business in code.

[Overview](README.md) · [Orchestrator brief](DEV.md) · [Contributing](CONTRIBUTING.md)

## Make an open capability useful alone and in combination

- [ ] Have a clean external consumer execute one released capability directly, then use it inside a business definition. Pin public imports and inputs. Compare the result, required grants, price where applicable and evidence of failure.
- [ ] Exercise independent uses of a versioned function, a source lookup, isolated record operations and a buyer-run method. Preserve caller inputs and decisions. Each capability should be usable without adopting unrelated packages.
- [ ] Compare the same method through [code and state machines](packages/ai-workflows). Check required evidence and rejected transitions. State which guarantees depend on a host.

### Carry work from assignment to acceptance

Compare an internal support assignment with an external specialist revising a deliverable. Both need to identify who may act on which revision. A business supplies its own acceptance policy.

- [ ] Compose [work](packages/digital-tasks), [roles](packages/digital-workers) and [human review](packages/human-in-the-loop). Preserve the assignment, terms and output revision through a handoff. Submission alone grants no approval or settlement rights.
- [ ] Have an independent consumer check a [service result](packages/services-as-software) against its evidence. Reject an incorrect AI output and a human decision about a superseded revision. Check each path separately before combining them.
- [ ] Identify the smallest missing public behavior, if any. Distinguish a missing contract from a host that has yet to enforce it. Keep credentials, persistence choices and customer policy outside the shared definition.

## Distribution and validation checks

- [ ] [Installation](packages/business-as-code/README.md) Install published packages in a clean project outside the workspace. Record the exact versions and confirm imports resolve without local links.
- [ ] [Business definition](verification/business/README.md) Define a support desk and its offer with the installed packages. Disconnect from the network and verify the definition, then remove a required dependency and check that validation identifies the missing part.
- [ ] [Contracts](verification/README.md) Follow the workspace setup and run `pnpm verify:primitives` and `pnpm verify:business`. Keep these results separate from the test of the published packages.
- [ ] [Package maintainers](verification/installable/check.mjs) Use `pnpm verify:installable` to test packed candidates before a release. Record any difference between the candidate and the versions available to consumers.

Use `bd ready` for open work. Review the [release policy](.github/workflows/release.yml) before publication. New npm packages require explicit approval.

## Current status

Consult each package’s manifest and changelog for the current source version. Check the installed version separately. The tables below preserve an earlier inventory. “Used by” counts workspace packages that listed a dependency or peer dependency at that time. Package stability badges reflect the maintainers’ assessment. These checks alone do not establish production readiness.

### Five or more packages here depend on these

| Package                                           | Version | What it does                                                                                           | Used by |
| ------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------ | ------- |
| [`ai-functions`](./packages/ai-functions)         | 2.6.0   | Calls models through `ai`, `generateObject()` and `generateText()`, with batching, retries and budgets | 12      |
| [`digital-objects`](./packages/digital-objects)   | 1.2.0   | Stores nouns, verbs, things and actions; includes a Durable Object owner                               | 11      |
| [`@org.ai/types`](./packages/types)               | 2.6.0   | Foundation types                                                                                       | 15      |
| [`digital-workers`](./packages/digital-workers)   | 2.6.0   | One interface for people and AI agents                                                                 | 7       |
| [`ai-database`](./packages/ai-database)           | 2.6.0   | Database interface with generation and search                                                          | 6       |
| [`business-as-code`](./packages/business-as-code) | 2.6.0   | Describes a business: goals, processes, finance and metrics                                            | 5       |
| [`language-models`](./packages/language-models)   | 2.6.0   | Lists models and resolves aliases                                                                      | 5       |

### One to four packages here depend on these

| Package                                                   | Version | What it does                                           | Used by |
| --------------------------------------------------------- | ------- | ------------------------------------------------------ | ------- |
| [`ai-workflows`](./packages/ai-workflows)                 | 2.6.0   | Event-driven workflows, schedules and state machines   | 4       |
| [`digital-tools`](./packages/digital-tools)               | 2.6.0   | Tool types and providers for people and agents         | 4       |
| [`ai-providers`](./packages/ai-providers)                 | 2.6.0   | Provider registry with Cloudflare AI Gateway support   | 3       |
| [`ai-evaluate`](./packages/ai-evaluate)                   | 2.7.0   | Runs generated or untrusted code in V8 isolates        | 2       |
| [`services-as-software`](./packages/services-as-software) | 2.6.0   | Defines services with endpoints, pricing and orders    | 2       |
| [`@graphdl/core`](./packages/graphdl)                     | 0.5.0   | TypeScript DSL for entity graphs                       | 2       |
| [`digital-products`](./packages/digital-products)         | 2.6.0   | Defines apps, APIs, content, sites and other products  | 2       |
| [`digital-tasks`](./packages/digital-tasks)               | 2.6.0   | Task lifecycle, assignment and dependencies            | 2       |
| [`human-in-the-loop`](./packages/human-in-the-loop)       | 2.6.0   | Human approval, review and escalation                  | 1       |
| [`ai-props`](./packages/ai-props)                         | 2.6.0   | Fills in component props with AI                       | 1       |
| [`autonomous-agents`](./packages/autonomous-agents)       | 2.6.0   | Agents with roles, teams and goals                     | 1       |
| [`ai-experiments`](./packages/ai-experiments)             | 2.6.0   | A/B tests and parameter sweeps for AI variants         | 1       |
| [`@org.ai/authority`](./packages/authority)               | 0.1.0   | Types that turn authority mistakes into compile errors | 1       |

### No package here depends on these

| Package                                                 | Version | What it does                                                                |
| ------------------------------------------------------- | ------- | --------------------------------------------------------------------------- |
| [`org.ai`](./packages/org.ai)                           | 0.0.1   | Types for applications; re-exports `@org.ai/types`. Not published from here |
| [`autonomous-startups`](./packages/autonomous-startups) | 0.3.0   | Composes a startup from the other primitives                                |
| [`ai-tests`](./packages/ai-tests)                       | 2.6.0   | Assertions and a small test runner over RPC                                 |
| [`digital-specs`](./packages/digital-specs)             | 0.1.1   | Compiles readable specifications and replays evidence; private              |
| [`ai-primitives`](./packages/ai-primitives)             | 2.1.0   | Umbrella that re-exports 17 packages                                        |
| [`@org.ai/config`](./packages/config)                   | 0.1.0   | ESLint and TypeScript presets, used by the workspace root                   |
| [`worklists`](./packages/worklists)                     | 0.1.0   | Ordered views of the work a worker can see                                  |
| [`digital-sites`](./packages/digital-sites)             | 0.1.0   | A site as code; types only                                                  |
| [`hypothesis-evidence`](./packages/hypothesis-evidence) | 0.1.0   | Hypotheses, experiments and stage gates; types only                         |

## Near-term work

These two issues were open on December 22, 2026. The entries below preserve the original release notes. Check `bd show <id>` for their current disposition.

- **aip-v9fb**: nine packages cannot be installed from npm, because they need `org.ai` 0.0.1, which was published with `workspace:` ranges that npm cannot install. This is fixed here and reaches npm with the next release.
- **aip-43bj**: `ai-evaluate` goes from 2.4.0 on npm to 2.7.0. Its numbers 3.0.0 and 3.1.0 were never published.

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
- **`services-as-software`**: a hosting layer. `Service` stores the handlers of `on()`, `every()` and `queue()` but does not run them, and `asRPC()` throws.
- **A 3.0 release**: remove deprecated APIs, merge overlapping ones, and add a migration guide, interactive examples and benchmarks.

## Upgrading

Unreleased changes, including breaking ones, are described in [`.changeset/`](./.changeset). Released changes are in each package's `CHANGELOG.md`, where it has one.

To contribute, see [CONTRIBUTING.md](./CONTRIBUTING.md).
