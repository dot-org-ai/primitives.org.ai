---
'digital-workers': minor
---

**Breaking:** `fanOut()`, `pipeline()`, `race()` and `consensus()` of the workers service throw if the task reaches no worker, for example because none of them exists. They returned a task with the status `running`. If `fanOut()`, `race()` or `consensus()` reaches only some of the workers, the `errors` of the task name the others.
