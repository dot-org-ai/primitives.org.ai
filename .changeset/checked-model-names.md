---
'language-models': minor
'ai-providers': minor
'ai-functions': minor
'digital-workers': minor
---

**Security, Breaking:** the name of a model can no longer change the address of a request. Update if users of your app can choose the model.

- A name with `.` or `..` as a part, with a control character, or with one of `\`, `?`, `#` and `%` is refused before any request. No model has such a name. This holds for language models, embeddings and images of `ai-providers`, its worker, the batches of `ai-functions`, and `image()` and `video()` of `digital-workers`.
- `ai-providers` and the batches of Google and Bedrock also send no key to an address outside of the base URL or gateway URL.
- `resolveWithProvider()` and `workersAIName()` of `language-models` throw for such a name. The new `language-models/addresses` has the checks: `checkModelName()` and `checkAddress()`.
