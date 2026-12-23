---
'ai-providers': minor
---

**Security, Breaking:** the OpenAI key no longer goes to OpenRouter. Without `OPENROUTER_API_KEY`, a call to an OpenRouter model, which includes `sonnet`, sent `OPENAI_API_KEY` to `openrouter.ai`.

What you must do:

- **Replace the OpenAI key** if you used `ai-providers` with `OPENAI_API_KEY` set, without `OPENROUTER_API_KEY` and without a gateway token. OpenRouter, or the gateway or base URL that you set for it, may have received it.
- **Set `OPENROUTER_API_KEY`**, or `AI_GATEWAY_URL` with `AI_GATEWAY_TOKEN`. Otherwise each call to an OpenRouter model fails before any request, with an `AI_LoadAPIKeyError` that names the variable. This also holds if you had put an OpenRouter key in `OPENAI_API_KEY`.
- **Set the provider's own key** if you use a gateway token together with a `baseUrls` entry on another host. That host received the gateway token; now it gets the provider's key, as without a gateway. If you do not control that host, replace the gateway token.

Also, registries with different llm.do addresses or tokens no longer share the connection of the first one. Which provider a model goes to has not changed.
