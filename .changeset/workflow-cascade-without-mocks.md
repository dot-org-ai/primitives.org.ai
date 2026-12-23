---
'ai-workflows': minor
---

**Breaking:** a tier of `DurableStep.cascade()` that uses `ctx.ai` fails when there is no AI binding. It got the text "mock response". A tier that calls `ctx.requestHumanReview()` fails when there is no handler. It got an invented `reviewId` with the status `pending-human`, although nobody was asked. After such a failure the cascade goes on to the next tier, and `run()` throws `AllTiersFailed` if none is left. Pass `ai` and `humanReviewHandler` to `run()`, or call `setAi()` and `setHumanReviewHandler()`.

Cloudflare Workflows saves the result of each tier. A workflow instance that already saved such an invented result still gets it after a restart, so start a new instance.
