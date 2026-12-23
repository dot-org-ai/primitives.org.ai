---
'ai-functions': minor
---

New entries `ai-functions/batch/openai`, `/anthropic`, `/google`, `/bedrock` and `/cloudflare`, and `/memory` for tests. Import the one of your provider to use its batch API, as the error of `createBatch()` says. The package did not export them, so `submit()` always failed, unless you registered an adapter of your own, and `.map()` never sent a batch.
