---
'ai-functions': minor
---

**Breaking:** an answer that a filter or a guardrail blocked, or that the model refused, throws the new `BlockedAnswerError`. It passed as an answer, with the text before the filter or no text at all. This holds for `generateText()`, `generateObject()`, `streamText()`, `streamObject()`, the templates and `.map()`, as for batches.

- **The error** has the `text` until then, the `reason` of the provider, such as `content_filter`, `SAFETY`, `refusal` or `guardrail_intervened`, and the `usage`. In `.map()` it has the `results` of the other items. It is not worth a new try, so `withRetry()` makes none.
- **A stream** gives its parts first and ends with the error. `text` of `streamText()` rejects with it.
- **A refusal of OpenAI** counts too. It came as an empty text with a normal end.
- **A guardrail of Bedrock that only masks values** gives its answer if the response has a trace that says so. Without a trace, such an answer fails, because it looks like a blocked one. A masked answer that was cut off as well passes, because Bedrock does not say that it was cut off.
- **A malformed answer**, such as `malformed_model_output` of Bedrock, throws an error that is worth a new try, if the provider package tells of it.
- `cacheMiddleware()` does not keep these answers. `withBudget()` counts them, because they are paid for. It cannot count a refusal of the OpenAI Responses API outside a stream, because the provider package fails on such a response before it gives the usage.
