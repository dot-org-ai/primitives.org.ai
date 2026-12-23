---
'ai-functions': minor
---

The 23 text models that Workers AI runs and Cloudflare has a price for, such as `@cf/zai-org/glm-5.3`, now have that price, with that of cached tokens. 16 of them were unknown and counted $1 and $3 per million tokens with a warning. Five had the lower price of another host, such as `@cf/openai/gpt-oss-20b`, so a budget could stop too late. In a batch with `ai-functions/batch/cloudflare`, cached tokens now count at their price. In other calls to Workers AI, they still count as other input.
