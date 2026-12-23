---
'digital-workers': minor
---

**Security, Breaking:** `image()` sends `OPENAI_API_KEY` only to OpenAI. It went with every image request, so your gateway also got it on the paths for Stability, Flux, Midjourney and upscaling, and could pass it on.

What you must do:

- **Replace the OpenAI key** if it was set while you made images with other models or used `image.upscale()`, and you do not trust each host behind your gateway.
- **Let the gateway supply the key** of each other provider. These requests now have only `AI_GATEWAY_TOKEN`, so they fail if your gateway relied on the OpenAI key.
- **Write `openai/gpt-image-1`**, not `gpt-image-1`. Only `dall-e…` and `openai/…` models take the OpenAI path of a gateway. If the gateway is `api.openai.com` itself, each model still gets the key.
- **`AI_GATEWAY_TOKEN` goes only to the host of `AI_GATEWAY_URL`** if that is set. A `gatewayUrl` option on another host no longer gets it.
- **Set the final address of your gateway.** `image()` follows no redirect of it, because the other host would get the token.

`notify()` prints a notification that it could not send for lack of a transport. The line no longer has the `secret` of a webhook contact or the `botToken` of a Slack contact, only the address, and of a web address only the host. If you keep such logs, replace those secrets.
