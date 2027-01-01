---
'digital-workers': minor
---

**Breaking:** the workers service counts a worker that is named more than once as one worker.

- `consensus()` refuses a `quorum` above the number of different workers. `consensus([b, b], …, { quorum: 2 })` started a task that one worker could decide alone.
- `fanOut()`, `race()` and `consensus()` send such a worker the task once, and `workers` of the task lists it once.
- `pipeline()` is as before: it may visit a worker twice.

Errors of the service show only the first 60 characters of a longer worker id.
