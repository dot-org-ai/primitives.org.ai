---
'ai-functions': minor
'services-as-software': minor
---

A model that you create yourself with version 2 of `@ai-sdk/anthropic` or version 3 of `@ai-sdk/amazon-bedrock` leaves the tokens of the cache out of its `inputTokens`. `withBudget()`, `budgetMiddleware()` and the costs of `services-as-software` now count them. A budget with such a model and a cache stopped too late, and can now stop earlier.

This also holds for a cache that is larger than the whole `inputTokens`, which shows that they are without it.

For such a model, `cacheTokens()` also returns `inputTokens`, the whole prompt. Put it after your own `inputTokens` in `recordUsage()`, as in its example: `{ inputTokens, outputTokens, model, ...cacheTokens(step) }`.
