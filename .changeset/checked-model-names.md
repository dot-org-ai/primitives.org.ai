---
'language-models': minor
'ai-providers': minor
'ai-functions': minor
'digital-workers': minor
---

**Security, Breaking:** the name of a model can no longer change the address of a request.

**What to do:** update if others can choose the model in your app. If they could before, also replace the token of your gateway, `CLOUDFLARE_API_TOKEN` and the key of Google, which could go to another address. The requests of `video()` have no key.

- **Refused before any request:** a name with `.` or `..` as a part, with a control character, or with one of `\`, `?`, `#` and `%`, where the name is in the address. The same holds for a name that is not a string. This is so for Google, Bedrock and Cloudflare in `ai-providers` and in the batches of `ai-functions`, and for `video()` of `digital-workers`.
- **Still allowed:** such a name for OpenAI, Anthropic, OpenRouter and `image()`, which send it only in the body. A server of your own can have names such as `./models/llama`.
- `ai-providers` and the batches of Google and Bedrock also send no key to an address outside of the base URL or gateway URL.
- `workersAIName()` of `language-models` throws for such a name on Workers AI, and so does `resolveWithProvider()`. The new `language-models/addresses` has the checks: `checkModelName()` and `checkAddress()`. Use them if you put a name in an address yourself.
