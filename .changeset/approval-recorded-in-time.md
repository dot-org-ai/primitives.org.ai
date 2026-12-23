---
'digital-workers': minor
---

Document that `approve.withDeadline()` throws a `TimeoutError` when the approval is recorded before the deadline but comes back after it, so that the store can say approved while the caller gets an error.
