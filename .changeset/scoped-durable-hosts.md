---
"digital-objects": minor
"digital-tasks": minor
"human-in-the-loop": minor
---

Give every tenant, environment, namespace, branch and variant its own task and
review Durable Object. Previously all callers of the task worker shared one
object named `global`, and all callers of the review worker shared one map in
memory. `digital-objects/scope` exports the scope type, its unambiguous
encoding and the grant that hosts supply.

**Action required for the task worker.** `TaskService` now refuses connections
until the `TASK_SCOPE` variable names its scope. `TaskServiceCore` requires a
grant as its second argument, `new TaskServiceCore(env, { scope, authorize })`.
Take the scope from configuration or a verified session, never from a request.

Existing tasks stay in the `global` object. While it holds any, every operation
fails until `TASK_GLOBAL_SCOPE` names their owner. For a single tenant, set it
to the same value as `TASK_SCOPE` and no data moves. For an object that several
tenants shared, set it to a scope no tenant holds, then recreate each task under
its owner. The digital-tasks README describes both paths.

**Action required for the review worker.** Set `HUMAN_REVIEW_SCOPE`, bind
`HUMAN_REVIEW_STATE` to the new `HumanReviewStateDO` class and apply the `v2`
migration. `HumanReviewServiceCore` requires a grant in the same way. Reviews
now survive a restart. Earlier reviews existed only in memory, so there is
nothing to migrate.

Late results are refused. After a task is retried, `complete`, `fail` and
`updateProgress` accept only its current attempt. The connection that started
the task supplies the attempt itself. Other connections pass `{ attempt }`.
Only a current assignee can decide an assigned review, and a decided review
cannot be reopened. An optional `authorize` check runs before every operation,
so revoking access also stops connections that are already open.
