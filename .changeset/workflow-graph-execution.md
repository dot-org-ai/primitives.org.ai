---
"ai-workflows": minor
---

Run `WorkflowBuilder` definitions with `TopologicalExecutor`. `DurableGraph.fromBuilder()`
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
