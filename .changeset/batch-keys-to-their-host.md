---
'ai-functions': minor
---

**Security:** batches keep the keys of Google and Anthropic at the host you configured.

- **Google:** the key is in the header `x-goog-api-key` and no longer in the address, which ends up in logs. If you set a `baseUrl` with a proxy that reads `?key=`, it must read the header. If you log the addresses of requests, replace the key.
- **Anthropic:** the key went to whatever host the answer named for the results. Now only the host of the `baseUrl` gets it, and results on another host are fetched without it. With a proxy as `baseUrl`, results at `api.anthropic.com` are fetched through the proxy, at `/messages/batches/{id}/results`.
- **Redirects:** requests to Google, Anthropic, Cloudflare and Bedrock follow none, because the other host would get the key or token. If your `baseUrl` or gateway redirects, set the final address. Only the results of Anthropic follow one, without the key.
