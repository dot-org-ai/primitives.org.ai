# digital-tasks

## 2.6.0

### Minor Changes

- 613b239: A change to several tasks is stored completely or not at all. Before, if a task was too large to
  store, the tasks written before it stayed changed. The Durable Object could then fail to start
  again, which made every task in its scope unreachable.

  This does not repair an object that is already in that state. It still fails to start, with
  `SQLITE_TOOBIG`, so every task in that scope stays unreachable after you upgrade.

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

- 02b9c1c: Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 2d24a4f: A connection to the task or review worker works again after its Durable Object was reset, for
  example by a deployment. The call that fails is not repeated, because it may have had an effect.
  Before, every later call on that connection failed too.

  `new TaskServiceCore(env, grant)` and `new HumanReviewServiceCore(env, grant)` now throw
  `missing_owner` at once if `TASK_STATE` or `HUMAN_REVIEW_STATE` is not bound.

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

- 1db5b80: Let a worker be `code` or `generative` as well as `agent` or `human`. `WorkerType` in `digital-workers` and `digital-tasks` now derives from `FunctionKind` through the new `WorkerKind` in `@org.ai/types`, which also exports `WorkerKinds` and `isWorkerKind`.

  An exhaustive `switch` over `WorkerType` needs two more cases. `Team.aiMembers` now includes generative workers, `Team.codeMembers` is new, and startup validation accepts all four types.

### Patch Changes

- Updated dependencies [8d48d2b]
- Updated dependencies [64af629]
- Updated dependencies [2a8ca34]
- Updated dependencies [cf1a6e4]
- Updated dependencies [d58d6a4]
- Updated dependencies [dac9384]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [cc04d88]
- Updated dependencies [43fe789]
- Updated dependencies [e96dd43]
- Updated dependencies [b786a06]
- Updated dependencies [eef4ee5]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [d9ea0f3]
- Updated dependencies [8c0eec4]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [169adcb]
- Updated dependencies [044f464]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [aec31c2]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [b2f5dc3]
- Updated dependencies [0361450]
- Updated dependencies [92fd785]
- Updated dependencies [1db5b80]
- Updated dependencies [e90137e]
- Updated dependencies [b8b2303]
  - digital-tools@2.6.0
  - ai-functions@2.6.0
  - digital-workers@2.6.0
  - digital-objects@1.2.0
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
