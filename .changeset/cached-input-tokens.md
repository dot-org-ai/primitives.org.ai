---
'ai-functions': minor
'ai-providers': minor
'language-models': minor
'services-as-software': minor
---

**Breaking:** With Anthropic and Bedrock, `usage.inputTokens` of a model from `ai-providers` is now the whole prompt, as with the other providers. It left out the tokens that the provider read from its cache or wrote to it. So with a cache, the budgets of `withBudget()` and `budgetMiddleware()` and the `cost-incurred` events of `services-as-software` were far too low there. They are now higher, and a budget that was enough can now stop a run. If you add `cachedInputTokens` or `cacheCreationInputTokens` to `inputTokens` yourself, remove that. A model that you create yourself with version 2 of `@ai-sdk/anthropic` or version 3 of `@ai-sdk/amazon-bedrock` still leaves them out.

Tokens from a cache and tokens written to it now have their own prices, if the price list has them and the usage tells them apart from the others. Else they have the price of the input. For OpenAI and Google, this makes the costs with a cache lower. The price for writing is that for 5 minutes, also if you keep the cache for an hour, which costs more at Anthropic. A price for writing that is below that of the input, as the list has for Gemini, does not count.

The batches of Anthropic, Bedrock and Claude on Cloudflare count the cache in the same way: `usage.promptTokens` is the whole prompt, with the parts `cachedInputTokens` and `cacheWriteInputTokens` if there are any. The batches of OpenAI and Google have these parts too, so their costs with a cache are lower. An answer that ends in an error because the package of the provider cannot read it counts its cache too.

`budgetMiddleware()` counted nothing if `wrapLanguageModel()` got a model of AI SDK 5 directly, such as one from `ai-providers`. Now it counts it.

In `ai-functions`, `recordUsage()` takes these tokens as `cachedInputTokens` and `cacheWriteInputTokens`, which are parts of `inputTokens`. The new `cacheTokens()` reads them from the result or the step of a call. A price has the optional `cachedInputPricePerMillion` and `cacheWriteInputPricePerMillion`, and `findModelPricing()` gives them from the catalog. For your own prices without them, all input tokens have the same price.

In `language-models`, the type of `pricing` has `input_cache_read` and `input_cache_write`.
