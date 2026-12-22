---
'digital-tasks': minor
---

A change to several tasks is stored completely or not at all. Before, if a task was too large to
store, the tasks written before it stayed changed. The Durable Object could then fail to start
again, which made every task in its scope unreachable.

This does not repair an object that is already in that state. It still fails to start, with
`SQLITE_TOOBIG`, so every task in that scope stays unreachable after you upgrade.
