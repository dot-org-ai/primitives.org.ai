---
'ai-functions': minor
---

Budgets count what Cloudflare asks for `@cf/openai/gpt-oss-120b`, $0.35 per million input tokens and $0.75 per million output tokens, not the price of a cheaper host of the same model. A `maxCost` can stop these calls earlier than before.
