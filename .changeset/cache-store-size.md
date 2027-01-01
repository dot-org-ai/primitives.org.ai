---
'ai-functions': minor
---

**Breaking:** the stores in memory of `cacheMiddleware()` and `embeddingCacheMiddleware()` keep at most 1000 entries each. A new entry removes those that expired, and the oldest one over the limit, for which the model is then asked again. They grew without a limit. Set another one with `maxEntries`. The store on disk and your own stores have no such limit.
