---
'ai-workflows': minor
---

These options now work. They were accepted and had no effect:

- `signal` of `waitForAny()`.
- `timeout` of a step in the in-memory and in-process durable execution. The attempt fails, but what it runs is not stopped.
- `timeout()` of the workflow builder after `loop()`, `forEach()` and a condition.
- `retry()` of the workflow builder after `parallel()`, and the default `retry()` for parallel steps. Only the step that failed runs again.

**Breaking:** `retry()` throws after `loop()`, `forEach()` and a condition. It had no effect there, or after another `retry()` it changed the default. Set it for the steps inside. The types no longer have `resultMerger` of `CascadeConfig`, `workflowName` of `WithWorkflowTelemetryOptions`, and `throwOnCycle` and `algorithm` of `topologicalSortKahn()` and `topologicalSortDFS()`, which did nothing. `topologicalSort()` still has the last two.
