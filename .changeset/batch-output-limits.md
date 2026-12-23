---
'ai-functions': minor
'language-models': minor
---

Batches of Claude without `maxTokens` let the model give as much as it can, such as 128,000 tokens for `claude-opus-5-6`, in place of 4096. An answer longer than that failed. This is for the Anthropic Batch API, for Claude behind the Cloudflare AI Gateway, and for `createBedrockBatchJob()`. You pay only for the tokens that the model gives, but a long answer can now cost more. Set `maxTokens` for a lower limit.

- OpenAI models behind the Cloudflare AI Gateway get no limit without `maxTokens`, as with OpenAI itself.
- Models of Workers AI, and calls of Bedrock outside a batch job, keep 4096. Bedrock takes the whole limit from your quota of tokens per minute when a call starts, so a high limit would let fewer calls run at once.

The type `ModelInfo` of `language-models` has `top_provider`, with `max_completion_tokens`. The data had it already.
