---
'language-models': minor
'ai-providers': minor
'ai-functions': minor
---

A model on Cloudflare Workers AI is known by each form of its name: `@cf/…`, `@hf/…`, and both after `workers-ai/`, `workers-ai:`, `cloudflare/` or `cloudflare:`.

- `model()` and `embeddingModel()` of `ai-providers` ask Cloudflare for it. Only `cloudflare:` did so before; `model()` sent the others to OpenRouter. The models need `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.
- Batches with the provider `cloudflare` send `@hf/…` to Workers AI and not to OpenAI.
- `resolveWithProvider()` gives the provider `cloudflare` and the name without the prefix.
- `workersAIName()` is new, also in `language-models/workers-ai` without the list of models.

Breaking: `workers-ai/meta/x` throws, because Workers AI has no model with such a name. Write `workers-ai/@cf/meta/x`.
