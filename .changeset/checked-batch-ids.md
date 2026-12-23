---
'ai-functions': minor
'language-models': minor
---

**Security, Breaking:** the batches of OpenAI and Anthropic refuse an ID that could change the address of a request, before any request: one with `/`, `\`, `?`, `#`, `%` or a control character, or `.` and `..`. No batch has such an ID.

`language-models/addresses` has `changesAddress()` for this.
