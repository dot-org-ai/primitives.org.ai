# @org.ai/types

## 2.6.0

### Minor Changes

- 43fe789: Make `WorkflowContextType` the canonical workflow context and add the `DollarExtension` type. `ai-workflows` derives its `WorkflowContext` from it, and `EventHandler`, `ScheduleHandler` and `EveryProxy` accept an optional context type. In `ai-workflows/durable-execution`, the per-run context is now `DurableRunContext`. `WorkflowContext` remains there as a deprecated alias.
- 62b7fd8: `digital-workers` now also exports the types `AgentType`, `HumanType`, `RoleType`, `TeamType` and `TaskType`, and `business-as-code` exports `EmployeeType`, `CustomerEntityType` and `GoalEntityType`. They come from `@org.ai/types`, whose README now lists their factories, guards and schemas.
- f9a5c0c: Make the packages that depended on `org.ai` installable with npm again. `org.ai@0.0.1` on npm has `workspace:` ranges and no built files, so `npm install` failed for `ai-primitives`, `autonomous-agents`, `autonomous-startups`, `business-as-code`, `digital-tasks`, `digital-tools`, `digital-workers`, `human-in-the-loop` and `services-as-software`. No published package depends on `org.ai` now, and `human-in-the-loop` no longer lists it as a peer.

  `@org.ai/types` now has the types and functions that these packages used from `org.ai`: `Role`, `Team`, `Goal`, `KPI`, `OKR` and their related types, `createRole`, `createTeam`, `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`, `calculateProgress`, `calculateProgressPercent`, `isOnTrack` and `calculateGap`. If you import them from `org.ai`, import them from `@org.ai/types` instead. The exports of the other packages do not change.

- 1db5b80: Let a worker be `code` or `generative` as well as `agent` or `human`. `WorkerType` in `digital-workers` and `digital-tasks` now derives from `FunctionKind` through the new `WorkerKind` in `@org.ai/types`, which also exports `WorkerKinds` and `isWorkerKind`.

  An exhaustive `switch` over `WorkerType` needs two more cases. `Team.aiMembers` now includes generative workers, `Team.codeMembers` is new, and startup validation accepts all four types.

- 2cf4489: The services on Workers AI set a limit for the answer: up to 2048 tokens, and less after a long prompt. Without one, Workers AI stops after 256 tokens. This concerns `askAI()` and `decide()` of `DigitalWorkersService`, and the plans and the actions `think` and `reason` of `AgentService`.

  **Breaking:** they fail when the answer was still cut off. The part of it was taken as the answer.

  New: `@org.ai/types/workers-ai` with `outputLimit(prompt)` and `isCutOff(response, limit)`.

- 0abd67f: The services on Workers AI ask `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. Cloudflare stopped `@cf/meta/llama-3.1-8b-instruct` on 30 May 2026 and requests to it fail. This concerns `askAI()` and `decide()` of `DigitalWorkersService`, `executeWithAI()` of `TaskService`, and the plans and the actions `think` and `reason` of `AgentService`.

  - **Output costs 2.7 times as much as with the old model:** $2.253 instead of $0.827 per million tokens. Input costs $0.293 instead of $0.282.
  - The prompt and the answer can have 24,000 tokens together instead of 7,968, so a long prompt gets a longer answer.
  - The variable `WORKERS_AI_MODEL` chooses another model, which must give its answer in `response`. A blank one takes the default. The services know the context windows of `@cf/meta/llama-4-scout-17b-16e-instruct` and `@cf/ibm-granite/granite-4.0-h-micro`; for another model, set `WORKERS_AI_CONTEXT_WINDOW`.
  - The error of a failed request names the model and the variable.

  A batch for the `cloudflare` provider without a model asks the same model. It asked `mistral/mistral-7b-instruct-v0.1` at the address of OpenAI, which could not answer. A batch with a model of Workers AI now goes to the chat address that the AI Gateway has for it, with the API token.

  New in `@org.ai/types/workers-ai`: `WORKERS_AI_MODEL`, the default, `workersAIModel(variables)`, `requestFailed(model, error?)` and `answerText(response)`. `outputLimit` and `isCutOff` take the context window as their last argument.

## 2.5.0

## 2.4.0

## 2.3.0

## 2.1.3

### Patch Changes

- Documentation and testing improvements
  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

## 2.1.1

### Patch Changes

- 6beb531: Add TDD RED phase tests for type system unification

  - ai-functions: Add tests for AIFunction<Output, Input> generic order flip
  - ai-workflows: Add tests for EventHandler<TOutput, TInput> order and OnProxy/EveryProxy autocomplete
  - ai-database: Existing package - no changes in this release
  - @org.ai/types: New shared types package with failing tests for RED phase

  These tests document the expected behavior for the GREEN phase implementation where generic type parameters will be reordered to put Output first (matching Promise<T> convention).
