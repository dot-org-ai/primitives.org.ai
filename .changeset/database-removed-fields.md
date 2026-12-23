---
'ai-database': minor
---

**Behavior change:** the migration steps `removeField` and `renameField` remove the old field from the records. They set it to `null`. Records that an earlier migration changed keep their `null`.

`get()` of `createWorkerProvider()` returns `$type`, as `list()` and every other provider do.
