---
'digital-workers': minor
---

**Breaking:** `fanOut()`, `pipeline()`, `race()` and `consensus()` of the workers service throw if the task reaches no worker, for example because none of them exists. They returned a task with the status `running`. If only some of the workers get the task, its `errors` name the others.
