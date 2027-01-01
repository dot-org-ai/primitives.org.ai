---
'ai-workflows': minor
---

These options now work. They were accepted and had no effect:

- `signal` of `waitForAny()`.
- `timeout` of a step in the in-memory and in-process durable execution. The attempt fails, but what it runs is not stopped.
- `timeout()` of the workflow builder after `loop()`, `forEach()` and a condition.
- `retry()` of the workflow builder after `parallel()`, and the default `retry()` for parallel steps. Only the step that failed runs again.

**Breaking:** `retry()` throws after `loop()`, `forEach()` and a condition. It had no effect there, or after another `retry()` it changed the default. Set it for the steps inside: the default of the outer workflow does not reach them.

**Breaking:** `onError()`, `timeout()` and `retry()` after a condition are for the condition, as they are after `loop()`, also when `timeout()` came before the first step. So in `workflow('w').timeout(1000).when(…).then(…).onError(handler).step('after', …)` the workflow goes on with `after` when the handler returns. The handler was that of the whole workflow, which ended there.

**Breaking:** nothing more starts after the `timeout()` of a group (`loop()`, `forEach()`, `parallel()` or a condition) or of the whole workflow: no iteration of a loop, no item, no step and no attempt, also none by `ctx.retry()`, and no error handler of the steps inside. The `timeout()` of a single step limits each attempt, so the next attempt still starts. A step that blocks past a limit and then fails gives the timeout, with its own error as the `cause`. When one of several parallel steps or items fails for good, the others start nothing more either. What already runs cannot be stopped.

The types no longer have `resultMerger` of `CascadeConfig`, `workflowName` of `WithWorkflowTelemetryOptions`, and `throwOnCycle` and `algorithm` of `topologicalSortKahn()` and `topologicalSortDFS()`, which did nothing. `topologicalSort()` still has the last two.
