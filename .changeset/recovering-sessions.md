---
'digital-tasks': minor
'human-in-the-loop': minor
---

A connection to the task or review worker works again after its Durable Object was reset, for
example by a deployment. The call that fails is not repeated, because it may have had an effect.
Before, every later call on that connection failed too.

`new TaskServiceCore(env, grant)` and `new HumanReviewServiceCore(env, grant)` now throw
`missing_owner` at once if `TASK_STATE` or `HUMAN_REVIEW_STATE` is not bound.
