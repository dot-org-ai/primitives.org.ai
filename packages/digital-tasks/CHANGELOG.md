# digital-tasks

## 2.7.0

### Minor Changes

- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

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
- Updated dependencies [a17de3d]
- Updated dependencies [f839a62]
- Updated dependencies [fc36887]
- Updated dependencies [b4d8f2b]
- Updated dependencies [8833024]
- Updated dependencies [5c25cb8]
- Updated dependencies [000c16f]
- Updated dependencies [dcc6135]
- Updated dependencies [e7d1b4e]
- Updated dependencies [abcf6e9]
- Updated dependencies [b8b8a00]
- Updated dependencies [5a6cfb0]
- Updated dependencies [1d5c219]
- Updated dependencies [16bb338]
- Updated dependencies [227c7ae]
- Updated dependencies [e78c1c4]
- Updated dependencies [9ee97e4]
- Updated dependencies [570eaf2]
- Updated dependencies [fd965fb]
- Updated dependencies [073d428]
- Updated dependencies [51fdf3f]
- Updated dependencies [3ff3c7d]
- Updated dependencies [9439d48]
- Updated dependencies [f2f0ba4]
- Updated dependencies [b32e79f]
- Updated dependencies [b32e79f]
- Updated dependencies [68097d1]
- Updated dependencies [efe6816]
- Updated dependencies [2725163]
- Updated dependencies [4b5fad5]
- Updated dependencies [bdc75a4]
- Updated dependencies [f4ce9bc]
- Updated dependencies [073d428]
- Updated dependencies [0e02932]
- Updated dependencies [7c7d718]
- Updated dependencies [2bf251b]
- Updated dependencies [db365a1]
- Updated dependencies [18c496e]
- Updated dependencies [1e3aecf]
- Updated dependencies [8156d9e]
- Updated dependencies [85aa6ea]
- Updated dependencies [54adeb5]
- Updated dependencies [db0417d]
- Updated dependencies [3fbf013]
- Updated dependencies [6d8fe04]
- Updated dependencies [76ed8c6]
- Updated dependencies [7c5db78]
- Updated dependencies [0793b08]
- Updated dependencies [5e169b0]
- Updated dependencies [7b8be8e]
- Updated dependencies [5061ac3]
- Updated dependencies [ffe2dd0]
- Updated dependencies [540708d]
- Updated dependencies [16fd3fb]
- Updated dependencies [c856c84]
- Updated dependencies [73cab10]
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
- Updated dependencies [980da09]
- Updated dependencies [efe8c41]
- Updated dependencies [87f9c73]
- Updated dependencies [9e5531c]
- Updated dependencies [42ec601]
- Updated dependencies [e138fc3]
- Updated dependencies [1cd0743]
- Updated dependencies [df65609]
- Updated dependencies [f0cfec1]
- Updated dependencies [681afa5]
- Updated dependencies [93a12e2]
- Updated dependencies [9e22231]
- Updated dependencies [ac33182]
- Updated dependencies [da1ac88]
- Updated dependencies [d4eb768]
- Updated dependencies [021755c]
- Updated dependencies [141a6bb]
- Updated dependencies [2b81e90]
- Updated dependencies [6b0c160]
- Updated dependencies [28f2bc6]
- Updated dependencies [8661545]
- Updated dependencies [516ac01]
- Updated dependencies [f2a9d3d]
- Updated dependencies [0461e02]
- Updated dependencies [7fed990]
- Updated dependencies [fed0cca]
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
- Updated dependencies [b3cfd42]
- Updated dependencies [ea92d94]
  - ai-functions@2.7.0
  - digital-objects@1.3.0
  - digital-tools@2.7.0
  - digital-workers@2.7.0
  - @org.ai/types@2.7.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- 613b239: A change to several tasks is stored completely or not at all. Before, if a task was too large to
  store, the tasks written before it stayed changed. The Durable Object could then fail to start
  again, which made every task in its scope unreachable.

  An object that is already in that state starts again, and all its tasks can be read. A task with
  `failOnDependencyFailure` that is too large to store its error stays `blocked` after its dependency
  failed, and each start logs a warning with its ID. To release it, retry the dependency and complete
  it.

- 2e55472: Apply the same eligibility rules to direct task claims and queue discovery.
  Concurrent claims on a task in one in-memory queue now have at most one winner.
  Starting assigned work requires the eligible owner. Repeated starts by that
  owner keep one start event.

  The task Durable Object now checks retry limits and consumes the failed
  attempt in one operation. A successful retry clears stale progress, timestamps,
  output and error while preserving the input. A zero limit disables retries.

  Worker execution now reserves the task in the Durable Object. Callers of
  `executeWithAI` must handle a failed result when a provider is unavailable
  or returns no text. Only a successful result releases dependent work.

  The Worker service and Durable Object must deploy together. Scheduling and
  enqueueing check the current task in the owner. Queue selection respects
  delays and dependencies. In-memory completion and failure each record one
  outcome event. Markdown task sections retain their headings and execution
  mode. Use a space after the low-priority marker for lowercase titles (`v verify`).

  Materialized IDs now address the stored tasks, including prerequisites
  across parallel groups. In-memory results preserve the first terminal outcome.
  The task owner commits outcomes, dependency changes and queue state together.
  Duplicate IDs and stale AI results are rejected. Retry clears the prior assignment.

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
- 4b09f9e: `executeWithAI()` allows an answer of up to 2048 tokens, and less after a long prompt, so that both fit into the context window of the model. It was 256.

  **Breaking:** a task whose answer was still cut off fails. It counted as completed, with a part of the answer as its output.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 2d24a4f: A connection to the task or review worker works again after its Durable Object was reset, for
  example by a deployment. The call that fails is not repeated, because it may have had an effect.
  Before, every later call on that connection failed too.

  `new TaskServiceCore(env, grant)` and `new HumanReviewServiceCore(env, grant)` now throw
  `missing_owner` at once if `TASK_STATE` or `HUMAN_REVIEW_STATE` is not bound.

- c89ea1e: `TaskStateDO` and `HumanReviewStateDO` read their storage again on the next call if the first read
  fails. Before, every call failed until the object was restarted.

  The README of `digital-tasks` now says to stop the old version before you upgrade a deployment that
  has tasks. A task that it stores during a gradual deployment can stay hidden.

- 03870f5: Give every tenant, environment, namespace, branch and variant its own task and
  review Durable Object. Previously all callers of the task worker shared one
  object named `global`, and all callers of the review worker shared one map in
  memory. `digital-objects/scope` exports the scope type, its unambiguous
  encoding and the grant that hosts supply.

  **Action required for the task worker.** `TaskService` now refuses connections
  until the `TASK_SCOPE` variable names its scope. `TaskServiceCore` requires a
  grant as its second argument, `new TaskServiceCore(env, { scope, authorize })`.
  Take the scope from configuration or a verified session, never from a request.

  Existing tasks stay in the `global` object. While it holds any, every operation
  fails until `TASK_GLOBAL_SCOPE` names their owner. For a single tenant, set it
  to the same value as `TASK_SCOPE` and no data moves. For an object that several
  tenants shared, set it to a scope no tenant holds, then recreate each task under
  its owner. The digital-tasks README describes both paths.

  **Action required for the review worker.** Set `HUMAN_REVIEW_SCOPE`, bind
  `HUMAN_REVIEW_STATE` to the new `HumanReviewStateDO` class and apply the `v2`
  migration. `HumanReviewServiceCore` requires a grant in the same way. Reviews
  now survive a restart. Earlier reviews existed only in memory, so there is
  nothing to migrate.

  Late results are refused. After a task is retried, `complete`, `fail` and
  `updateProgress` accept only its current attempt. The connection that started
  the task supplies the attempt itself. Other connections pass `{ attempt }`.
  Only a current assignee can decide an assigned review, and a decided review
  cannot be reopened. An optional `authorize` check runs before every operation,
  so revoking access also stops connections that are already open.

- 7cd5b8d: **A Durable Object without SQLite now refuses what is too large before it answers.** This concerns
  classes that were created with `new_classes`, where a value has at most 128 KiB and a key 2 KiB. Such
  an object does not check a write within a transaction itself. State machines, tasks and everything
  else that uses `putAll()` throw `The stored entry
"…" would be too large, so nothing was changed`.

  In such an object, each write of a state machine, and each call of `putAll()`, costs
  one more delete operation. In one with SQLite it costs nothing. The check uses the key `"\u007f"`, one
  control character. Do not store anything under that key.

  If you call `putEntries()` yourself, pass the storage as the third argument to get this check.

- 1db5b80: Let a worker be `code` or `generative` as well as `agent` or `human`. `WorkerType` in `digital-workers` and `digital-tasks` now derives from `FunctionKind` through the new `WorkerKind` in `@org.ai/types`, which also exports `WorkerKinds` and `isWorkerKind`.

  An exhaustive `switch` over `WorkerType` needs two more cases. `Team.aiMembers` now includes generative workers, `Team.codeMembers` is new, and startup validation accepts all four types.

- 0abd67f: The services on Workers AI ask `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. Cloudflare stopped `@cf/meta/llama-3.1-8b-instruct` on 30 May 2026 and requests to it fail. This concerns `askAI()` and `decide()` of `DigitalWorkersService`, `executeWithAI()` of `TaskService`, and the plans and the actions `think` and `reason` of `AgentService`.

  - **Output costs 2.7 times as much as with the old model:** $2.253 instead of $0.827 per million tokens. Input costs $0.293 instead of $0.282.
  - The prompt and the answer can have 24,000 tokens together instead of 7,968, so a long prompt gets a longer answer.
  - The variable `WORKERS_AI_MODEL` chooses another model, which must give its answer in `response`. A blank one takes the default. The services know the context windows of `@cf/meta/llama-4-scout-17b-16e-instruct` and `@cf/ibm-granite/granite-4.0-h-micro`; for another model, set `WORKERS_AI_CONTEXT_WINDOW`.
  - The error of a failed request names the model and the variable.

  A batch for the `cloudflare` provider without a model asks the same model. It asked `mistral/mistral-7b-instruct-v0.1` at the address of OpenAI, which could not answer. A batch with a model of Workers AI now goes to the chat address that the AI Gateway has for it, with the API token.

  New in `@org.ai/types/workers-ai`: `WORKERS_AI_MODEL`, the default, `workersAIModel(variables)`, `requestFailed(model, error?)` and `answerText(response)`. `outputLimit` and `isCutOff` take the context window as their last argument.

### Patch Changes

- Updated dependencies [ae7d428]
- Updated dependencies [8d48d2b]
- Updated dependencies [e69814a]
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [cf1a6e4]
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
- Updated dependencies [a31086f]
- Updated dependencies [e96dd43]
- Updated dependencies [b786a06]
- Updated dependencies [cf6dd82]
- Updated dependencies [5c544f4]
- Updated dependencies [eef4ee5]
- Updated dependencies [9a457fa]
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
- Updated dependencies [93fdf54]
- Updated dependencies [e8becd7]
- Updated dependencies [62b7fd8]
- Updated dependencies [d9ea0f3]
- Updated dependencies [863b625]
- Updated dependencies [bff78ee]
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
- Updated dependencies [f1eef26]
- Updated dependencies [7faccfa]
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
- Updated dependencies [300b616]
- Updated dependencies [ea4d46d]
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
- Updated dependencies [bbe3539]
- Updated dependencies [45cd3a0]
- Updated dependencies [5aae2fe]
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
- Updated dependencies [1db6c37]
- Updated dependencies [c3a0cfd]
  - digital-objects@1.2.0
  - digital-tools@2.6.0
  - digital-workers@2.6.0
  - ai-functions@2.6.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - digital-tools@2.5.0
  - digital-workers@2.5.0
  - @org.ai/types@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - digital-tools@2.4.0
  - digital-workers@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
  - ai-functions@2.3.0
  - digital-tools@2.3.0
  - digital-workers@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - digital-workers@2.1.3
  - digital-tools@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - digital-tools@2.1.1
  - digital-workers@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3
  - digital-tools@2.0.3
  - digital-workers@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - digital-tools@2.0.2
  - digital-workers@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.1
  - digital-tools@2.0.1
  - digital-workers@2.0.1
