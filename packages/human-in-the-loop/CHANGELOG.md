# human-in-the-loop

## 2.6.0

### Minor Changes

- 2c52a30: **Security fix:** an approval after the deadline of `approve.withDeadline()` no longer counts.

  A deadline in the past was passed on as a timeout of 0, which a person from `personAsWorker()` takes as no limit, so any later approval counted. Now:

  - When the deadline has passed, `approve.withDeadline()` asks nobody and throws an error with the name `TimeoutError`. Before, it sent the request, so **catch this error**.
  - That includes a deadline that passes while a role is resolved. The worker gets the time that is left just before it is asked.
  - An approval at or after the deadline throws the same error, also from a worker that ignores its timeout. If the worker or the channel itself fails, and that is noticed only after the deadline, the `TimeoutError` has that error as its `cause`. An error before the deadline stays as it is.
  - `approve.withDeadline()` ends at the deadline, also when the worker, the role or the channel never answers. What comes later is ignored.
  - An invalid date throws a `RangeError` that says so.

  A request whose timeout passes while the store saves it is no longer sent, by `personAsWorker()` and by `submitRequest()`.

- 4af7814: **Security fix** for the review worker (`HumanReviewServiceCore`, `HumanReviewStateDO`):

  - **Breaking:** `updateStatus()` no longer accepts `completed` or `rejected`. It could mark a review completed without a decision, and without a check of the reviewer. **Call `approve()` or `reject()` instead**, for tasks and questions too. Any other unknown status is also refused.
  - `requestReview()`, `assign()` and `escalate()` refuse an empty reviewer. An empty list let anyone decide.
  - A cancelled or timed out review can no longer be approved, rejected, assigned, escalated or reopened.
  - `requestReview()` ignored `timeout`. It now sets `expiresAt`, and from that time the review reads as `timeout` and cannot be decided.
  - `approve()` and `reject()` require a `decidedBy`.

- 32380d5: **Breaking: errors about size have new texts.** Code that looks for `SQLITE_TOOBIG` in them has to look
  for the texts below.

  **An error now names what has become too large to store.** A Durable Object stores at most 8 MB in one
  entry, or 128 KiB if its class has no SQLite storage. Beyond that a change failed with `string or
blob too big: SQLITE_TOOBIG`, without a hint of what was too large. As before, nothing is stored, and
  the object goes on with its other work.

  - Tasks, reviews, agents, workflows, their history and delayed events, and state machines say
    `The stored entry "task:abc" would be too large, so nothing was changed`. A task queue, which is one
    entry, says `"queue"`.
  - A `DurableOwner` throws `version_too_large`. Deleting a record stores all its links in one version,
    so a record with very many links cannot be deleted at once. Remove some of the links first.

  `digital-objects/scope` exports `putEntries()`, which writes entries within a transaction and throws
  this error, and `isTooLarge()` and `tooLarge()` for storage of your own.

- 1eb9149: **Security fix:** escalating a request no longer reopens one that is already decided.

  - `HumanManager.escalateRequest()` and both in-memory stores throw when the request is completed, rejected or cancelled. A request that has only timed out can still be escalated.
  - Both in-memory stores check and write in one step, so only one of several decisions made at the same moment succeeds.
  - A store from the host may let an escalation or a timeout overwrite a decision made at the same moment. The manager then restores the decision, if the store returned the updated record with a new `completedAt`. So **set `completedAt` with every decision in your own `HumanStore`**, and check the status in the same transaction as the write. It restores no decision whose `completedAt` is at or after the deadline, because your store may have timed the request out while somebody saved a draft. So your store must also refuse a decision after the deadline. Only the store can prevent every such race. When the manager can tell that a request was closed but not how, it marks it as cancelled.
  - A request with a `timeout` that was rejected or cancelled while its caller waited was marked as timed out, or escalated with `autoEscalate`. It now keeps its status.
  - `completeRequest()` and `rejectRequest()` accept `{ respondedBy }` as a third argument, and refuse anyone who is not the current assignee. The in-memory stores record it. **Pass it with every answer.** Without it, the person who was asked before an escalation can still answer.
  - `approve()`, `ask()`, `do()`, `decide()` and `review()` look for an answer again after the timeout, and once more after they mark or escalate the request. An answer that was accepted before the timeout is returned instead of a timeout error, unless the store takes longer than a second to show it. A store that does not answer delays the error by at most that second for each read, and one second for the write that marks or escalates the request.
  - They return an empty answer, such as `''` or `false`, instead of waiting for another, and stop polling after the timeout.
  - When somebody escalates a request while its caller waits, the caller still gets the timeout error at the original time, unless the new assignee has answered by then. The request stays open for the new assignee.

- 772a537: **Breaking:** `FallbackChain.executeWithFallback()` needs a function `ask`, and throws without it. It asked nobody: it reported the first handler that could handle the context as if that person had answered.

  `ask(handler, { requestId, context })` asks the person and returns the answer, which is now in `response`. When it throws, or takes longer than the `timeout` of the handler, the next one is asked. `canHandle` is called when it is the turn of a handler. If it throws, that handler is skipped and the error goes to `console.error`. `escalationPath` has only those who were asked. The option `simulateTimeout` is gone, and `addHandler()` throws for a negative `timeout` or `NaN`, as `executeWithFallback()` does for `maxEscalations`.

- 02b9c1c: Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
- f9a5c0c: Make the packages that depended on `org.ai` installable with npm again. `org.ai@0.0.1` on npm has `workspace:` ranges and no built files, so `npm install` failed for `ai-primitives`, `autonomous-agents`, `autonomous-startups`, `business-as-code`, `digital-tasks`, `digital-tools`, `digital-workers`, `human-in-the-loop` and `services-as-software`. No published package depends on `org.ai` now, and `human-in-the-loop` no longer lists it as a peer.

  `@org.ai/types` now has the types and functions that these packages used from `org.ai`: `Role`, `Team`, `Goal`, `KPI`, `OKR` and their related types, `createRole`, `createTeam`, `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`, `calculateProgress`, `calculateProgressPercent`, `isOnTrack` and `calculateGap`. If you import them from `org.ai`, import them from `@org.ai/types` instead. The exports of the other packages do not change.

- 169adcb: **Security fix:** a response at or after the deadline no longer decides a request.

  - `digital-workers`: `HumanRequestProcessor` checked deadlines only in a background task, and only with an `onTimeout` callback. Every response is now checked. A late one expires the request, calls `onTimeout` and returns `success: false`.
  - `human-in-the-loop`: `completeRequest()` and `rejectRequest()`, and both in-memory stores, throw when the timeout has passed or the request is already completed, rejected, cancelled or timed out. Every escalation starts the timeout again, recorded in the new `escalatedAt`. **Requests that were escalated before this release have no `escalatedAt`**, so their timeout runs from their creation and has usually passed. Escalate them again to reopen them.
  - `human-in-the-loop`: `personAsWorker()` throws when the answer comes at or after the `timeout` of the call. A `timeout` of 0 means no limit. Lifecycle items have a new optional `expiresAt`, after which they cannot be resolved. `slaDeadline` stays a target that does not refuse responses.

- b99fb1d: A time limit of `Infinity` now means no limit, and a very long one works. Before, a limit of 2^31 milliseconds (almost 25 days) or more ran out after about 1 ms, because `setTimeout()` cannot hold it.

  - **`Infinity`**: no limit. A request gets no expiry date, and a background check does not run.
  - **Longer than 2^31 - 1 ms**: a timer is cut to that, almost 25 days. A deadline that is stored as a date, such as `expiresAt`, is kept in full.
  - **`NaN` and negative numbers**: refused with a `RangeError` that names the option. `submitRequest()` and `AgentMessageBus.send()` return the error instead, as they do for other bad input. Before, some of these were ignored and others ran out at once, so **check code that passes a negative timeout to mean none**, and use `0` or `Infinity`.

  **`0` means no limit in every timeout option.** That was already so for most. It is new for `storeTimeoutMs`, `heartbeatTimeout` and `requestFromAgent()`, where 0 ran out at once. `submitRequest()` now refuses a `timeout` of 0: it sent a request that nobody could answer, and a host that computes the time left until a deadline gets 0 when it has passed. The README of digital-workers has a table.

  In digital-workers this concerns `storeTimeoutMs`, `checkIntervalMs`, `heartbeatTimeout`, the `timeout` of `submitRequest()`, `approve()`, `ask()`, `do()`, `requestFromAgent()` and handoffs, and the `ttl` of a message. `do()` also no longer leaves a timer running after it finishes.

  In human-in-the-loop it concerns `timeout`, `defaultTimeout`, `slaMs`, the delays of `withRetry()` and of webhook retries, `batchWindowMs`, `checkExpirationInterval`, `resetTimeoutMs`, and the deadlines of `SLATracker`. A `checkExpirationInterval` of 0 or less still turns the checks off.

- 45a74ad: `evaluateEscalation()` and `batchEvaluate()` never escalate a notification (`kind: 'notify'`), because nobody has to answer it. One that could not be delivered stays `pending`, and was escalated like a request without an answer.
- 93fdb8e: `Human({ onRequest })` calls your function once with each request that `approve()`, `ask()`, `do()`, `decide()` or `review()` stores, so that you can tell the assignee. The function gets a copy, in which only functions and instances of classes are shared with the stored request. If it throws or rejects, the request stays open. The error goes to `console.error`, and is the `cause` of the error if the request times out.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- d9c541b: A notification to a person no longer overwrites what the person says while its delivery is recorded, and `notify()` does not throw then. `LifecycleStore` has the new optional method `claim(id, claimedBy)`, which must check and write in one step. `LifecycleStoreMemory` has it. **If you have your own store, add it:** without it, a short gap remains.
- 2e63b44: **Breaking:** notifications no longer claim a delivery or an acknowledgement that did not happen.

  - `notify()` to a worker of `personAsWorker()` returns `sent: false` when the worker has no `channelAdapter` and no `notifyHandler`, when its only handler throws, and when the adapter is the stub `slackAdapter` or `emailAdapter`, which only log. It returned `sent: true`.
  - After a delivery, the lifecycle item has the verb `delivered`, and `claimedBy` and `resolvedBy` name the channel (the `kind` of the adapter, or `notifyHandler`). It had `acknowledged` with the name of the person, who had not reacted. If the message was not delivered, the item stays `pending`. A `notifyHandler` now gets the item while it is `pending`.
  - `deliver()` of a channel adapter may return `{ delivered: false, notes }`. The two stubs do. An adapter that returns nothing counts as delivered, as before.
  - `notify()` to a worker of `agentAsWorker()` without a `notifyHandler` returns `sent: false`. The message is still logged.
  - `Human.notify()` and `notify()` of `human-in-the-loop` return a notification with `sent: false`, because they only make a record.
  - The result of `notify()` of `digital-workers` has the new field `notes`, with what the worker's dispatcher says, such as why nothing was sent.

- f5e5fd6: `release()` records who released a request, in the new field `releasedBy` of `LifecycleItem`. It used to ignore its `releasedBy` input. It does not check that this is the person who had claimed the request.
- 2d24a4f: A connection to the task or review worker works again after its Durable Object was reset, for
  example by a deployment. The call that fails is not repeated, because it may have had an effect.
  Before, every later call on that connection failed too.

  `new TaskServiceCore(env, grant)` and `new HumanReviewServiceCore(env, grant)` now throw
  `missing_owner` at once if `TASK_STATE` or `HUMAN_REVIEW_STATE` is not bound.

- 8ab2f05: The documentation says that `approve()`, `ask()`, `do()`, `decide()` and `review()` only store a request and wait. They tell the assignee only through the new option `onRequest`.
- c89ea1e: `TaskStateDO` and `HumanReviewStateDO` read their storage again on the next call if the first read
  fails. Before, every call failed until the object was restarted.

  The README of `digital-tasks` now says to stop the old version before you upgrade a deployment that
  has tasks. A task that it stores during a gradual deployment can stay hidden.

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

- 3eb66c4: The examples use Slack user IDs, because a name such as `@alice` does not work. They also show how to reach a person of `registerHuman()` through digital-workers, with `personAsWorker()`, and what a workflow gets back when a request is only sent.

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

  HTML entities in a reply are decoded once: the names of the Latin-1 characters, common
  punctuation, `&hearts;`, `&check;`, `&larr;` and `&rarr;`, and all numbers. `Per&ograve; domani` below "APPROVED" stops the approval, as
  `Però domani` does. A reply that still holds an entity decides nothing, neither an approval nor
  a refusal: a name that is not known here, such as `&omicron;`, one that was encoded twice, as in
  `&amp;ograve;`, or one without its semicolon. Links are not checked for this.

  CSS escapes in an inline style are decoded before the check for hidden text, because
  `d\69splay:none` hides text as `display:none` does. A font name with escapes, as mail clients write
  for Chinese fonts, does not hide text. A style with both a comment and a quote mark, bracket or
  backslash counts as hidden.

  In an HTML reply, a line that starts with ">" outside a quote element is kept in `notes` and
  checked for conditions: `APPROVED<br>&gt; but not yet` no longer approves. In plain text, a line
  that starts with ">" is still read as a quote and left out.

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
  Requests sent by `approve()` and `ask()` carry the ID that they report, on email and Slack.

  `EvaluatorPanel` approved any prose answer that did not start with "reject" or
  "no". It now follows the rule above and otherwise rejects, so a reviewer who answers in
  prose must give the reason on the next line: "approve", then "Clear and complete." Decision
  analytics no longer count "disapproved" or "not approved" as approvals.

  New export: `readApprovalDecision(text)` in `digital-workers`.

- e28f57f: Document `defineRole`, `defineTeam` and `defineGoals` in place of the removed `Role`, `Team` and `Goals` functions.
- Updated dependencies [ae7d428]
- Updated dependencies [e69814a]
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [cf1a6e4]
- Updated dependencies [42870dc]
- Updated dependencies [d58d6a4]
- Updated dependencies [fd9eb49]
- Updated dependencies [2c52a30]
- Updated dependencies [dac9384]
- Updated dependencies [bb6686a]
- Updated dependencies [65d47e5]
- Updated dependencies [10dcdd3]
- Updated dependencies [b70ec33]
- Updated dependencies [7c2fc14]
- Updated dependencies [613b239]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [cc04d88]
- Updated dependencies [e5cb12d]
- Updated dependencies [70363e7]
- Updated dependencies [7179ffd]
- Updated dependencies [e3d7b90]
- Updated dependencies [0b6cc3d]
- Updated dependencies [f447d4f]
- Updated dependencies [fabf273]
- Updated dependencies [4651296]
- Updated dependencies [43fe789]
- Updated dependencies [3d6c270]
- Updated dependencies [4939dd5]
- Updated dependencies [2e55472]
- Updated dependencies [7e2f778]
- Updated dependencies [97d8ad8]
- Updated dependencies [e96dd43]
- Updated dependencies [b786a06]
- Updated dependencies [cf6dd82]
- Updated dependencies [5c544f4]
- Updated dependencies [eef4ee5]
- Updated dependencies [9ad0290]
- Updated dependencies [5eb3335]
- Updated dependencies [2d75655]
- Updated dependencies [2f57498]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [e73d76a]
- Updated dependencies [32380d5]
- Updated dependencies [62b6d20]
- Updated dependencies [e8becd7]
- Updated dependencies [62b7fd8]
- Updated dependencies [d9ea0f3]
- Updated dependencies [863b625]
- Updated dependencies [8c0eec4]
- Updated dependencies [79c87bd]
- Updated dependencies [ec1095f]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [4e6c0f0]
- Updated dependencies [169adcb]
- Updated dependencies [c770190]
- Updated dependencies [5d7f8f7]
- Updated dependencies [6865a56]
- Updated dependencies [b99fb1d]
- Updated dependencies [4b09f9e]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [9c24bfc]
- Updated dependencies [ce597e1]
- Updated dependencies [dd35066]
- Updated dependencies [dd7db83]
- Updated dependencies [2ff0609]
- Updated dependencies [7f1bc4b]
- Updated dependencies [0750552]
- Updated dependencies [57e1923]
- Updated dependencies [5625e7f]
- Updated dependencies [51a7103]
- Updated dependencies [044f464]
- Updated dependencies [5b72c9a]
- Updated dependencies [4b60871]
- Updated dependencies [4002b59]
- Updated dependencies [c624cae]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [defcde5]
- Updated dependencies [2e63b44]
- Updated dependencies [09f2686]
- Updated dependencies [42f1346]
- Updated dependencies [327938c]
- Updated dependencies [0668de3]
- Updated dependencies [f5a9460]
- Updated dependencies [a722f48]
- Updated dependencies [4c44614]
- Updated dependencies [c9b3c31]
- Updated dependencies [2d24a4f]
- Updated dependencies [c8f9fc1]
- Updated dependencies [ef6d27f]
- Updated dependencies [2e1bd2b]
- Updated dependencies [a1febeb]
- Updated dependencies [59fcb3b]
- Updated dependencies [34fd181]
- Updated dependencies [629ee70]
- Updated dependencies [c89ea1e]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
- Updated dependencies [586409b]
- Updated dependencies [aec31c2]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [ccb9d2f]
- Updated dependencies [a752638]
- Updated dependencies [65e9d93]
- Updated dependencies [98bfc10]
- Updated dependencies [7cd5b8d]
- Updated dependencies [8631222]
- Updated dependencies [7725d8b]
- Updated dependencies [5aacf5d]
- Updated dependencies [b2f5dc3]
- Updated dependencies [71608e3]
- Updated dependencies [4b19a21]
- Updated dependencies [6484890]
- Updated dependencies [044ec6a]
- Updated dependencies [9da2177]
- Updated dependencies [45cd3a0]
- Updated dependencies [07f4749]
- Updated dependencies [0361450]
- Updated dependencies [48ac640]
- Updated dependencies [b05b7a2]
- Updated dependencies [92fd785]
- Updated dependencies [83ab7a0]
- Updated dependencies [73342ed]
- Updated dependencies [6b84503]
- Updated dependencies [ba3156f]
- Updated dependencies [60c88dc]
- Updated dependencies [9b36d2c]
- Updated dependencies [c965add]
- Updated dependencies [1db5b80]
- Updated dependencies [343849d]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
- Updated dependencies [e90137e]
- Updated dependencies [9fc474b]
- Updated dependencies [b8b2303]
  - digital-objects@1.2.0
  - digital-workers@2.6.0
  - ai-functions@2.6.0
  - business-as-code@2.6.0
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
