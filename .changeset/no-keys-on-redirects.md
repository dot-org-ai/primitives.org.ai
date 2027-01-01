---
'ai-providers': minor
---

**Security, Breaking:** a redirect no longer takes your keys to another host. `fetch()` removes only `authorization` on the way, so the other host got keys in `x-api-key`, `x-goog-api-key` and `cf-aig-authorization`, and the session token of AWS.

What you may have to change:

- **Set the final address** if your gateway or base URL redirects to another host or port. Such a call now fails, with an error that names both. Redirects on the same host, and from http to https there, still work, but not in a browser: it does not tell where a redirect goes, so there every one fails.
- **Set a key that is not blank.** With a key that is empty or only blanks the call now fails before any request, with an error that names the setting and the variable. If your own server needs no key, set any text, such as `none`. Only at the provider's own address does a blank key in the config give way to the environment variable. With a base URL, a gateway or llm.do it does not, so that server never gets a key that you left blank.
- **Set a gateway token that is not only blanks.** With such a token the calls through the gateway now fail before any request. In the environment and in the worker, `DO_TOKEN` is used if `AI_GATEWAY_TOKEN` has only blanks. An empty token still means a gateway without a token, which gets the key of the provider.
- **Set `CLOUDFLARE_API_TOKEN`** for Workers AI, also with a gateway token. Models with the ID `cloudflare:…` sent the word `gateway` as the token, so they failed. Now language models send the token of Cloudflare. They go to Cloudflare directly, or through the gateway that `CLOUDFLARE_AI_GATEWAY` names. That gateway also gets your gateway token, as `cf-aig-authorization`, if `AI_GATEWAY_URL` starts with `https://gateway.ai.cloudflare.com/v1/` and your `CLOUDFLARE_ACCOUNT_ID`; otherwise a gateway with authentication refuses the call. If you call `cloudflareLanguageModel()` yourself, pass `gatewayToken`. Embedding models ask the gateway of `AI_GATEWAY_URL` at `/workers-ai/{model}` with both tokens; the model was missing in that address.
