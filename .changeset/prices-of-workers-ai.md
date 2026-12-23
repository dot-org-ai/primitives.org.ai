---
'ai-functions': minor
---

Models on Workers AI, such as `@cf/moonshotai/kimi-k2.6`, now have the prices of Cloudflare, with those of cached tokens. Most were unknown and counted $1 and $3 per million tokens with a warning. Others had the lower price of another host, so a budget could stop too late. In a batch with `ai-functions/batch/cloudflare`, cached tokens now count at their price. In other calls to Workers AI, they still count as other input.
