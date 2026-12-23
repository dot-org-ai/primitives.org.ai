---
'ai-providers': minor
---

**Security, Breaking:** the gateway token goes only to gateways of its own account. All accounts of Cloudflare share the host `gateway.ai.cloudflare.com`, and only the host was compared.

- A `baseUrls` entry for the gateway of another account gets the key of the provider, not the token of `AI_GATEWAY_URL`. If you have such an entry, replace the token, and set the key of that provider. Another gateway of the same account still gets the token.
- An embedding of Workers AI goes straight to `api.cloudflare.com` if `AI_GATEWAY_URL` is the gateway of another account than `CLOUDFLARE_ACCOUNT_ID`. That gateway got your `CLOUDFLARE_API_TOKEN`. If you do not trust its owner, replace the token.
