---
'digital-workers': minor
---

The `logger` of `HumanRequestProcessor` also hears when a store with `updatePending()` takes longer than `storeTimeoutMs` (30 seconds by default) to expire a request. It hears this once for each request, and the check still waits and tries again. Such a store used to hang without a sign.
