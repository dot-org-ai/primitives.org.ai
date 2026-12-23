---
'digital-workers': minor
---

The check for expired requests now waits at most `storeTimeoutMs` (30 seconds by default) for `listExpired()` of your store, logs when it takes longer, and tries again at the next interval. A store that hung there stopped the expiry of requests without any sign. **Raise `storeTimeoutMs` if your `listExpired()` can take longer**, because a late answer is ignored.
