# @org.ai/types

## 2.7.0

### Minor Changes

- b4d8f2b: `child(attributes)` of `createConsoleLogger()` prints these attributes with every message, and so do its own children. They were lost without a word. They are printed as they are, as with `info(message, attributes)`, so do not put a secret there. Only an error in them, and very deep or large data, is shortened.
- 16bb338: The default console logger of `ai-functions` and `createConsoleLogger()` of `@org.ai/types` print only the name, message, stack, code, status (or `statusCode`), cause and inner errors of an error. They printed every field, and an HTTP client puts the headers of the request there. If an address in one of the texts has a login, that is left out too. A logger that you pass still gets the whole error.

  For a thrown value that is not an `Error`, `createConsoleLogger()` prints the text of `thrownMessage()`.

  Of one error, at most 10 inner errors are printed, 5 levels deep and 50 errors in all. A text after them says how many are left out. `@org.ai/types` exports this as `printableError()`.

  `ai-functions` and the HubSpot and Mixpanel providers of `digital-tools` log a thrown value that is not an `Error` as an `Error` with that value as its `cause`. These providers log to the logger of `ai-functions`, so `configureLogger()` applies to them too.

- c0667d9: An address in quotes or `<>` keeps its host in logs and in `thrownMessage()`. With an `@` later in the text, `{"url":"https://example.com","mail":"a@b.co"}` became `{"url":"https://b.co"}`, because all up to the `@` was taken for a login. The same holds for `git+ssh://git@host:org/repo.git`. If a password has the closing quote and then a comma, a bracket or the like in it, what follows can now be shown: encode it in the address. An address without a host in a list, as in `["https://","me@x.com"]`, does not become `https://x.com` either.
- df65609: `printableError()` keeps the first 10,000 characters of each text and says how many it left out. It printed a message of many megabytes whole. Of the stack, the calls after a long message are kept.

  `createConsoleLogger()` prints an error in the attributes, also inside objects and lists such as `{ ctx: { error } }`, without its other fields, which can hold the headers of a request. If the attributes of a log have such an error, or are very deep or large (more than about 10 levels or 10,000 values), they are cut: at most 99 items of a list with more than 100, 1,000 fields of each object, 10 levels and 10,000 values are printed, and a text says what is left out. The upper levels come first, so an error beside a long list is always there. A getter that throws no longer makes the logger throw.

  The new `printableValue()` does this for a logger of your own.

  `createConsoleTracer().withSpan()` and `instrument()` always throw what the function threw. If that could not be read, such as a proxy that throws, they threw another error. The status of the span has the text of `thrownMessage()`.

- f2a9d3d: If a tool or a provider of the host throws an object that is not an `Error`, `createToolExecutor()`, `wrapTool()` and `communication.notify` say what went wrong instead of `[object Object]`: its message or `error` text, with a short `code` and `status`. No other field is shown, because it can hold a secret. An `Error` without a message no longer gives an empty text.

  `@org.ai/types` and `ai-functions` export this as `thrownMessage()`. It leaves out the login of an address in the text, where it can be recognised, and a code or status that the text has already. `@org.ai/types` also exports `thrownError()`, which gives an `Error` for anything that was thrown.

- e8d2db4: The services on Workers AI write a warning when `WORKERS_AI_CONTEXT_WINDOW` is not a number of tokens.

  - A long prompt gets a longer answer, because the services count about 3 bytes of ordinary text for each token instead of 2. Long runs without a space, such as hex and base64, still count 2.
  - The error of a failed request says whether the model is the default or was chosen with `WORKERS_AI_MODEL`.

### Patch Changes

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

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
