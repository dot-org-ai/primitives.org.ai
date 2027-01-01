# autonomous-agents

## 2.7.0

### Minor Changes

- 8fe70d0: **Breaking:** two options that had no effect are no longer in the types. Remove them.

  - `team` in the config of an agent (`autonomous-agents`). Put what the agent has to know about its team into `system`.
  - `overridesOnly` of `getComplianceReport()` (`human-in-the-loop`). The list in the report never had other decisions than overrides.

- f5679db: The agent service ends a run whose Worker stopped during a model call. Before, the agent stayed `acting`, its step `in_progress` and its plan `executing`. Now the agent becomes `idle`, and the step and the plan become `failed`, about 90 s after the last sign of life of that Worker, or later if the object itself was away. The `result` of the step gives the reason. Nothing is repeated, and a run that goes on has no limit of time.

  - `AgentStateDO` now uses its alarm. **Breaking:** a subclass with an `alarm()` of its own must also call `super.alarm()`. The object has only one alarm, and a run sets it to an earlier time. So `alarm()` of a subclass can run before its time, and must set its own alarm again if it still needs one.
  - An agent that two calls use at the same time stays `acting` until both have ended.
  - Agents that were already stuck stay so until their next `execute()`.

- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- 17a53ae: **Breaking, types only:** options that never had an effect are gone from the types:

  - `mode` of `generateObject()`, `streamObject()` and `AI()`: the provider chooses how it makes an object.
  - `mode` of the options of the functions, of `configure()` and of `withContext()`: `mode: 'background'` ran the call as always.
  - `stop` and `functions` of `AIGenerateOptions`.
  - `config` of `AIPropsProvider`, which is deprecated: it only gives its children. Use `configureAIProps()`.
  - `accountId` of `createAIGatewayConfig()`, which was required but never read.

  `maxTokens` of `AIGenerateOptions` now reaches the model in `ask`, `do`, `decide` and `generate` of autonomous-agents. It was ignored.

- da1ac88: The Workers of `digital-workers` and `autonomous-agents` are much smaller, because they no longer reach the code sandbox of `ai-functions`, which has a large WebAssembly file. The compressed upload of `wrangler deploy --minify` with `nodejs_compat`:

  - `digital-workers/worker`: 24 KB instead of 5,417 KB
  - `autonomous-agents/worker`, only the service and the Durable Object: 9 KB instead of 5,416 KB
  - `autonomous-agents/worker` with everything, also as the `main` of a Worker: 408 KB instead of 5,419 KB. `agentAsWorker()` needs the model providers.
  - `agentAsWorker()` with `Agent` from `autonomous-agents`: 439 KB instead of 5,462 KB

  All of them now also build without `nodejs_compat`. Calls to a model through the model providers, such as those of `agentAsWorker()`, still need that flag.

  New: `ai-functions/schema` with `schema()` and `SimpleSchema`, for code that needs only those.

  **Breaking:** a test that mocks `ai-functions` to replace the model of `digital-workers` or `autonomous-agents` must mock `ai-functions/generate` now. Change this before you run such a test: the old mock has no effect any more, so if the key of a provider is set, the test calls a real model, which costs money.

- e8d2db4: The services on Workers AI write a warning when `WORKERS_AI_CONTEXT_WINDOW` is not a number of tokens.

  - A long prompt gets a longer answer, because the services count about 3 bytes of ordinary text for each token instead of 2. Long runs without a space, such as hex and base64, still count 2.
  - The error of a failed request says whether the model is the default or was chosen with `WORKERS_AI_MODEL`.

### Patch Changes

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- Updated dependencies [69e731d]
- Updated dependencies [31eb311]
- Updated dependencies [bd67d2e]
- Updated dependencies [3aec7e4]
- Updated dependencies [03aae53]
- Updated dependencies [5b7f504]
- Updated dependencies [1a55b0f]
- Updated dependencies [afc05cc]
- Updated dependencies [fa4a4ea]
- Updated dependencies [8d4a8de]
- Updated dependencies [fba01b7]
- Updated dependencies [3ad8bcd]
- Updated dependencies [c7b9367]
- Updated dependencies [536d4fd]
- Updated dependencies [1289fbe]
- Updated dependencies [00ba322]
- Updated dependencies [71f91d0]
- Updated dependencies [4f6bba4]
- Updated dependencies [4a10c75]
- Updated dependencies [40f577f]
- Updated dependencies [04594b4]
- Updated dependencies [d5f0e5b]
- Updated dependencies [542c096]
- Updated dependencies [8c80209]
- Updated dependencies [05a7f45]
- Updated dependencies [563c489]
- Updated dependencies [2b4e98c]
- Updated dependencies [a5687ba]
- Updated dependencies [32d94e3]
- Updated dependencies [f839a62]
- Updated dependencies [fc36887]
- Updated dependencies [b4d8f2b]
- Updated dependencies [8833024]
- Updated dependencies [5c25cb8]
- Updated dependencies [000c16f]
- Updated dependencies [dcc6135]
- Updated dependencies [abcf6e9]
- Updated dependencies [b8b8a00]
- Updated dependencies [5a6cfb0]
- Updated dependencies [1d5c219]
- Updated dependencies [16bb338]
- Updated dependencies [227c7ae]
- Updated dependencies [e78c1c4]
- Updated dependencies [570eaf2]
- Updated dependencies [fd965fb]
- Updated dependencies [073d428]
- Updated dependencies [51fdf3f]
- Updated dependencies [3ff3c7d]
- Updated dependencies [f2f0ba4]
- Updated dependencies [b32e79f]
- Updated dependencies [68097d1]
- Updated dependencies [efe6816]
- Updated dependencies [2725163]
- Updated dependencies [bdc75a4]
- Updated dependencies [f4ce9bc]
- Updated dependencies [073d428]
- Updated dependencies [0e02932]
- Updated dependencies [7c7d718]
- Updated dependencies [2bf251b]
- Updated dependencies [db365a1]
- Updated dependencies [18c496e]
- Updated dependencies [1e3aecf]
- Updated dependencies [85aa6ea]
- Updated dependencies [54adeb5]
- Updated dependencies [0793b08]
- Updated dependencies [5e169b0]
- Updated dependencies [7b8be8e]
- Updated dependencies [ffe2dd0]
- Updated dependencies [540708d]
- Updated dependencies [16fd3fb]
- Updated dependencies [c803ffd]
- Updated dependencies [9e74328]
- Updated dependencies [d827924]
- Updated dependencies [1ee2a05]
- Updated dependencies [9626891]
- Updated dependencies [17a53ae]
- Updated dependencies [1f33c19]
- Updated dependencies [a1d9639]
- Updated dependencies [c0667d9]
- Updated dependencies [de4cb0e]
- Updated dependencies [613fe96]
- Updated dependencies [c08769b]
- Updated dependencies [edd4a59]
- Updated dependencies [883c48d]
- Updated dependencies [5da7e13]
- Updated dependencies [36eb589]
- Updated dependencies [7056f42]
- Updated dependencies [2f41a24]
- Updated dependencies [efe8c41]
- Updated dependencies [87f9c73]
- Updated dependencies [42ec601]
- Updated dependencies [df65609]
- Updated dependencies [f0cfec1]
- Updated dependencies [93a12e2]
- Updated dependencies [9e22231]
- Updated dependencies [ac33182]
- Updated dependencies [da1ac88]
- Updated dependencies [d4eb768]
- Updated dependencies [021755c]
- Updated dependencies [141a6bb]
- Updated dependencies [8661545]
- Updated dependencies [516ac01]
- Updated dependencies [f2a9d3d]
- Updated dependencies [e6ca9d8]
- Updated dependencies [fcd2b11]
- Updated dependencies [a0e3cbd]
- Updated dependencies [ab74d38]
- Updated dependencies [56d805d]
- Updated dependencies [eb479ad]
- Updated dependencies [a5dc17a]
- Updated dependencies [983d8e3]
- Updated dependencies [19128e2]
- Updated dependencies [e8d2db4]
  - ai-functions@2.7.0
  - digital-objects@1.3.0
  - digital-workers@2.7.0
  - @org.ai/types@2.7.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- 8271b09: An agent in `autonomous` mode tells the model which tools it has, with their descriptions and parameters. The model was asked for the name of a tool, but never got the list.
- e69814a: **Breaking:** agents no longer report thoughts, actions and verdicts that never happened.

  - `approve` of an agent with an `approvePolicy` now **throws** when the model fails or gives no verdict. It returned a refusal in the name of the agent, and a `Worker.rejected` event could follow. If you set `defaultApproved`, you still get that answer, now with `byDefault: true` and without `approvedBy`. `ApprovalResult` and `WorkerApproveOutput` of `digital-workers` have the new field, and `approve.all` counts such answers in its notes. If another approver still has an open request, `approve.any` returns `pending` although there is a default approval, and does not apply the default later.
  - `AgentServiceCore.execute()` returns the status `failure` with an `error` when there is no model or it gives no answer, or a blank one. It returned `success` with "Thought process completed". A tool always fails, because an agent of this service stores no code for it: before, the model made up what the tool returned. The action `longRunningTask`, which only waited 100 ms, is gone.
  - `coordinate()` returns the status `failed`, with the reasons in the new field `errors`, when an agent or the consensus has no result. If an agent does not exist, `sequential` and `parallel` also return `failed` and run the others, while the other types throw. Every type throws without agents, and so does an unknown type: both returned `completed`. **`sequential` and `parallel` now also run without a `goal`, which costs model calls.** They did nothing then and returned `completed`. With `collaborative`, `consensus` is now what the model finds that the agents agree on, not a fixed sentence.
  - `notify()`, `agent.notify()`, `team.broadcast()` and `team.sendTo()` return `{ sent: false, notes }`, because they only write to the console. They returned nothing.

- 5d3cda7: `markBlocked(goalId, reason)` of `Goals()` keeps the reason in the new field `blockedReason` of the goal. It used to drop it. The field goes away when the goal is no longer blocked.
- 3d6c270: Add Change, Decision and Setting to `business-as-code`, and AgentSession to `autonomous-agents`.

  `business-as-code/changes` opens a Change against base Versions, then merges or refuses it with an immutable Decision. The existing Decision Noun gains the fields this needs. `business-as-code/settings` resolves a value that a namespace sets, inherits or has locked. `autonomous-agents/session` records one run of an agent.

- 4939dd5: `decide()` works when an agent from `agentAsWorker()` chooses between options that are not all text. The model now sees each option as JSON with a number, gives the number, and you get the option itself. Before, it saw "[object Object]". The same holds for a text that has a line break or `|`, or starts or ends with a space or a bar, and for a single option that ends like a type, such as `(number)`. Other options that are all text have the same prompt as before.

  When the AI decides without a worker, also in the worker service (`digital-workers/worker`), it sees text options as JSON too, so that a line break in one cannot imitate another option.

  `decide.withApproval()` accepts a worker, team or role as the approver, and a third argument with `via`, `transports` and the other options of `approve()`. With only an ID, it still throws, because an ID has no contacts. It no longer insists on Slack.

- 32380d5: **Breaking: errors about size have new texts.** Code that looks for `SQLITE_TOOBIG` in them has to look
  for the texts below.

  **An error now names what has become too large to store.** A Durable Object stores at most 8 MB in one
  entry, or 128 KiB if its class has no SQLite storage. Beyond that a change failed with `string or
blob too big: SQLITE_TOOBIG`, without a hint of what was too large. As before, nothing is stored, and
  the object goes on with its other work.

  - Tasks, reviews, agents, workflows, their history and delayed events, and state machines say
    `The stored entry "task:abc" would be too large, so nothing was changed`. A task queue, which is one
    entry, says `"queue"`.
  - A `DurableOwner` throws `version_too_large`. Deleting a record stores all its links in one version,
    so a record with very many links cannot be deleted at once. Remove some of the links first.

  `digital-objects/scope` exports `putEntries()`, which writes entries within a transaction and throws
  this error, and `isTooLarge()` and `tooLarge()` for storage of your own.

- 02b9c1c: Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
- f9a5c0c: Make the packages that depended on `org.ai` installable with npm again. `org.ai@0.0.1` on npm has `workspace:` ranges and no built files, so `npm install` failed for `ai-primitives`, `autonomous-agents`, `autonomous-startups`, `business-as-code`, `digital-tasks`, `digital-tools`, `digital-workers`, `human-in-the-loop` and `services-as-software`. No published package depends on `org.ai` now, and `human-in-the-loop` no longer lists it as a peer.

  `@org.ai/types` now has the types and functions that these packages used from `org.ai`: `Role`, `Team`, `Goal`, `KPI`, `OKR` and their related types, `createRole`, `createTeam`, `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`, `calculateProgress`, `calculateProgressPercent`, `isOnTrack` and `calculateGap`. If you import them from `org.ai`, import them from `@org.ai/types` instead. The exports of the other packages do not change.

- c49b804: Allow a `kpi` without a target or unit. Its `getProgress()` returns `null` instead of 0, so the return type is now `number | null`.
- 1ae2489: **Breaking:** `AgentServiceCore.plan()` throws when there is no model, or when the model fails or gives no valid plan, for example with a `description` that is no text or `dependencies` that are no list of texts. It returned four fixed steps, such as "Execute the main task", as if they were a plan for the goal. The agent keeps its old plan.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 2e63b44: **Breaking:** notifications no longer claim a delivery or an acknowledgement that did not happen.

  - `notify()` to a worker of `personAsWorker()` returns `sent: false` when the worker has no `channelAdapter` and no `notifyHandler`, when its only handler throws, and when the adapter is the stub `slackAdapter` or `emailAdapter`, which only log. It returned `sent: true`.
  - After a delivery, the lifecycle item has the verb `delivered`, and `claimedBy` and `resolvedBy` name the channel (the `kind` of the adapter, or `notifyHandler`). It had `acknowledged` with the name of the person, who had not reacted. If the message was not delivered, the item stays `pending`. A `notifyHandler` now gets the item while it is `pending`.
  - `deliver()` of a channel adapter may return `{ delivered: false, notes }`. The two stubs do. An adapter that returns nothing counts as delivered, as before.
  - `notify()` to a worker of `agentAsWorker()` without a `notifyHandler` returns `sent: false`. The message is still logged.
  - `Human.notify()` and `notify()` of `human-in-the-loop` return a notification with `sent: false`, because they only make a record.
  - The result of `notify()` of `digital-workers` has the new field `notes`, with what the worker's dispatcher says, such as why nothing was sent.

- 6586652: **Breaking: hosts of the autonomous-agents service must change their configuration.** Until they
  do, `AgentService` refuses every connection. Before deploying:

  1. Set the `AGENT_SCOPE` variable to
     `{ "tenant": "...", "env": "...", "ns": "...", "branch": "...", "variant": "..." }`.
  2. Bind `AGENT_STATE` to the new `AgentStateDO` class, and export that class from your Worker if
     you have your own entry file. `AGENT_STATE` was declared before but never used.
  3. Add a migration with `"new_sqlite_classes": ["AgentStateDO"]`.
  4. If you construct `AgentServiceCore` yourself, pass a grant as its second argument:
     `new AgentServiceCore(env, { scope, authorize })`. Take the scope from configuration or a
     verified session, never from a request. A deployment with several tenants must do this for
     each caller, because `AgentService` serves one scope.

  Code that only imports `agentAsWorker` needs no change.

  **Security fix:** all callers of one deployment shared the agents in its memory, so each could
  list, change and terminate the agents of the others and read their goals and memory. Each scope
  now has its own Durable Object. An optional `authorize` check runs before every operation and
  again when a model has answered.

  Data now survives a restart. Earlier data existed only in memory, so there is nothing to
  migrate, and it is gone after the deployment, as after any restart before.

  Work that is running no longer undoes changes made in the meantime: a terminated agent stays
  terminated, and a plan that is replaced during `executePlan()` stops with an error. If access is
  revoked while a model runs, the caller gets `scope_denied`, the agent becomes `idle` again, and
  the step and plan it was executing become `failed`.

- eb9af51: `sendTo()` of a team uses its `channelType` option, as `broadcast()` already did: it writes one line for each channel of that type. Both only write to the console and deliver nothing, which their documentation now says.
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

### Patch Changes

- 761d4a2: `approve()`, `executeApproval()` and `agent.approve()` no longer call a model. Each request paid for a generated approval form, discarded it and returned `pending`. They still return `pending` and never treat a model's output as a decision. To deliver a request and collect a decision, use `approve` from `digital-workers`.
- Updated dependencies [ae7d428]
- Updated dependencies [e69814a]
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [42870dc]
- Updated dependencies [d58d6a4]
- Updated dependencies [fd9eb49]
- Updated dependencies [2c52a30]
- Updated dependencies [dac9384]
- Updated dependencies [bb6686a]
- Updated dependencies [65d47e5]
- Updated dependencies [10dcdd3]
- Updated dependencies [b70ec33]
- Updated dependencies [7c2fc14]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [cc04d88]
- Updated dependencies [e5cb12d]
- Updated dependencies [7179ffd]
- Updated dependencies [e3d7b90]
- Updated dependencies [43fe789]
- Updated dependencies [4939dd5]
- Updated dependencies [7e2f778]
- Updated dependencies [97d8ad8]
- Updated dependencies [e96dd43]
- Updated dependencies [b786a06]
- Updated dependencies [cf6dd82]
- Updated dependencies [5c544f4]
- Updated dependencies [eef4ee5]
- Updated dependencies [9ad0290]
- Updated dependencies [5eb3335]
- Updated dependencies [2d75655]
- Updated dependencies [2f57498]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [e73d76a]
- Updated dependencies [32380d5]
- Updated dependencies [62b6d20]
- Updated dependencies [e8becd7]
- Updated dependencies [62b7fd8]
- Updated dependencies [d9ea0f3]
- Updated dependencies [863b625]
- Updated dependencies [8c0eec4]
- Updated dependencies [79c87bd]
- Updated dependencies [ec1095f]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [4e6c0f0]
- Updated dependencies [169adcb]
- Updated dependencies [c770190]
- Updated dependencies [5d7f8f7]
- Updated dependencies [6865a56]
- Updated dependencies [b99fb1d]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [9c24bfc]
- Updated dependencies [ce597e1]
- Updated dependencies [dd35066]
- Updated dependencies [dd7db83]
- Updated dependencies [2ff0609]
- Updated dependencies [7f1bc4b]
- Updated dependencies [0750552]
- Updated dependencies [57e1923]
- Updated dependencies [5625e7f]
- Updated dependencies [51a7103]
- Updated dependencies [044f464]
- Updated dependencies [5b72c9a]
- Updated dependencies [4002b59]
- Updated dependencies [c624cae]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [defcde5]
- Updated dependencies [2e63b44]
- Updated dependencies [42f1346]
- Updated dependencies [327938c]
- Updated dependencies [0668de3]
- Updated dependencies [a722f48]
- Updated dependencies [4c44614]
- Updated dependencies [c9b3c31]
- Updated dependencies [c8f9fc1]
- Updated dependencies [ef6d27f]
- Updated dependencies [2e1bd2b]
- Updated dependencies [a1febeb]
- Updated dependencies [59fcb3b]
- Updated dependencies [34fd181]
- Updated dependencies [629ee70]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
- Updated dependencies [aec31c2]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [ccb9d2f]
- Updated dependencies [a752638]
- Updated dependencies [98bfc10]
- Updated dependencies [7cd5b8d]
- Updated dependencies [8631222]
- Updated dependencies [7725d8b]
- Updated dependencies [5aacf5d]
- Updated dependencies [b2f5dc3]
- Updated dependencies [71608e3]
- Updated dependencies [6484890]
- Updated dependencies [044ec6a]
- Updated dependencies [9da2177]
- Updated dependencies [45cd3a0]
- Updated dependencies [07f4749]
- Updated dependencies [0361450]
- Updated dependencies [48ac640]
- Updated dependencies [b05b7a2]
- Updated dependencies [92fd785]
- Updated dependencies [73342ed]
- Updated dependencies [6b84503]
- Updated dependencies [ba3156f]
- Updated dependencies [60c88dc]
- Updated dependencies [9b36d2c]
- Updated dependencies [c965add]
- Updated dependencies [1db5b80]
- Updated dependencies [343849d]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
- Updated dependencies [e90137e]
- Updated dependencies [9fc474b]
- Updated dependencies [b8b2303]
  - digital-objects@1.2.0
  - digital-workers@2.6.0
  - ai-functions@2.6.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - digital-workers@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - digital-workers@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
  - ai-functions@2.3.0
  - digital-workers@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - digital-workers@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - digital-workers@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3
  - digital-workers@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - digital-workers@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.1
  - digital-workers@2.0.1
