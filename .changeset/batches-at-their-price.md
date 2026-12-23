---
'ai-functions': minor
---

Budgets now count a batch at OpenAI or Anthropic at half of the list price, which is what they charge. They counted the full price, so a budget stopped too early. The discount covers input, output and the tokens of the cache. For models without a listed price for cached tokens in a batch, such as `gpt-4o` and `gpt-4.1`, these tokens count as other input of the batch. The full price still counts at another base URL, for unknown models, for `flex`, and for the adapters of Google, Bedrock and Cloudflare, which send ordinary requests. A price in `customPricing` counts as it is.

A `BatchAdapter` of your own can have a `pricing(model)` with the price of its batches. A copy of an adapter, such as `{ ...openaiAdapter, submit }`, has the discount of that adapter too.

The tokens that OpenAI writes to its cache (`cache_write_tokens`) now count at their price in a batch, with `flex`, and in an answer that the package of the AI SDK cannot read. From GPT-5.6 on, they cost 1.25 times the input.
