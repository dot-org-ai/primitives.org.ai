---
'ai-functions': minor
---

**Security, Breaking:** batches keep the keys of Google and Anthropic at the host you configured.

What you must change, or the batches fail:

- **If a proxy as `baseUrl` reads `?key=`** for Google, let it read the header `x-goog-api-key`.
- **If your `baseUrl` or gateway redirects**, set the final address.
- **If the S3 bucket of a Bedrock batch is in another region**, set `region` or `AWS_REGION` to it.
- **If your gateway token has only blanks**, set a real one. The Google and Bedrock batches that go through the gateway now fail before any request.

What is different:

- **Google:** the key is in the header `x-goog-api-key` and no longer in the address, which ends up in logs. If you log the addresses of requests, replace the key.
- **Anthropic:** the key went to whatever host the answer named for the results. Now only the host of the `baseUrl` gets it, and results on another host are fetched without it. With a proxy as `baseUrl`, results at `api.anthropic.com` are fetched through the proxy, at `/messages/batches/{id}/results`.
- **Redirects:** requests to Google, Anthropic, Cloudflare and Bedrock follow none, because the other host would get the key or token. Only the results of Anthropic follow one, without the key. When S3 redirects the upload of `createBedrockBatchJob()`, the error names the region that S3 gives.
