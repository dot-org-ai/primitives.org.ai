---
"ai-functions": patch
---

Fix two features that called `require()` from an ES module and so did not work in Node. `findSimilar`, `pairwiseSimilarity` and `clusterBySimilarity` threw a `ReferenceError`. `cacheMiddleware({ store: 'disk' })` ignored the error and never read or wrote its file.
