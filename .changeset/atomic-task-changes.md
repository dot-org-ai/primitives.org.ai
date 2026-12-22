---
'digital-tasks': minor
---

A change to several tasks is stored completely or not at all. Before, if a task was too large to
store, the tasks written before it stayed changed. The Durable Object could then fail to start
again, which made every task in its scope unreachable.

An object that is already in that state starts again, and all its tasks can be read. A task with
`failOnDependencyFailure` that is too large to store its error stays `blocked` after its dependency
failed, and each start logs a warning with its ID. To release it, retry the dependency and complete
it.
