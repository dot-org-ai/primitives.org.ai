---
'ai-functions': minor
'digital-workers': minor
---

**Security, Breaking:** `AI_GATEWAY_TOKEN` goes only to the gateway of `AI_GATEWAY_URL`, or to another gateway of the same account at Cloudflare.

- A batch of Google or Bedrock fails, and sends nothing, if `configureGoogleGenAI()` or `configureAWSBedrock()` has another `gatewayUrl` and no `gatewayToken`. That gateway got the token. Set its own `gatewayToken`. If `AI_GATEWAY_URL` is not the complete address of a gateway, the error says so.
- `image()` with the `gatewayUrl` of another account at `gateway.ai.cloudflare.com` no longer sends the token. Only the host was compared.
- If you used such a gateway and do not trust its owner, replace the token.
