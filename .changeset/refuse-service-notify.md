---
'digital-workers': minor
---

**Breaking: `notify()` of the worker service (`digital-workers/worker`) now throws a "not supported" error.** It returned `sent: true`, but it dropped the message and sent nothing, because the service has no transports. Call `notify()` of `digital-workers` with your transports instead.
