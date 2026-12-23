---
'ai-functions': minor
'language-models': minor
'services-as-software': minor
---

`services-as-software` charges input tokens that the provider read from its cache at their own price, if the price list has one. This makes the `cost-incurred` events lower for a call with a cache. They had the full price of the input. Tokens written to a cache still have the price of the input, although some providers charge more.

In `ai-functions`, `recordUsage()` takes them as `cachedInputTokens`, as a part of `inputTokens`, and a price has the optional `cachedInputPricePerMillion`. `findModelPricing()` gives it from the catalog. The budgets of `withBudget()` and `budgetMiddleware()` still count all input tokens at the full price, so they can stop somewhat early.

In `language-models`, the type of `pricing` has `input_cache_read`.
