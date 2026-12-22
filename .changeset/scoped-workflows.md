---
"ai-workflows": minor
---

**Breaking: hosts of the ai-workflows service must change their configuration.** Until they do,
`WorkflowService` refuses every connection. Before deploying:

1. Set the `WORKFLOW_SCOPE` variable to
   `{ "tenant": "...", "env": "...", "ns": "...", "branch": "...", "variant": "..." }`.
2. Bind `WORKFLOW_STATE` to the new `WorkflowStateDO` class, and export that class from your
   Worker if you have your own entry file.
3. Add a migration with `"new_sqlite_classes": ["WorkflowStateDO"]`.
4. A deployment with several tenants must construct
   `new WorkflowServiceSession(env, { scope, authorize })` for each caller, because
   `WorkflowService` serves one scope. Take the scope from configuration or a verified session,
   never from a request.
5. If you return `new WorkflowServiceCore(database)` to clients yourself, give each tenant its own
   database. The methods for persisted state reach everything in it.

**Breaking for code that uses `WorkflowServiceCore` directly:**

- Each instance now has its own workflows. Before, all instances in a process shared them. Keep
  one instance if several parts of your code need the same workflows.
- `sendGlobal`, `registerGlobalEvent`, `getGlobalEventHandlers`, `clearGlobalEventHandlers`,
  `registerGlobalSchedule`, `getGlobalScheduleHandlers` and `clearGlobalScheduleHandlers` are
  gone, because they reached the whole process. Import `send`, `on`, `every` and their helpers
  from `ai-workflows` instead.

**Security fix:** all callers of one deployment shared the workflows in its memory, so each could
list, read, change and destroy the workflows of the others, or send events into them with
`emitToAll()`. Each scope now has its own Durable Object, and `emitToAll()` and `clear()` reach
only that scope. An optional `authorize` check runs before every operation and before a
listener receives an event.

`WorkflowService.open()` returns a `WorkflowServiceSession`. It leaves out `createWithSetup`,
`registerWorkflow` and `createTestContext`, whose functions never worked from another Worker,
and `getStateAdapter` and the methods for persisted state, which always failed there because the
service has no database.

Hosted workflows still live in memory and end when the object is evicted or redeployed. Workflow
IDs are now random.
