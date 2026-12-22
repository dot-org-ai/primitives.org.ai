# autonomous-agents

## 2.6.0

### Minor Changes

- 3d6c270: Add Change, Decision and Setting to `business-as-code`, and AgentSession to `autonomous-agents`.

  `business-as-code/changes` opens a Change against base Versions, then merges or refuses it with an immutable Decision. The existing Decision Noun gains the fields this needs. `business-as-code/settings` resolves a value that a namespace sets, inherits or has locked. `autonomous-agents/session` records one run of an agent.

- 02b9c1c: Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
- f9a5c0c: Make the packages that depended on `org.ai` installable with npm again. `org.ai@0.0.1` on npm has `workspace:` ranges and no built files, so `npm install` failed for `ai-primitives`, `autonomous-agents`, `autonomous-startups`, `business-as-code`, `digital-tasks`, `digital-tools`, `digital-workers`, `human-in-the-loop` and `services-as-software`. No published package depends on `org.ai` now, and `human-in-the-loop` no longer lists it as a peer.

  `@org.ai/types` now has the types and functions that these packages used from `org.ai`: `Role`, `Team`, `Goal`, `KPI`, `OKR` and their related types, `createRole`, `createTeam`, `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`, `calculateProgress`, `calculateProgressPercent`, `isOnTrack` and `calculateGap`. If you import them from `org.ai`, import them from `@org.ai/types` instead. The exports of the other packages do not change.

- c49b804: Allow a `kpi` without a target or unit. Its `getProgress()` returns `null` instead of 0, so the return type is now `number | null`.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 6586652: **Breaking: hosts of the autonomous-agents service must change their configuration.** Until they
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

### Patch Changes

- 761d4a2: `approve()`, `executeApproval()` and `agent.approve()` no longer call a model. Each request paid for a generated approval form, discarded it and returned `pending`. They still return `pending` and never treat a model's output as a decision. To deliver a request and collect a decision, use `approve` from `digital-workers`.
- Updated dependencies [64af629]
- Updated dependencies [2a8ca34]
- Updated dependencies [d58d6a4]
- Updated dependencies [dac9384]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [cc04d88]
- Updated dependencies [43fe789]
- Updated dependencies [e96dd43]
- Updated dependencies [b786a06]
- Updated dependencies [eef4ee5]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [d9ea0f3]
- Updated dependencies [8c0eec4]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [169adcb]
- Updated dependencies [044f464]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [aec31c2]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [b2f5dc3]
- Updated dependencies [0361450]
- Updated dependencies [92fd785]
- Updated dependencies [1db5b80]
- Updated dependencies [e90137e]
- Updated dependencies [b8b2303]
  - ai-functions@2.6.0
  - digital-workers@2.6.0
  - digital-objects@1.2.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - digital-workers@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - digital-workers@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
  - ai-functions@2.3.0
  - digital-workers@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - digital-workers@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - digital-workers@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3
  - digital-workers@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - digital-workers@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.1
  - digital-workers@2.0.1
