---
'ai-functions': minor
'ai-props': minor
---

`ai-props/worker` is much smaller, because it no longer reaches the code sandbox of `ai-functions`, which has a large WebAssembly file. The compressed upload of `wrangler deploy --minify` with `nodejs_compat` is 402 KB instead of 5,418 KB for the whole Worker, also as the `main` of a Worker, and 8 KB for one that uses only the cascades and the events.

It now also builds without `nodejs_compat`, but generating props with a model still needs that flag.

New: `ai-functions/generate` with `generateObject()`, `generateText()`, `streamObject()` and `streamText()`, for code that needs only those. A test that mocks `ai-functions` to replace the model of `ai-props` must mock `ai-functions/generate` now.
