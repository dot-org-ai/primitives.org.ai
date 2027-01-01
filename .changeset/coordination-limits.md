---
'digital-workers': minor
---

**Breaking:** `fanOut()`, `pipeline()`, `race()` and `consensus()` of the workers service throw for a task that nobody can complete. They returned a task with the status `running`. When they throw, no worker gets a message.

- A terminated worker gets no task. `pipeline()`, `race()` and `consensus()` gave it one.
- `consensus()` throws if fewer workers can be reached than must agree: the `quorum`, or all of them without one.
- `pipeline()` throws if any of its workers is missing or terminated, not only the first.
- All four throw for a payload that cannot be written as JSON, such as one with a circular reference or a `bigint`. Only `fanOut()` did.

The error names at most five of the workers that were not reached, and the number of the others.
