---
'ai-functions': minor
---

Batches report the token counts of more answers. For Claude through Cloudflare, `usage` had no numbers. For Gemini, `completionTokens` now includes the thinking, which is paid as output, so it can be higher than before. When a provider gives no counts, the result has no `usage`. For OpenAI and Claude, such a result no longer makes the whole batch fail. The batch adapter in memory now reports the usage of its calls.
