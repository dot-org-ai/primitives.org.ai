---
'services-as-software': minor
---

**Breaking:** `invoke()` of a v3 service throws for `idempotencyKey`, `budget` and `priority`, and `run()` of an `EvaluatorPanel` for `killThreshold`. They are no longer in the types. Nothing read them, so there was no limit on the cost and no protection against a second run. An option that is `undefined` or `null` is still fine.

- In place of `idempotencyKey`, keep the first handle and use it again.
- In place of `budget`, add up the `cost-incurred` events, and call `handle.cancel()` when it costs too much.
- Leave out `priority`: each invocation starts at once.
