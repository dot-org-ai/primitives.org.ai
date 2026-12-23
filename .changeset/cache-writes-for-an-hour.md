---
'ai-functions': minor
'services-as-software': minor
---

Tokens that Anthropic keeps in its cache for an hour now count at their own price, which is twice that of the input. They counted at the price for 5 minutes, which is 37.5% lower, so a budget could stop too late. This holds for `withBudget()`, `budgetMiddleware()`, batches and the costs of `services-as-software`. On Bedrock, the package of the AI SDK does not report which tokens these are, so they still count at the lower price.

`cacheTokens()` and the `usage` of a batch have the new `cacheWrite1hInputTokens`, a part of `cacheWriteInputTokens`, and `recordUsage()` takes it. A price of your own can have `cacheWrite1hInputPricePerMillion`.
