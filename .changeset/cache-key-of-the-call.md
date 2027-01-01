---
'ai-functions': minor
---

**Breaking:** the default key of `cacheMiddleware()` has the whole call, so entries that a store kept before are not found again. It had only the prompt, the model ID and the response format. Two calls that differed in their tools, tool choice, provider options, provider or a setting such as `temperature` or `maxOutputTokens` got the same answer.

- `abortSignal` and `includeRawChunks` do not count. Of the headers, only those that turn on a feature do, such as `anthropic-beta`.
- To share answers between calls that differ in a setting, pass your own `keyHash`. It now gets the provider as its third argument.
- `embeddingCacheMiddleware()` counts the provider and these headers too. `GenerationCache` counts every parameter that it gets.
