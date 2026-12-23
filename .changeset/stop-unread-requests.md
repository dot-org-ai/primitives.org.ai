---
'ai-functions': minor
---

When all readers of a `.stream()` stopped, for example with `break`, and nobody waits for its `result`, its request to the model is cancelled. The model went on before, and its tokens were paid for although nobody read them. A budget counts an estimate for the part until then, or the real usage if it was already there.

This holds for `.stream()` of a template or a function. The stream of `streamText()` or `streamObject()` that you call yourself still needs an `abortSignal`.
