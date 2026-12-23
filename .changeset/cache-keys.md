---
'ai-functions': minor
---

**Breaking:** the keys of the caches are new, so what a store kept under the old ones is not found again. `hashKey()` made a number of 32 bits, which is the same for many short texts: after the prompt `Ab`, the prompt `BA` got its answer. That held for `cacheMiddleware()`, `embeddingCacheMiddleware()`, `GenerationCache`, `EmbeddingCache` and `createCacheKey()`. `hashKey()` now gives the SHA-256.

- It tells apart what it took for the same: two dates, `Map`s, `Set`s, functions or Zod schemas, and `NaN` and `null`. A function, a Zod schema and an object that shows no fields are only equal to themselves, so a call with a new one is not in the cache.
- `cachedTool()` tells such arguments apart too, unless it has its own `keyFn`. The order of the fields no longer counts.
- `ai-functions/stable-text` exports `stableText()`, the text of a value that the hash is made of.
