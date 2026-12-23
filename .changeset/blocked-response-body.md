---
'ai-functions': minor
---

**Breaking:** the body of `toTextStreamResponse()` of `streamText()` fails after the text that there is, when a filter or a guardrail blocked the answer, the model refused, or the stream broke off. It ended normally, so an HTTP client took a part for the answer. The status is as before, because it goes out before the text.

Two things of the AI SDK still end normally then: `fullStream`, and the other response methods, such as `toUIMessageStreamResponse()` and `pipeTextStreamToResponse()`. There, look at `finishReason`, which is `error` for a stream that broke off. For a blocked answer, `text` of the result rejects.
