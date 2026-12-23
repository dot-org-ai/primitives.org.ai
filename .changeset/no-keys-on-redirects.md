---
'ai-providers': minor
---

**Security, Breaking:** a redirect no longer takes your keys to another host. `fetch()` removes only `authorization` on the way, so the other host got keys in `x-api-key`, `x-goog-api-key` and `cf-aig-authorization`, and the session token of AWS.

What you may have to change:

- **Set the final address** if your gateway or base URL redirects to another host or port. Such a call now fails, with an error that names both. Redirects on the same host, and from http to https there, still work.
- **Set a key that is not blank.** A key that is empty or only blanks now counts as missing, for every provider and for the gateway token. The call fails before any request with an error that names the variable, or uses the next source, such as the environment after the config. If your own server needs no key, set any text, such as `none`.
- **Set `CLOUDFLARE_API_TOKEN`** for Workers AI, also with a gateway token. Models with the ID `cloudflare:…` sent the word `gateway` as the token, so they failed. Now language models work, and embedding models ask the gateway at `/workers-ai/{model}` with both tokens; the model was missing in that address.
