---
'digital-workers': minor
---

`consensus()` of the worker service records its `quorum` option in the task that it returns and that `getTaskStatus()` reads. It used to drop it. The service still does not count votes itself. A quorum that is not a whole number from 1 to the number of workers is refused.
