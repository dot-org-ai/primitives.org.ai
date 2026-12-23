---
"services-as-software": minor
---

`handle.cancel()` now stops the work as well as the invocation. No further step or tool starts, a running model call is aborted, and a human step stops waiting. Before, the cascade went on and paid for its remaining model calls. A `code` handler or tool that is already running still runs to its end, and the provider can charge for an aborted call.

A `cancel()` right after `invoke()`, before the first step, now has an effect. It was ignored.

A cancelled invocation no longer causes an unhandled rejection when nobody reads `handle.result`. A loop over `handle.events` that starts after a cancellation or failure now ends. It waited forever.

The descriptions of `InvokeOpts.idempotencyKey` and `InvokeOpts.priority` now say that nothing reads them. Two invocations with the same key both run.
