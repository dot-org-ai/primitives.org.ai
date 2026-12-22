---
"digital-workers": minor
"human-in-the-loop": minor
---

**Security fix:** a response at or after the deadline no longer decides a request.

- `digital-workers`: `HumanRequestProcessor` checked deadlines only in a background task, and only with an `onTimeout` callback. Every response is now checked. A late one expires the request, calls `onTimeout` and returns `success: false`.
- `human-in-the-loop`: `completeRequest()` and `rejectRequest()`, and both in-memory stores, throw when the timeout has passed or the request is already completed, rejected, cancelled or timed out. Escalating a request starts its timeout again, recorded in the new `escalatedAt`.
- `human-in-the-loop`: `personAsWorker()` throws when the answer comes at or after the `timeout` of the call. Lifecycle items have a new optional `expiresAt`, after which they cannot be resolved. `slaDeadline` stays a target that does not refuse responses.
