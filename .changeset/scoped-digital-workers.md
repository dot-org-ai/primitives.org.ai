---
"digital-workers": minor
---

**Breaking: hosts of the digital-workers service must change their configuration.** Until they
do, `DigitalWorkersService` refuses every connection. Before deploying:

1. Set the `WORKER_SCOPE` variable to
   `{ "tenant": "...", "env": "...", "ns": "...", "branch": "...", "variant": "..." }`.
2. Bind `WORKER_STATE` to the new `WorkerStateDO` class, and export that class from your
   Worker if you have your own entry file.
3. Add a migration with `"new_sqlite_classes": ["WorkerStateDO"]`.
4. If you construct `DigitalWorkersServiceCore` yourself, pass a grant as its second argument:
   `new DigitalWorkersServiceCore(env, { scope, authorize })`. Take the scope from configuration
   or a verified session, never from a request. A deployment with several tenants must do this
   for each caller, because `DigitalWorkersService` serves one scope.

**Security fix:** all callers of one deployment shared the workers, messages and tasks in its
memory, so each could list and terminate the workers of the others and read their messages.
Each scope now has its own Durable Object. An optional `authorize` check runs before every
operation, including `notify()`, `decide()` and `askAI()`, which store nothing.

Data now survives a restart. Earlier data existed only in memory, so there is nothing to
migrate, and it is gone after the deployment, as after any restart before.
