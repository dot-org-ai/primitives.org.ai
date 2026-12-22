# human-in-the-loop

## 2.6.0

### Minor Changes

- 4af7814: **Security fix** for the review worker (`HumanReviewServiceCore`, `HumanReviewStateDO`):

  - `updateStatus()` no longer accepts `completed` or `rejected`. It could mark a review completed without a decision, and without a check of the reviewer. Reviews that it already marked completed without a decision cannot be told apart from approved ones by their status, and are not corrected: look for completed reviews without a decision. **Call `approve()` or `reject()` instead**, for tasks and questions too. Any other unknown status is also refused.
  - `requestReview()`, `assign()` and `escalate()` refuse an empty reviewer. An empty list let anyone decide. A review that was stored with an empty list can be decided by nobody until it is assigned.
  - A cancelled or timed out review can no longer be approved, rejected, assigned, escalated or reopened.
  - `requestReview()` ignored `timeout`. It now sets `expiresAt`, and from that time the review reads as `timeout` and cannot be decided.
  - `approve()` and `reject()` require a `decidedBy`.

- 1eb9149: **Security fix:** escalating a request no longer reopens one that is already decided.

  - `HumanManager.escalateRequest()` and both in-memory stores throw when the request is completed, rejected or cancelled. A request that has only timed out can still be escalated.
  - Both in-memory stores check and write in one step, so only one of several decisions made at the same moment succeeds.
  - A store from the host may let an escalation or a timeout overwrite a decision made at the same moment. The manager then restores the decision, if the store returned the updated record with a new `completedAt`. So **set `completedAt` with every decision in your own `HumanStore`**, and check the status in the same transaction as the write. Only the store can prevent every such race. When the manager can tell that a request was closed but not how, it marks it as cancelled.
  - A request with a `timeout` that was rejected or cancelled while its caller waited was marked as timed out, or escalated with `autoEscalate`. It now keeps its status.
  - `completeRequest()` and `rejectRequest()` accept `{ respondedBy }` as a third argument, and refuse anyone who is not the current assignee. The in-memory stores record it. **Pass it with every answer.** Without it, the person who was asked before an escalation can still answer.
  - `approve()`, `ask()`, `do()`, `decide()` and `review()` look for an answer again after the timeout, and once more after they mark or escalate the request. An answer that was accepted before the timeout is returned instead of a timeout error, unless the store takes longer than a second to show it. A store that does not answer delays the error by at most that second for each look.
  - They return an empty answer, such as `''` or `false`, instead of waiting for another, and stop polling after the timeout.
  - When somebody escalates a request while its caller waits, the caller still gets the timeout error at the original time, unless the new assignee has answered by then. The request stays open for the new assignee.

- 02b9c1c: Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
- f9a5c0c: Make the packages that depended on `org.ai` installable with npm again. `org.ai@0.0.1` on npm has `workspace:` ranges and no built files, so `npm install` failed for `ai-primitives`, `autonomous-agents`, `autonomous-startups`, `business-as-code`, `digital-tasks`, `digital-tools`, `digital-workers`, `human-in-the-loop` and `services-as-software`. No published package depends on `org.ai` now, and `human-in-the-loop` no longer lists it as a peer.

  `@org.ai/types` now has the types and functions that these packages used from `org.ai`: `Role`, `Team`, `Goal`, `KPI`, `OKR` and their related types, `createRole`, `createTeam`, `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`, `calculateProgress`, `calculateProgressPercent`, `isOnTrack` and `calculateGap`. If you import them from `org.ai`, import them from `@org.ai/types` instead. The exports of the other packages do not change.

- 169adcb: **Security fix:** a response at or after the deadline no longer decides a request.

  - `digital-workers`: `HumanRequestProcessor` checked deadlines only in a background task, and only with an `onTimeout` callback. Every response is now checked. A late one expires the request, calls `onTimeout` and returns `success: false`.
  - `human-in-the-loop`: `completeRequest()` and `rejectRequest()`, and both in-memory stores, throw when the timeout has passed or the request is already completed, rejected, cancelled or timed out. Every escalation starts the timeout again, recorded in the new `escalatedAt`. **Requests that were escalated before this release have no `escalatedAt`**, so their timeout runs from their creation and has usually passed. Escalate them again to reopen them.
  - `human-in-the-loop`: `personAsWorker()` throws when the answer comes at or after the `timeout` of the call. A `timeout` of 0 means no limit. Lifecycle items have a new optional `expiresAt`, after which they cannot be resolved. `slaDeadline` stays a target that does not refuse responses.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 2d24a4f: A connection to the task or review worker works again after its Durable Object was reset, for
  example by a deployment. The call that fails is not repeated, because it may have had an effect.
  Before, every later call on that connection failed too.

  `new TaskServiceCore(env, grant)` and `new HumanReviewServiceCore(env, grant)` now throw
  `missing_owner` at once if `TASK_STATE` or `HUMAN_REVIEW_STATE` is not bound.

- 03870f5: Give every tenant, environment, namespace, branch and variant its own task and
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

### Patch Changes

- d58d6a4: **Security fix:** a refusal can no longer approve a request. `parseApprovalReply`
  approved any reply whose first line contained "approve", "yes", "ok" or "lgtm",
  so "I do not approve", "not ok" and "approved?" all authorized the action.

  A reply now approves or refuses only when it says so clearly. A conditional,
  mixed, questioning, empty or unrecognized reply is no decision:
  `isApprovalResponse` is false and `approved` is absent, so ask the person again.
  One greeting line is skipped.

  The line with the decision approves only when it holds a decision and plain
  courtesies, such as "Approved, thanks". "Approved, the blue one" is no decision.
  The lines after it stay as `notes`. They cancel an approval when they contain a word
  that usually limits or reverses one, but no parser recognizes every condition, so
  show `notes` to a person before acting on the approval.

  Only text above the first sign of a quoted or forwarded message can approve. The
  requester wrote the quoted text, and a mail client that wraps long lines leaves parts
  of it without a quote mark. Text below that sign, and struck-out or hidden HTML, can
  stop an approval but never give one. **A decision written below the quote no longer
  counts**, so ask that person to write it at the top.

  Every line without a quote mark is checked for conditions and kept in `notes`, also one
  that looks like a mail header or a signature, or repeats the request. The one exception
  is a full copy of the request below a quote sign, as Outlook makes. Legal footers are
  kept in `notes` but do not stop an approval. In quoted mail headers, email addresses and
  the names of the sender and recipient do not count as conditions.

  `parseApprovalReply(email, { sent })` and `parseReply(email, { sent })` accept the email
  that was sent, so that its words never approve and its full copy is recognized.
  `HumanRequestProcessor` does this itself. Without `sent`, a condition or question in a
  request that Outlook quotes stops the approval. A body longer than 200,000 characters gives no decision.

  Request and notification emails now escape the keys and values of `context` and
  `metadata`, which were inserted into the HTML unchanged.

  `HumanRequestProcessor.handleWebhook` applies the same rule and leaves the request
  pending when there is no decision, where it used to record a rejection. It also
  refuses an email reply that is not from the address that was asked, or that names
  another request, and an approval response whose `approved` is not a boolean. The
  From header can be forged, so an email reply also needs `verifiedDomain`, the domain that
  passed DMARC. For a group address or a delegate, name each person in `responders`.

  `EmailTransport.toApprovalResult` throws when the reply contains no decision, where
  it used to return a rejection. An email that names two request IDs now yields none.
  Requests sent by `approve()` carry the ID that it reports, on email and Slack.

  `EvaluatorPanel` approved any prose answer that did not start with "reject" or
  "no". It now follows the rule above and otherwise rejects, so a reviewer who answers in
  prose must give the reason on the next line: "approve", then "Clear and complete." Decision
  analytics no longer count "disapproved" or "not approved" as approvals.

  New export: `readApprovalDecision(text)` in `digital-workers`.

- e28f57f: Document `defineRole`, `defineTeam` and `defineGoals` in place of the removed `Role`, `Team` and `Goals` functions.
- Updated dependencies [64af629]
- Updated dependencies [2a8ca34]
- Updated dependencies [cf1a6e4]
- Updated dependencies [d58d6a4]
- Updated dependencies [dac9384]
- Updated dependencies [65d47e5]
- Updated dependencies [613b239]
- Updated dependencies [35073c1]
- Updated dependencies [cc04d88]
- Updated dependencies [70363e7]
- Updated dependencies [0b6cc3d]
- Updated dependencies [f447d4f]
- Updated dependencies [4651296]
- Updated dependencies [43fe789]
- Updated dependencies [3d6c270]
- Updated dependencies [2e55472]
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
- Updated dependencies [4b60871]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [09f2686]
- Updated dependencies [f5a9460]
- Updated dependencies [2d24a4f]
- Updated dependencies [586409b]
- Updated dependencies [aec31c2]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [65e9d93]
- Updated dependencies [b2f5dc3]
- Updated dependencies [4b19a21]
- Updated dependencies [0361450]
- Updated dependencies [92fd785]
- Updated dependencies [83ab7a0]
- Updated dependencies [1db5b80]
- Updated dependencies [e90137e]
- Updated dependencies [b8b2303]
  - ai-functions@2.6.0
  - business-as-code@2.6.0
  - digital-workers@2.6.0
  - digital-objects@1.2.0
  - digital-tasks@2.6.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - business-as-code@2.5.0
  - digital-tasks@2.5.0
  - digital-workers@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
- Updated dependencies [d30c2e8]
  - ai-functions@2.4.0
  - business-as-code@2.4.0
  - digital-tasks@2.4.0
  - digital-workers@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
  - ai-functions@2.3.0
  - business-as-code@2.3.0
  - digital-tasks@2.3.0
  - digital-workers@2.3.0

## 2.2.2

fix: expose lifecycle subpath exports (request-lifecycle, escalation-engine, lifecycle-store, lifecycle-channel-adapter) so consumers can import them. The main entry still requires `org.ai` and remains unusable for consumers that don't depend on org.ai — use the lifecycle subpaths.

## 2.2.1

- fix: pin `ai-functions`, `business-as-code`, `digital-tasks`, `digital-workers` to `^2.1.3` — 2.2.0 referenced in-tree versions (2.2.0/2.1.4) that were not yet published to npm, causing `npm install` to exit non-zero.
- fix: move `org.ai` to optional `peerDependencies` — `org.ai@0.0.1` was published with `workspace:^` deps that npm cannot resolve (`EUNSUPPORTEDPROTOCOL`). Consumers using the lifecycle sub-modules (`request-lifecycle`, `lifecycle-store`, `lifecycle-store-memory`, `lifecycle-channel-adapter`) do not need `org.ai` at runtime; consumers using the legacy API surface should provide `org.ai` themselves.

## 2.2.0

### Minor Changes

- **request-lifecycle** — pure state machine for Human Function request lifecycle:
  transitions (`claim`, `startProgress`, `release`, `resolve`, `timeout`, `escalate`, `cancel`),
  queries (`forAssignee`, `sortByPriorityThenSLA`, `timeToDeadline`, `isBreached`),
  and migration helpers (`LEGACY_KIND_MAP`, `legacyKindToRequestKind`).

- **escalation-engine** — pure SLA evaluation and escalation routing:
  `evaluateEscalation`, `batchEvaluate`, `buildEscalatedItem`, `buildVantageLadder`,
  and canonical Vantage ladder fixture policies (`FIXTURE_IC`, `FIXTURE_TEAM`,
  `FIXTURE_BUSINESS`, `FIXTURE_STUDIO`, `FIXTURE_POLICIES`, `getFixturePolicy`).

- **LifecycleStore** (port + in-memory impl) — lifecycle-native persistence layer:
  `LifecycleStore` interface (`LifecycleStoreFilters`, `LifecycleItemPatch`, `LifecycleResponse`)
  and `LifecycleStoreMemory` in-memory implementation.

- **LifecycleChannelAdapter** (port + stubs) — deliver + inbound-response seam:
  `LifecycleChannelAdapter` interface, `LifecycleAdapterRegistry`, `adapterRegistry`,
  and no-op stub adapters `emailAdapter` and `slackAdapter` (replace with real impls).

- **Deprecated legacy aliases retained for back-compat** — `LegacyRequestKind`,
  `LEGACY_KIND_MAP`, `legacyKindToRequestKind` exported from `request-lifecycle` for
  consumers upgrading from v2.1.4 verbose types.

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
