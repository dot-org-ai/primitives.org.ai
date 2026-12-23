---
'ai-functions': minor
---

**Breaking:** `AgenticLoop` gives the `stopReason` `'length'` when the last answer of the model was cut off at its limit of output tokens. The same holds for a full context window, if your `generate` passes on the new `rawFinishReason`. It was `'stop'`, as for a complete answer. The text is as before. A `switch` over all values of `stopReason` needs a case for it.
