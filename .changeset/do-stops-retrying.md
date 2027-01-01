---
'digital-workers': minor
---

`do()` with `maxRetries` does not try again when the error has `retryable: false`, such as the `BlockedAnswerError` of `ai-functions`. A new try cost again and most likely failed again.
