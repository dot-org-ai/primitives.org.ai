---
'autonomous-agents': minor
---

**Breaking: hosts of the autonomous-agents service must change their configuration.** Until they
do, `AgentService` refuses every connection. Before deploying:

1. Set the `AGENT_SCOPE` variable to
   `{ "tenant": "...", "env": "...", "ns": "...", "branch": "...", "variant": "..." }`.
2. Bind `AGENT_STATE` to the new `AgentStateDO` class, and export that class from your Worker if
   you have your own entry file. `AGENT_STATE` was declared before but never used.
3. Add a migration with `"new_sqlite_classes": ["AgentStateDO"]`.
4. If you construct `AgentServiceCore` yourself, pass a grant as its second argument:
   `new AgentServiceCore(env, { scope, authorize })`. Take the scope from configuration or a
   verified session, never from a request. A deployment with several tenants must do this for
   each caller, because `AgentService` serves one scope.

Code that only imports `agentAsWorker` needs no change.

**Security fix:** all callers of one deployment shared the agents in its memory, so each could
list, change and terminate the agents of the others and read their goals and memory. Each scope
now has its own Durable Object. An optional `authorize` check runs before every operation and
again when a model has answered.

Data now survives a restart. Earlier data existed only in memory, so there is nothing to
migrate, and it is gone after the deployment, as after any restart before.

Work that is running no longer undoes changes made in the meantime: a terminated agent stays
terminated, and a plan that is replaced during `executePlan()` stops with an error. If access is
revoked while a model runs, the caller gets `scope_denied`, the agent becomes `idle` again, and
the step and plan it was executing become `failed`.
