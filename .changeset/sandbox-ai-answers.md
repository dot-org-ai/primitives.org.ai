---
'ai-evaluate': minor
---

The `ai` of the sandbox no longer cuts answers off without a word.

- `generate()`, `chat()`, `complete()`, `extract()`, `classify()` and `summarize()` set no limit of their own (it was 1024, 50 or 256 tokens). Without `maxTokens`, the default of the model counts. `classify()` now follows `maxTokens` too.
- **Breaking:** they throw if the model stopped before the end of the answer, at its limit or because its context window is full.
