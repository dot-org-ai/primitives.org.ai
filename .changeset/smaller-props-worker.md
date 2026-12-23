---
'ai-functions': minor
'ai-props': minor
---

`ai-props/worker` is smaller. Bundled and compressed, the whole Worker has 384 KB instead of 1,668 KB, because it no longer ships the code sandbox of `ai-functions`. A Worker that uses only the cascades and the events has 4 KB.

New: `ai-functions/generate` with `generateObject()`, `generateText()`, `streamObject()` and `streamText()`, for code that needs only those. A test that mocks `ai-functions` to replace the model of `ai-props` must mock `ai-functions/generate` now.
