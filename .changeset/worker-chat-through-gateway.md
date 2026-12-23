---
'ai-providers': minor
---

**Breaking:** the worker sends a language model of Workers AI through the gateway of `AI_GATEWAY_URL`, as it does an embedding. Such calls were missing from the log of the gateway, and its limits did not count them. Now they come under the limits and settings of the gateway.

- It does this for a gateway at `gateway.ai.cloudflare.com` of the account in `CLOUDFLARE_ACCOUNT_ID`. With any other `AI_GATEWAY_URL` the calls still go straight to Workers AI.
- The calls go to `api.cloudflare.com` with the header `cf-aig-gateway-id`, so only `CLOUDFLARE_API_TOKEN` is sent, not the gateway token. The gateway must exist.
- `AI_GATEWAY_URL` wins over `CLOUDFLARE_AI_GATEWAY`.
- `cloudflareLanguageModel()` has the option `gatewayId` for this.
