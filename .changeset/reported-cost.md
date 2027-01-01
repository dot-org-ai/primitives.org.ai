---
'ai-functions': minor
'ai-providers': minor
'services-as-software': minor
---

Budgets and cost events count what OpenRouter charged for a call, not its list price. The list price is often that of the cheapest host, so a call could cost several times as much, and `maxCost` stopped too late.

- **`ai-providers`** keeps the amount of each OpenRouter answer in `providerMetadata.openrouter.usage`, for texts, objects, streams and each step of a call with tools.
- **`ai-functions`:** `budgetMiddleware()` counts it. New are `reportedCost(providerMetadata)` and the field `reportedCost` of `recordUsage()` and `recordRequest()`. It counts before `customPricing`. `generateObject()` now returns `providerMetadata` too.
- **`services-as-software`:** the `cost-incurred` events of generative and agentic steps and the `costUsd` of a review panel use it.

With your own provider key at OpenRouter, the amount is its fee plus the price of the provider, with its fee per request if it has one. Without a usable amount, or with 0, the price list counts as before.
