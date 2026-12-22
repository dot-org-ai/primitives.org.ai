# ai-workflows

## 2.6.0

### Minor Changes

- 43fe789: Make `WorkflowContextType` the canonical workflow context and add the `DollarExtension` type. `ai-workflows` derives its `WorkflowContext` from it, and `EventHandler`, `ScheduleHandler` and `EveryProxy` accept an optional context type. In `ai-workflows/durable-execution`, the per-run context is now `DurableRunContext`. `WorkflowContext` remains there as a deprecated alias.
- fae402b: Workflows registered with `registerWorkflow()` now run at the time they declare. `.at()` and `.timezone()` were ignored, so `.every('day').at('9am').timezone('America/New_York')` ran at midnight in the host's timezone. `.every(2).days()` ran every day, and "2 weeks" every week.

  `.at()` works on schedules that name a day, such as `day`, `weekday` or `Monday`. `.timezone()` works on those and on cron expressions, and follows daylight saving changes. Without a timezone, schedules use the host's clock, which is UTC on Cloudflare Workers.

  `registerWorkflow()` now throws for a schedule that it cannot honor: a time or timezone on an interval or on natural language, an unknown timezone, an unclear time such as `at('9')`, an interval that is not a positive whole number, or an invalid cron expression.

  It also throws for a cron expression that never runs, such as `0 0 31 2 *`. `parseCron()` and `createCronJob()` refuse it too.

  An interval such as `.every(2).days()` counts from the moment the workflow starts, and begins again when the process restarts. Intervals shorter than a second are now honored.

  Cron intervals and `createCronJob()` accept an optional `timezone`.

- eddba46: Hosted workflows use less memory. The history of each keeps its latest 10,000 entries, or about
  10 MB if that is less. **Entries beyond that are deleted at the next change.** The Durable Object
  releases workflows that were not used lately, and no longer reads history for `listByName()`,
  `listByStatus()`, `getAggregateMetrics()`, `destroy()` and `clear()`.

  To run `WorkflowStateDO` locally, use Wrangler 4.35 or later, which has `ctx.storage.kv`.

- 5d8bdd8: A natural language schedule that cannot be converted no longer fails with only a log line and then never runs.

  - Without a converter from `setCronConverter()`, `registerWorkflow()` and `start()` throw. Set the converter before you register the workflow.
  - When the converter fails or returns an invalid cron expression, the new `workflow.schedulesReady()` rejects. In `WorkflowServiceCore` the failure appears in `getErrors()`, the metrics and the error handler, and `retry()` converts the schedule again.

- 044f464: Use one Action status list, exported from `digital-objects/action-status`: `pending`, `active`, `completed`, `failed`, `cancelled` and the new `refused`. An exhaustive `switch` over the status needs a case for `refused`.

  `normalizeActionStatus` reads the words used before, such as `in_progress`, `running` and `approved`, and api.sb's. It keeps an approval apart from execution, and throws on a word it does not know. Stored rows are read and filtered this way without a migration.

  The Actions API in `ai-database/worker` still accepts `in_progress` and returns `active`. `GET /actions?status=` in `digital-objects` answers 400 for an unknown status instead of an empty list.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- f2f48bf: Define applicable obligations, interchangeable agents and exact books. Run scoped orders from a SQLite journal with independent receipts, role handoffs, frozen terms, reconciliation and autonomy measures. Connect the workflow database provider, reject unsafe integer evidence and keep previous digests out of new journal entries.
- c7961c6: A refused call to a hosted workflow changes nothing. Before, a failed `restart()` or `import()`
  could leave part of its change behind, and a delay past the year 2189 stayed pending and made
  later calls to other workflows fail. Such a delay is now refused.

  `import()` accepts a history of any length, and refuses one with an entry that has no known type,
  name or timestamp. It also refuses these in `WorkflowServiceCore`.

  If the due events of one hosted workflow cannot be stored, those of the others are still sent.

- acfb7a9: **Breaking: hosts of the ai-workflows service must change their configuration.** Until they do,
  `WorkflowService` refuses every connection. Before deploying:

  1. Set the `WORKFLOW_SCOPE` variable to
     `{ "tenant": "...", "env": "...", "ns": "...", "branch": "...", "variant": "..." }`.
  2. Bind `WORKFLOW_STATE` to the new `WorkflowStateDO` class, and export that class from your
     Worker if you have your own entry file.
  3. Add a migration with `"new_sqlite_classes": ["WorkflowStateDO"]`.
  4. A deployment with several tenants must construct
     `new WorkflowServiceSession(env, { scope, authorize })` for each caller, because
     `WorkflowService` serves one scope. Take the scope from configuration or a verified session,
     never from a request.
  5. If you return `new WorkflowServiceCore(database)` to clients yourself, give each tenant its own
     database. The methods for persisted state reach everything in it.

  **Breaking for code that uses `WorkflowServiceCore` directly:**

  - Each instance now has its own workflows. Before, all instances in a process shared them. Keep
    one instance if several parts of your code need the same workflows.
  - `sendGlobal`, `registerGlobalEvent`, `getGlobalEventHandlers`, `clearGlobalEventHandlers`,
    `registerGlobalSchedule`, `getGlobalScheduleHandlers` and `clearGlobalScheduleHandlers` are
    gone, because they reached the whole process. Import `send`, `on`, `every` and their helpers
    from `ai-workflows` instead.

  **Security fix:** all callers of one deployment shared the workflows in its memory, so each could
  list, read, change and destroy the workflows of the others, or send events into them with
  `emitToAll()`. Each scope now has its own Durable Object, and `emitToAll()` and `clear()` reach
  only that scope. An optional `authorize` check runs before every operation and before a
  listener receives an event.

  `WorkflowService.open()` returns a `WorkflowServiceSession`, which leaves out these methods:

  - `createWithSetup` and `registerWorkflow`, because a hosted workflow must be data that can be
    stored. The setup function of `createWithSetup` did run over RPC, and its `$.set` and `$.send`
    took effect, but event handlers and the steps of `registerWorkflow` never worked from another
    Worker. Use `createFromDefinition()` with `initialContext`, then `setState()` and `emit()`.
  - `createTestContext`, which worked over RPC for `set`, `get`, `send` and `getState`. It only
    needs memory, so import it from `ai-workflows` instead.
  - `getStateAdapter` and the methods for persisted state, which always failed there because the
    service has no database.

  **Hosted workflows are now stored** in the Durable Object, with their state, history, delayed
  events and schedules. They survive idle time, restarts and deployments, so destroy the ones you
  no longer need. Workflows that exist only in the memory of the old version are lost when you
  deploy. Delayed events and schedules enter history exactly once. Listeners hear of them at most
  once and must subscribe again after a restart. State must be structured-cloneable, history keeps
  the latest 10,000 entries, and a workflow cannot have a `db` option.

  Workflow IDs are now random.

- 73d4872: Run `WorkflowBuilder` definitions with `TopologicalExecutor`. `DurableGraph.fromBuilder()`
  and `DurableGraph.fromBuilt()` keep dependencies, retries, timeouts and error handlers, and
  `new TopologicalExecutor(graph, config)` runs the result. `run(input)` runs in process.
  `run(step, input)` checkpoints each step with Cloudflare Workflows.

  Run results now also expose each step output by ID, plus `_meta`, `status`, `errors`,
  `blocked` and `affectedChains`. If a step ID matches a report field, read its output from
  `results`. The report fields of the `ExecutionResult` type are now optional. `run()` returns
  `GraphRunResult`, where they are all present.

  Resume an interrupted run with `enableCheckpoints`, or pass a stored `getStateSnapshot()` as
  `resumeFrom`. Inspect a graph with `getExecutionPlan()`, `getCriticalPath()` and
  `getMaxParallelism()`.

  `DurableGraph.validate()` now throws `CircularDependencyError` for a cycle instead of
  returning it in `errors`. Missing dependencies are still returned unless you pass
  `{ strict: true }`.

  Enforce two options that were accepted but ignored. `maxConcurrency` limits how many steps an
  executor runs at once. A dependency's `timeout` now applies in `TopologicalExecutor` and
  `BuiltWorkflow.execute()`: a hard dependent fails with `DependencyTimeoutError`, and a soft
  one runs without the result.

  `dependsOn('a', 'b')` now type-checks. It already worked at runtime.

- 13ca109: Complete the RPC surface of `WorkflowServiceCore`: create workflows from data with `createFromDefinition`, copy them with `clone`, `export` and `import`, and control them with `pause`, `resume`, `restart` and `getStatus`. Adds batch and delayed events, event subscriptions and history, state helpers, queries, introspection, error records with `retry`, and metrics. Stopping or destroying a workflow cancels its delayed events. Workflow history can now contain `lifecycle` entries.

### Patch Changes

- cf1a6e4: Route expenses to the smallest inclusive approval limit that covers them.
  An omitted amount or one above every limit goes to the highest authority.

  Reject malformed JSON, including structured +json bodies, with HTTP 400
  after authorization and before payment.
  Keep the original request available to payment brokers that read the body.

  Require boolean `true` for a successful external verification, including
  cached results. Strings and numbers cannot satisfy the proof requirement.

  Use stored workflow deadlines when processing reads, decisions and alarms.
  An early wakeup re-arms the timer. A decision at or after the deadline
  cannot win while the alarm is delayed.

  Workflow runs now isolate step results. Concurrent calls to the same step
  share one execution and action record. Standalone calls execute independently.
  Scheduled workflows dispatch through the current registration.

  Service verification requires the service predicate on every fixture and
  real panel evidence for evaluator predicates. Publication checks the verified
  behavior and lifecycle before writing, and records passing fixture references.

- d58d6a4: **Security fix:** a refusal can no longer approve a request. `parseApprovalReply`
  approved any reply whose first line contained "approve", "yes", "ok" or "lgtm",
  so "I do not approve", "not ok" and "approved?" all authorized the action.

  A reply now approves or refuses only when it says so clearly. A conditional,
  mixed, questioning, empty or unrecognized reply is no decision:
  `isApprovalResponse` is false and `approved` is absent, so ask the person again.
  One greeting line is skipped.

  The line with the decision approves only when it holds a decision and plain
  courtesies, such as "Approved, thanks". "Approved, the blue one" is no decision.
  The lines after it stay as `notes`. They cancel an approval when they contain a word
  that usually limits or reverses one, but no parser recognizes every condition, so
  show `notes` to a person before acting on the approval.

  Only text above the first sign of a quoted or forwarded message can approve. The
  requester wrote the quoted text, and a mail client that wraps long lines leaves parts
  of it without a quote mark. Text below that sign, and struck-out or hidden HTML, can
  stop an approval but never give one. **A decision written below the quote no longer
  counts**, so ask that person to write it at the top.

  Every line without a quote mark is checked for conditions and kept in `notes`, also one
  that looks like a mail header or a signature, or repeats the request. The one exception
  is a full copy of the request below a quote sign, as Outlook makes. Legal footers are
  kept in `notes` but do not stop an approval. In quoted mail headers, email addresses and
  the names of the sender and recipient do not count as conditions.

  `parseApprovalReply(email, { sent })` and `parseReply(email, { sent })` accept the email
  that was sent, so that its words never approve and its full copy is recognized.
  `HumanRequestProcessor` does this itself. Without `sent`, a condition or question in a
  request that Outlook quotes stops the approval. A body longer than 200,000 characters gives no decision.

  Request and notification emails now escape the keys and values of `context` and
  `metadata`, which were inserted into the HTML unchanged.

  `HumanRequestProcessor.handleWebhook` applies the same rule and leaves the request
  pending when there is no decision, where it used to record a rejection. It also
  refuses an email reply that is not from the address that was asked, or that names
  another request, and an approval response whose `approved` is not a boolean. The
  From header can be forged, so an email reply also needs `verifiedDomain`, the domain that
  passed DMARC. For a group address or a delegate, name each person in `responders`.

  `EmailTransport.toApprovalResult` throws when the reply contains no decision, where
  it used to return a rejection. An email that names two request IDs now yields none.
  Requests sent by `approve()` carry the ID that it reports, on email and Slack.

  `EvaluatorPanel` approved any prose answer that did not start with "reject" or
  "no". It now follows the rule above and otherwise rejects, so a reviewer who answers in
  prose must give the reason on the next line: "approve", then "Clear and complete." Decision
  analytics no longer count "disapproved" or "not approved" as approvals.

  New export: `readApprovalDecision(text)` in `digital-workers`.

- 65d47e5: - Workflows: storing an artifact under a key that exists replaces it on every database provider,
  also when several callers store the key for the first time at once. Providers that reject duplicate
  ids made it fail. The digital-objects adapter does the same, and refuses a key that is the id of
  another kind of thing, such as a workflow.
  - Workflows: if two `DurableWorkflow`s with one `instanceId` initialize at the same moment on the
    memory provider, the second is rejected, as on `NS`. It replaced the first. Calling `initialize()`
    again restores the workflow.
  - Digital objects: **behavior change:** `create()` rejects an id that exists, in the memory provider
    and in the ai-database adapter, as `NS` already did. They replaced the thing. Use `update()` to
    change a thing, or `put()` to replace it. Ids are unique across nouns, so `create('Page', data, id)`
    also fails when a `Post` has that id.
  - Digital objects: restoring a snapshot, replaying a write-ahead log and importing JSONL replace
    things that exist on every provider. They failed on `NS`. If the new thing is not valid or cannot
    be stored, the old one stays.
  - Digital objects: add `put(noun, data, id)`, which creates a thing or replaces all of it in one
    step, to `MemoryProvider`, `NS` (`PUT /things/:id`), `NSClient` and `DigitalObjectsService`. It is
    optional in `DigitalObjectsProvider`. `putThing()` uses it, and works with providers that do not
    have it.
  - **Action required:** deploy `NS` and `DigitalObjectsWorker` before their clients. Over `NSClient`
    or RPC, restores, imports and `storeArtifact()` of `ai-workflows` need the new `put()` on the
    server, also for ids and keys that do not exist yet.
    Then update the clients soon: with the new `DigitalObjectsWorker`, an old client gets a
    `ConflictError` when it calls `create()` with an id that exists, stores an artifact again or
    imports over things that exist. These calls replaced the thing before. `NS` already rejected them.
  - **Action required:** `DigitalObjectsAPI` has a new required method `put(noun, data, id)`. Custom
    transports and mocks that implement the interface need it to compile.
  - Digital objects: `update()` and `updateMany()` of `NS` never set `updatedAt` before `createdAt`.
  - Digital objects: a thing that is deleted and created again in the same millisecond gets a later
    `createdAt`, so that undo in `ai-database` cannot mistake one for the other.
- b8b2303: Type the step functions that `registerWorkflow` takes as `(...args: never[]) => unknown`. They were `Function`. Ordinary functions still fit, but a value typed as bare `Function` no longer compiles: give it a signature.

  `CascadeContext` from `ai-workflows/worker`, which `ai-workflows` exports as `DurableCascadeContext`, and `OrgRole` in `digital-workers` are now type aliases. You can still extend them, but declaration merging no longer works. Nothing changes at runtime.

- 43bb4fc: Fix `ai-workflows/worker` failing to load in Workers. It imported the `WorkflowStep` type as a value, which `cloudflare:workers` does not export.
- Updated dependencies [65d47e5]
- Updated dependencies [cc04d88]
- Updated dependencies [43fe789]
- Updated dependencies [eef4ee5]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [8c0eec4]
- Updated dependencies [e587d24]
- Updated dependencies [f9a5c0c]
- Updated dependencies [044f464]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [1db5b80]
  - digital-objects@1.2.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- @org.ai/types@2.5.0

## 2.4.0

### Patch Changes

- @org.ai/types@2.4.0

## 2.3.0

### Patch Changes

- @org.ai/types@2.3.0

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

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0

## 2.0.2

## 2.0.1
