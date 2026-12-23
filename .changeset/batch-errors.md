---
'ai-functions': minor
---

A batch that fails after it was sent no longer ends the Node process with an unhandled rejection when the caller catches the error. Its queue also sends the `error` event then, without a `complete` event after it, and its items are `failed`. They stayed `pending`. If you use none of `completion`, `wait()` and the `error` event, there is still an unhandled rejection. After an auto-submit, where nobody has the `completion`, the error is logged.

- An error of a handler that `batch.on()` got is logged, and the other handlers still get the event. It ended the process. If it was a handler of `error`, the error of the batch is logged too.
- A failed `BatchResult` can have the original error as `cause`. The adapter in memory gives it, so a budget that runs out in such a batch is a `BudgetExceededError` in `.map()` too.
