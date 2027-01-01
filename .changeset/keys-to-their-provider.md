---
'ai-providers': minor
'ai-functions': minor
---

**Security, Breaking:** the OpenAI key no longer goes to OpenRouter. Without `OPENROUTER_API_KEY`, a call to an OpenRouter model sent `OPENAI_API_KEY` to `openrouter.ai`. This includes `sonnet`, which `ai-functions` uses by default.

What you must do:

- **Replace the OpenAI key** if `OPENAI_API_KEY` was set and `OPENROUTER_API_KEY` was not, unless you had both `AI_GATEWAY_URL` and a gateway token (`AI_GATEWAY_TOKEN` or `DO_TOKEN`). OpenRouter, llm.do, or the gateway or base URL that you set may have received it. This also holds if you passed `openrouterApiKey: undefined`.
- **Set `OPENROUTER_API_KEY`**, or `AI_GATEWAY_URL` with a gateway token. Otherwise each call to an OpenRouter model fails before any request, with an `AI_LoadAPIKeyError` that names the variable. This also holds if you had put an OpenRouter key in `OPENAI_API_KEY`.
- **Set the provider's own key** if you use a gateway token together with a `baseUrls` entry on another host. That host received the gateway token; now it gets the provider's key, as without a gateway. If you do not control that host, replace the gateway token.

Also, registries with different llm.do addresses or tokens no longer share the connection of the first one. Which provider a model goes to has not changed.
