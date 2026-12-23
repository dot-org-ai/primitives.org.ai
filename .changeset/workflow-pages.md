---
'ai-workflows': minor
---

`getAll()` takes `limit` and `offset`. Without them it returns every workflow with its history, which
can be too much for a large scope.

`emitToAll()` of hosted workflows reaches all workflows or none. An async `find()` can see a change
that is made while it runs.
