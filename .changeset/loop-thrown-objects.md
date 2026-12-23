---
'ai-functions': minor
---

If a tool of `AgenticLoop` throws, the model gets the message of what was thrown, or its `error` text, with a short `code` and `status`. This holds for an `Error` and for any other object, which was `[object Object]` before. The model gets no other field, because it can hold a secret such as a request header, and at most 1,000 characters.
