---
'digital-workers': minor
---

These options never had an effect and are now marked as deprecated. Nothing breaks.

- `background` of `do()`: the call always waits for the result.
- `headless`, `cookies`, `userAgent` and `worker` of `browse()`: it starts no browser itself, and always uses the AI.
- the config of `createRetryState()`: pass it to `shouldRetry()` and `calculateBackoff()`.
