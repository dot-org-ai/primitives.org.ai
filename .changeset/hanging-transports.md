---
'digital-workers': minor
---

**Breaking:** `ask()`, `approve()` and `doTask()` stop waiting after `timeout`, also when a transport or a worker with a `do` dispatcher hangs. They waited for ever.

- `timeout` applies to each channel in `via`. When one hangs, the next is tried, so a list can take that many times as long. The message may still arrive on the channel that hung, with the same `requestId`. A host with its own store must therefore accept only the first answer.
- `ask()` and `approve()` throw when no channel took the message in time. `doTask()` returns `success: false`, but the worker may still do the task.
