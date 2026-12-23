---
'human-in-the-loop': minor
---

`HumanReviewStateDO` loads only open requests when it starts. It loaded all that it ever had. Closed ones are read from storage when you ask for them. `getQueueStats()` reads all of them each time, and so does `getQueue()`, unless its `status` filter names only open statuses.

The first start moves the closed requests to another place in storage, a few at a time. **If you go back to an older version after that, it does not find them:** `getRequest()` and `getDecision()` return `null` for a decided request until you use this version again. Nothing is lost.

With the new variable `HUMAN_REVIEW_RETENTION_DAYS`, a request is deleted with its decision and feedback once it has been closed for that many days. Without it, all are kept. Open requests are never deleted.
