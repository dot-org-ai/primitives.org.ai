---
'ai-database': minor
---

`deferUntil` of a `DurablePromise` delays the work until that time. It was only saved, and the work began at once. A promise with the priority `batch` joins the batch at that time, so an earlier `flush()` does not wait for it. `cancel()` ends the wait. A date that is not valid throws.

The wait is a timer in memory. If the process ends before, the work is not done, and the action stays `pending`. In Workers the timer ends with the request or the Durable Object, so use an alarm or a Workflow for a long wait there.
