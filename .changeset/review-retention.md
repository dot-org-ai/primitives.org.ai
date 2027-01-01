---
'human-in-the-loop': minor
---

`HumanReviewStateDO` can delete old requests. With the new variable `HUMAN_REVIEW_RETENTION_DAYS`, a request is deleted with its decision and feedback once it has been closed for that many days, or up to a day later. Without it, all are kept, as before. Open requests are never deleted.

It applies to a scope from the next call to it, also after you went back to an older version, which does not delete, and then to this one again.
