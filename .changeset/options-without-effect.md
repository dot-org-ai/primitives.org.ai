---
'digital-workers': minor
---

These options never had an effect and are now marked as deprecated. Nothing breaks.

- `background` of `do()`: the call always waits for the result.
- the config of `createRetryState()`: pass it to `shouldRetry()` and `calculateBackoff()`.
