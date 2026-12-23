---
'language-models': minor
'ai-providers': minor
'ai-functions': minor
'digital-workers': minor
---

**Security:** a second check of the address of a request with a key. Since 2.6.0, the name of a model cannot change this address. The notes of 2.6.0 say which names are refused, and which keys to replace if others could choose the model.

- `ai-providers` and the batches of Google and Bedrock now also send no key to an address outside of the base URL or gateway URL, whatever the reason. `video()` of `digital-workers` sends nothing outside of its gateway.
- **Breaking:** batches with the provider `cloudflare` refuse the same names as those of Google and Bedrock.
- **Breaking:** `resolveWithProvider()` of `language-models` throws for such a name on Workers AI, such as one that starts with `@cf/`. For other names it does not check this.
- The new `language-models/addresses` has the checks: `checkModelName()` and `checkAddress()`. Use them if you put a name in an address yourself.
