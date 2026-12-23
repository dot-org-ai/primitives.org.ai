---
'ai-functions': minor
---

**Breaking:** `AgenticLoop` gives the new `stopReason` `'content_filter'` when a filter or a guardrail blocked the last answer, or the model refused. Your `generate` says so with `finishReason: 'content_filter'`, or with the reason of the provider in `rawFinishReason`, such as `refusal` or `SAFETY`. It was `'stop'`, as for a normal answer. A `switch` over all values of `stopReason` needs a case for it.

An answer with `finishReason: 'error'`, or one that the provider calls malformed, gives `'error'`. It was `'stop'` too. The text is as before.
