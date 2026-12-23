---
'ai-functions': minor
---

**Security, Breaking:** batches keep the keys of Google and Anthropic at the host you configured.

What you must change, or the batches fail:

- **If a proxy as `baseUrl` reads `?key=`** for Google, let it read the header `x-goog-api-key`.
- **If your `baseUrl` or gateway redirects**, set the final address.

What is different:

- **Google:** the key is in the header `x-goog-api-key` and no longer in the address, which ends up in logs. If you log the addresses of requests, replace the key.
- **Anthropic:** the key went to whatever host the answer named for the results. Now only the host of the `baseUrl` gets it, and results on another host are fetched without it. With a proxy as `baseUrl`, results at `api.anthropic.com` are fetched through the proxy, at `/messages/batches/{id}/results`.
- **Redirects:** requests to Google, Anthropic, Cloudflare and Bedrock follow none, because the other host would get the key or token. There are two exceptions. The results of Anthropic follow one, without the key. The upload of `createBedrockBatchJob()` to S3 follows them with its signed headers, because S3 redirects requests for a new bucket to its region.
