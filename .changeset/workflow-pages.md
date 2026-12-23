---
'ai-workflows': minor
---

- `getAll()` takes `limit` and `offset`. Without them it still returns every workflow with its
  history, which can be too much for a large scope. An earlier `WorkflowStateDO` ignores them, so
  update its Worker first.
- `find()` and `emitToAll()` of hosted workflows read a part of the scope at a time. `emitToAll()`
  still reaches all workflows or none. An async `find()` can see a change that is made while it runs.
- `retry()` of a hosted workflow keeps the failure until its outcome is stored. Before, if another
  call was stored meanwhile and the outcome was not, the failure could not be retried again. If
  another call was refused meanwhile, the failure stayed listed as unresolved.
