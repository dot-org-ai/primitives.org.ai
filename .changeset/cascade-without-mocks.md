---
'ai-props': minor
---

**Breaking:** a tier of `DurableCascadeExecutor` that uses `ctx.ai` fails when there is no AI binding. It got the text "mock response". A tier that calls `ctx.requestHumanReview()` fails when there is no handler. It got an invented `reviewId` with the status `pending-human`, although nobody was asked. After such a failure the cascade goes on to the next tier, and `run()` throws if none is left. Pass `ai` and `humanReviewHandler` to `run()`, or call `setAi()` and `setHumanReviewHandler()`.
