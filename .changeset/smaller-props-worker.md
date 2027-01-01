---
'ai-functions': minor
'ai-props': minor
---

`ai-props/worker` is much smaller, because it no longer reaches the code sandbox of `ai-functions`, which has a large WebAssembly file. The compressed upload of `wrangler deploy --minify` with `nodejs_compat` is 407 KB instead of 5,418 KB for the whole Worker, also as the `main` of a Worker, and 8 KB for one that uses only the cascades and the events.

It now also builds without `nodejs_compat`, but generating props with a model still needs that flag.

New: `ai-functions/generate` with `generateObject()`, `generateText()`, `streamObject()` and `streamText()`, with `OutputLimitError` and `cutOffReason()` to recognise an answer that was cut off, and with the other errors of ours that these functions throw: `BlockedAnswerError`, `BrokenStreamError` and `BudgetExceededError`. For code that needs only those.

**Breaking:** a test that mocks `ai-functions` to replace the model of `ai-props` must mock `ai-functions/generate` now. Change this before you run such a test: the old mock has no effect any more, so if the key of a provider is set, the test calls a real model, which costs money.
