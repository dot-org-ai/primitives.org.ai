---
'digital-workers': minor
---

A request that takes longer than `timeout` may still arrive, so its `requestId` is no longer lost. `approve.any()` left such a request out, and `approve.all()` said only `sent: false`. In both, `approvals` now has it with `pending: { sent: false, reason, requestId }`.

When every request fails, the error of `ask()` and `approve()` has the `requestId` of a request that may still arrive. The error of `approve.any()` and `approve.all()` is then one of those, and has all of them in `approvals`.
