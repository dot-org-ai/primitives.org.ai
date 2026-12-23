---
'digital-workers': minor
---

**Breaking for types:** `HandleErrorOptions` has no `simulateRetrySuccess` and `simulateRetryFailure` any more. They only changed the metrics, and nothing else could: `retriesSuccessful` and `retrySuccessRate` stayed 0. Report how a retry ended with the new `engine.recordRetry(succeeded)`. `retrySuccessRate` is the share of the reported retries that succeeded.
