# ai-workflows

## 2.7.0

### Minor Changes

- 6f42f42: The error handler of a step in `workflow()` does what it says:

  - `ctx.retry()` works after `parallel()`, `loop()`, `forEach()` and a condition: all of it runs again, also what succeeded. There was nothing to call, so the workflow went on without a result. It also keeps to the `timeout()` of the step.
  - **Breaking:** `ctx.abort()` ends the workflow with its error, and so does an error that the handler throws. An error handler of the workflow gets it first. The handler was called 100 times, and then the workflow went on with the next step as if nothing had failed.
  - **Breaking:** if `ctx.retry()` still fails after the handler was called 100 times, the workflow ends with the last error. It went on with the next step.
  - A value that the handler returns after a failed `ctx.retry()`, which it caught itself, becomes the result.

  The error handler of the workflow is no longer called with an error that it threw itself. The workflow ends with that error.

  **Breaking:** After `ctx.abort()`, another error of the handler of a step, or the `timeout()` of the workflow, the error handler of the workflow knows the step in `ctx.currentStep`. An object that it returns is added to the results of the earlier steps, as after any other error, and without a value those results stay. After the `timeout()`, what it returned replaced them. Any other value, such as a text or a number, is the result itself.

  After any other error of a step, a text or a list that the error handler of the workflow returns is now the result too. It was split up into its characters or items, such as `{ "0": "f", "1": "a" }`. A number or a boolean is still ignored there, and the results of the earlier steps stay.

  In both cases, a `Map`, a `Date`, an `Error` or another object without fields of its own is the result itself. After any other error of a step, its content was lost.

- 227c7ae: The console loggers of `ai-database`, `ai-workflows` and `digital-workers` print only the name, message, stack, code, status, cause and inner errors of an error, as the one of `ai-functions` does. They printed every field, and an HTTP client puts the headers of the request there. The same applies to the errors that `ai-database` prints without a logger. A logger that you pass still gets the whole error.

  A thrown value that is not an `Error` is logged as an `Error` with that value as its `cause`.

- e78c1c4: The default console loggers also print an error inside the data of a log, such as `{ error }`, without its other fields. An HTTP client puts the headers of the request there, and such an error was printed whole. Data that has such an error, or is more than 10 levels deep or 10,000 values large, is cut: at most 99 items of a list with more than 100, 1,000 fields of each object, 10 levels and 10,000 values are printed. The upper levels come first, so an error beside a long list is always there. A logger that you pass still gets everything.

  These loggers no longer throw for a value that cannot be read, such as a proxy that throws.

- b32e79f: These options now work. They were accepted and had no effect:

  - `signal` of `waitForAny()`.
  - `timeout` of a step in the in-memory and in-process durable execution. The attempt fails, but what it runs is not stopped.
  - `timeout()` of the workflow builder after `loop()`, `forEach()` and a condition.
  - `retry()` of the workflow builder after `parallel()`, and the default `retry()` for parallel steps. Only the step that failed runs again.

  **Breaking:** `retry()` throws after `loop()`, `forEach()` and a condition. It had no effect there, or after another `retry()` it changed the default. Set it for the steps inside: the default of the outer workflow does not reach them.

  **Breaking:** `onError()`, `timeout()` and `retry()` after a condition are for the condition, as they are after `loop()`, also when `timeout()` came before the first step. So in `workflow('w').timeout(1000).when(…).then(…).onError(handler).step('after', …)` the workflow goes on with `after` when the handler returns. The handler was that of the whole workflow, which ended there.

  **Breaking:** nothing more starts after the `timeout()` of a group (`loop()`, `forEach()`, `parallel()` or a condition) or of the whole workflow: no iteration of a loop, no item, no step and no attempt, also none by `ctx.retry()`, and no error handler of the steps inside. The `timeout()` of a single step limits each attempt, so the next attempt still starts. A step that blocks past a limit and then fails gives the timeout, with its own error as the `cause`. When one of several parallel steps or items fails for good, the others start nothing more either. What already runs cannot be stopped.

  The types no longer have `resultMerger` of `CascadeConfig`, `workflowName` of `WithWorkflowTelemetryOptions`, and `throwOnCycle` and `algorithm` of `topologicalSortKahn()` and `topologicalSortDFS()`, which did nothing. `topologicalSort()` still has the last two.

- f4ce9bc: - The result of `restoreSnapshot()` of `digital-objects` has `newerVersion` if a newer version made the snapshot. Without `strict`, the counts looked like a full restore.
  - A `StateMachineDurableObject` of `ai-workflows` refuses a stored state with the mark of a later form, and writes nothing. This is for later releases: what is stored now has no mark and does not change. Versions before this one do not know the mark: once a later release has stored a state in a later form, they start the machine again and overwrite that state.
- 2bf251b: Security: a very long run of blanks no longer keeps the processor busy for many seconds in a script given to `evaluate()`, in a label in a chart given to `fromMermaid()`, or before the sign or type in a field of a digital object, as in `The age (number)`. A description with a dozen `|`, several blanks between them, and then a comma could take minutes. The results do not change.
- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- f3d54c1: `retries` of a step in `ai-workflows/durable-execution` takes `attempts`: the most calls of the step, also the first one, with every adapter. `{ retries: { attempts: 1 } }` calls it once.

  `limit` still works as before, but is deprecated, because it does not mean the same everywhere: the adapters in this process count all calls, and the Cloudflare adapter only those after the first. To replace it, use the same number for the adapters in this process, and `limit` + 1 for the Cloudflare adapter. Set only one of the two. `limit` of `DurableStep` and the workflow builder is not affected: it is the one of Workflows.

  If you write an adapter of your own, read both: `attemptsOf(retries) ?? retries?.limit`. `limit` is now optional in the type. Code that passes this `StepConfig` on to Workflows or to `DurableStep` must set `limit` itself, to `attempts` - 1: they do not know `attempts`.

- 6bc734c: **Breaking:** `TestWorkflow` no longer has 43 of its test scenarios, such as `audit-persist-test`, `cascade-snapshot-test`, `resume-test` and `sleep-test`. Many of them returned fixed values in place of what happened. An instance with such an ID now gets the default result, `{ value: 42 }`. Workflows that use `DurableStep` do not change.
- eaa5212: A handler of `$.on` can give its data a type: `$.on.Order.placed((order: Order, $) => …)`. TypeScript refused any type but `unknown` and `any`. The type is what the handler expects, and nothing checks the data against it. Data without a type is still `unknown`.

  **Breaking:** a test double of `$.on` that you wrote by hand and typed as `OnProxy` no longer compiles if its methods take an `EventHandler`; `vi.fn()` does.

- 20d5378: Types only: the methods of `Service<PropsService>` and `Service<WorkflowService>` have results. Those with `unknown` in the result, such as `generate()` and `getState()`, gave `never`. A direct instance of the props service keeps its types.

### Patch Changes

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- Updated dependencies [4f6bba4]
- Updated dependencies [b4d8f2b]
- Updated dependencies [16bb338]
- Updated dependencies [f4ce9bc]
- Updated dependencies [2bf251b]
- Updated dependencies [db365a1]
- Updated dependencies [5e169b0]
- Updated dependencies [ffe2dd0]
- Updated dependencies [c803ffd]
- Updated dependencies [9e74328]
- Updated dependencies [1ee2a05]
- Updated dependencies [9626891]
- Updated dependencies [1f33c19]
- Updated dependencies [c0667d9]
- Updated dependencies [c08769b]
- Updated dependencies [883c48d]
- Updated dependencies [efe8c41]
- Updated dependencies [df65609]
- Updated dependencies [f2a9d3d]
- Updated dependencies [eb479ad]
- Updated dependencies [e8d2db4]
  - digital-objects@1.3.0
  - @org.ai/types@2.7.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- 43abc75: **Steps with these settings now retry in a Cloudflare Workflow, so they can run more often than
  before.** Some versions of Workflows failed such a step after its first call, or without a call:

  - `retries` with `delay: 0`. Without a `delay`, the adapter of `ai-workflows/durable-execution`
    filled in 0, so `ctx.step(name, { retries: { limit: 1 } }, …)` had the same failure.
  - `retries` without a `delay` in a `DurableStep`, `ctx.do()`, `DurableGraph` or
    `TopologicalExecutor`. Newer versions refuse even `{ limit: 0 }`, so the step did not run at all.
    It now gets the 10 seconds that Workflows documents. In local development with Miniflare, a retry
    without a `delay` waited 1 second until now.
  - A `delay` or `timeout` in a short form, such as `'500ms'` or `'30s'`.

  `attempt` in a step of a `TopologicalExecutor` or `DurableGraph` is now the number that Workflows
  gives, so it does not start again at 1 after a restart of the Worker. A version of Workflows that
  gives no number is counted in memory, as before.

- 43fe789: Make `WorkflowContextType` the canonical workflow context and add the `DollarExtension` type. `ai-workflows` derives its `WorkflowContext` from it, and `EventHandler`, `ScheduleHandler` and `EveryProxy` accept an optional context type. In `ai-workflows/durable-execution`, the per-run context is now `DurableRunContext`. `WorkflowContext` remains there as a deprecated alias.
- 8670aa5: **If a tier of `DurableStep.cascade()` should be tried again after a failure, set
  `tierConfig.<tier>.retries`.** Without it, a tier that fails or times out is now called once, and
  the cascade goes to the next tier, or fails if there is none. Until now Workflows added its own
  default of 5 retries, with growing waits, to each attempt. A failing tier was called 6 times, and one
  with `retries: { limit: 2 }` 18 times, while the result reported 1 and 3 attempts. Each of those
  calls could be a paid model call.

  To keep about the same number of calls, use:

  ```ts
  tierConfig: {
    generative: { retries: { limit: 5, delay: 10_000, backoff: 'exponential' } },
  }
  ```

  `attempts` in the result and in the events is now the number of calls. One exception remains: if
  Workflows itself is interrupted during a call, it can repeat that call without counting it.

  In `TestWorkflow`, `model-cascade-test` calls two models and measures them, and
  `ai-gateway-binding-test` returns `modelsCalled` instead of `usedAiGateway`, because a cascade does
  not know whether a gateway is behind its AI binding.

- 69efbd9: The scenarios of `TestWorkflow` report what happened: the timeout scenarios run a tier that really
  takes too long, and the tier metadata has the measured times and attempts. The scenarios
  `ai-gateway-cache-test` and `ai-gateway-caching-test` are gone, because a cascade does not know
  whether AI Gateway answered from its cache. An instance with such an ID now gets the default result.
- fae402b: Workflows registered with `registerWorkflow()` now run at the time they declare. `.at()` and `.timezone()` were ignored, so `.every('day').at('9am').timezone('America/New_York')` ran at midnight in the host's timezone. `.every(2).days()` ran every day, and "2 weeks" every week.

  `.at()` works on schedules that name a day, such as `day`, `weekday` or `Monday`. `.timezone()` works on those and on cron expressions, and follows daylight saving changes. Without a timezone, schedules use the host's clock, which is UTC on Cloudflare Workers.

  **Breaking:** `registerWorkflow()` now throws for a schedule that it cannot honor: a time or timezone on an interval or on natural language, an unknown timezone, an unclear time such as `at('9')`, an interval that is not a positive whole number, or an invalid cron expression.

  It also throws for a cron expression that never runs, such as `0 0 31 2 *`. `parseCron()` and `createCronJob()` refuse it too.

  An interval such as `.every(2).days()` counts from the moment the workflow starts, and begins again when the process restarts. Intervals shorter than a second are now honored.

  Cron intervals and `createCronJob()` accept an optional `timezone`.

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

- eddba46: To run `WorkflowStateDO` locally, use Wrangler 4.35 or later, which has `ctx.storage.kv`.
- 5d8bdd8: A natural language schedule that cannot be converted no longer fails with only a log line and then never runs.

  - Without a converter from `setCronConverter()`, `registerWorkflow()` and `start()` throw. Set the converter before you register the workflow.
  - When the converter fails or returns an invalid cron expression, the new `workflow.schedulesReady()` rejects. In `WorkflowServiceCore` the failure appears in `getErrors()`, the metrics and the error handler, and `retry()` converts the schedule again.

- 044f464: Use one Action status list, exported from `digital-objects/action-status`: `pending`, `active`, `completed`, `failed`, `cancelled` and the new `refused`. An exhaustive `switch` over the status needs a case for `refused`.

  `normalizeActionStatus` reads the words used before, such as `in_progress`, `running` and `approved`, and api.sb's. It keeps an approval apart from execution, and throws on a word it does not know. Stored rows are read and filtered this way without a migration.

  The Actions API in `ai-database/worker` still accepts `in_progress` and returns `active`. `GET /actions?status=` in `digital-objects` answers 400 for an unknown status instead of an empty list.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- f2f48bf: Define applicable obligations, interchangeable agents and exact books. Run scoped orders from a SQLite journal with independent receipts, role handoffs, frozen terms, reconciliation and autonomy measures. Connect the workflow database provider, reject unsafe integer evidence and keep previous digests out of new journal entries.
- c7961c6: A refused call to a hosted workflow changes nothing. A delay past the year 2189 is refused.

  `import()` accepts a history of any length, and refuses one with an entry that has no known type,
  name or timestamp. A hosted workflow then keeps the latest entries, as described for its history.

- 6484890: **If you set `tierConfig.<tier>.timeout` in `DurableStep.cascade()`, it now applies.** It was ignored
  until now, and the tier had its default timeout. Remove it to keep the default. If `timeouts.<tier>`
  is set too, that one wins, as before.

  `metadata.retries` of a `DurableStep` or a `TopologicalExecutor` step without a `retries` setting is
  now 5 inside a Cloudflare Workflow. It said 0, but Workflows makes 5 retries by default. How often a
  step runs has not changed. If a step must run once, such as a paid model call, set
  `retries: { limit: 0 }`. The documentation of `StepConfig` and of the `ai-workflows/durable-execution`
  adapters names the defaults, and says that `limit` counts retries on Cloudflare and total attempts
  elsewhere.

  `metadata.attempt` of a `DurableStep` that you `run()` yourself is now the number of the attempt. It
  was always 1, also during a retry.

  In `TestWorkflow`, `fast-slow-model-test` calls the models that it reports.

- 732e446: A schedule with a timezone runs at the right time when the clocks go forward by other than one hour, at midnight or not at a full hour.

  - **Lord Howe Island:** a job for 02:00 runs at 02:30 on that day. It ran at 03:00. A skipped time now moves by as much as the clocks do.
  - **Nuuk:** a job for Saturday 23:00 runs at Sunday 00:00, because Saturday has no 23:00 on that day. It did not run.
  - **Chatham Islands:** a job for 03:50 runs on the day when the clocks go back from 03:45. It did not run.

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
  list, read, change and destroy the workflows of the others.
  Each scope now has its own Durable Object, and `emitToAll()` and `clear()` reach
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
  the latest 10,000 entries, or about 10 MB if that is less, and a workflow cannot have a `db` option.

  Workflow IDs are now random.

- 51f0773: **`sleep()` and `waitForEvent()` in a Cloudflare Workflow now wait as long as a short duration says.**
  Workflows does not understand forms such as `'500ms'`, `'30s'` or `'1h'`. With the version of
  Miniflare that we tested, an instance that slept for `'500ms'` stopped and never finished. This
  covers `ctx.sleep()` and `ctx.waitForEvent()` of `ai-workflows/durable-execution`, and `ctx.sleep()`
  in a `DurableStep`. Forms that Workflows documents, such as `'1 hour'`, are passed on unchanged.

  `ctx.waitForEvent(name, 0)` now times out at once, as it does without Workflows. Until now Workflows
  waited for its default of 24 hours.

  An instance that is running when you deploy this can repeat a sleep in a short form that it had
  already passed, because Workflows recognizes a sleep by its duration. A `waitForEvent()` that is
  already waiting keeps the deadline that it had.

- 7cd5b8d: **A Durable Object without SQLite now refuses what is too large before it answers.** This concerns
  classes that were created with `new_classes`, where a value has at most 128 KiB and a key 2 KiB. Such
  an object does not check a write within a transaction itself. State machines, tasks and everything
  else that uses `putAll()` throw `The stored entry
"…" would be too large, so nothing was changed`.

  In such an object, each write of a state machine, and each call of `putAll()`, costs
  one more delete operation. In one with SQLite it costs nothing. The check uses the key `"\u007f"`, one
  control character. Do not store anything under that key.

  If you call `putEntries()` yourself, pass the storage as the third argument to get this check.

- e9bc1f9: A `StateMachineDurableObject` on a Durable Object needs no change.

  **Breaking: `DurableObjectStorageLike` has more methods.** This concerns you only if you pass an object
  of your own instead of the storage of a Durable Object. It now needs `get()` with a list of keys, and
  `transaction()`, whose argument has `get()` with a list of keys, `put()` with an object of entries and
  `delete()`. Without them, starting or changing a machine throws. It no longer needs `put()` and
  `delete()` outside the transaction.

  **A state machine in a Durable Object no longer stops when its event log is full.** The whole log
  was kept in one stored value. Once that value reached the storage limit, every later event and timer
  failed. Each event now has its own entry, and `getEvents()` still returns all of them.

  An existing machine moves its log the first time that it starts, in one transaction, and keeps its
  state and timer deadlines. This also frees a machine whose log is already full. In our tests a log of
  120,000 small events moved in about a second. Code that
  reads storage itself no longer finds `sm:<id>:events` and `sm:<id>:timers`, and `sm:<id>:snapshot` has
  another form: call `getEvents()`, `getTimers()` and `getSnapshot()` instead.

  **Do not go back to version 2.5.0 of the repository once a machine has started with this one.** That version, which was never on npm, cannot read the new form. It replaces the stored state by an error, and the machine loses its state. Version 2.4.0 has no state machines.

- cb5064d: **Breaking:** a tier of `DurableStep.cascade()` that uses `ctx.ai` fails when there is no AI binding. It got the text "mock response". A tier that calls `ctx.requestHumanReview()` fails when there is no handler. It got an invented `reviewId` with the status `pending-human`, although nobody was asked. After such a failure the cascade goes on to the next tier, and `run()` throws `AllTiersFailed` if none is left. Pass `ai` and `humanReviewHandler` to `run()`, or call `setAi()` and `setHumanReviewHandler()`.

  Cloudflare Workflows saves the result of each tier. A workflow instance that already saved such an invented result still gets it after a restart, so start a new instance.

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

  **Breaking:** `DurableGraph.validate()` now throws `CircularDependencyError` for a cycle instead of
  returning it in `errors`. Missing dependencies are still returned unless you pass
  `{ strict: true }`.

  Enforce two options that were accepted but ignored. `maxConcurrency` limits how many steps an
  executor runs at once. A dependency's `timeout` now applies in `TopologicalExecutor` and
  `BuiltWorkflow.execute()`: a hard dependent fails with `DependencyTimeoutError`, and a soft
  one runs without the result.

  `dependsOn('a', 'b')` now type-checks. It already worked at runtime.

- 284c968: `getAll()` takes `limit` and `offset`. Without them it returns every workflow with its history, which
  can be too much for a large scope.

  `emitToAll()` of hosted workflows reaches all workflows or none. An async `find()` can see a change
  that is made while it runs.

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

  HTML entities in a reply are decoded once: the names of the Latin-1 characters, common
  punctuation, `&hearts;`, `&check;`, `&larr;` and `&rarr;`, and all numbers. `Per&ograve; domani` below "APPROVED" stops the approval, as
  `Però domani` does. A reply that still holds an entity decides nothing, neither an approval nor
  a refusal: a name that is not known here, such as `&omicron;`, one that was encoded twice, as in
  `&amp;ograve;`, or one without its semicolon. Links are not checked for this.

  CSS escapes in an inline style are decoded before the check for hidden text, because
  `d\69splay:none` hides text as `display:none` does. A font name with escapes, as mail clients write
  for Chinese fonts, does not hide text. A style with both a comment and a quote mark, bracket or
  backslash counts as hidden.

  In an HTML reply, a line that starts with ">" outside a quote element is kept in `notes` and
  checked for conditions: `APPROVED<br>&gt; but not yet` no longer approves. In plain text, a line
  that starts with ">" is still read as a quote and left out.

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
  Requests sent by `approve()` and `ask()` carry the ID that they report, on email and Slack.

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
- Updated dependencies [ae7d428]
- Updated dependencies [65d47e5]
- Updated dependencies [cc04d88]
- Updated dependencies [43fe789]
- Updated dependencies [97d8ad8]
- Updated dependencies [eef4ee5]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [e73d76a]
- Updated dependencies [32380d5]
- Updated dependencies [62b6d20]
- Updated dependencies [62b7fd8]
- Updated dependencies [863b625]
- Updated dependencies [8c0eec4]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
- Updated dependencies [f9a5c0c]
- Updated dependencies [2ff0609]
- Updated dependencies [57e1923]
- Updated dependencies [5625e7f]
- Updated dependencies [51a7103]
- Updated dependencies [044f464]
- Updated dependencies [4002b59]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [c8f9fc1]
- Updated dependencies [59fcb3b]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [ccb9d2f]
- Updated dependencies [a752638]
- Updated dependencies [7cd5b8d]
- Updated dependencies [6484890]
- Updated dependencies [044ec6a]
- Updated dependencies [48ac640]
- Updated dependencies [73342ed]
- Updated dependencies [6b84503]
- Updated dependencies [ba3156f]
- Updated dependencies [1db5b80]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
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
