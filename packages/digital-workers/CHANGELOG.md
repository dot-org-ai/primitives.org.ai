# digital-workers

## 2.6.0

### Minor Changes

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

- e96dd43: **Compatibility:** `image()` and `video()` no longer fall back to `https://image.workers.do` and `https://video.workers.do`. If you relied on those defaults, configure the gateway:

  - Images: pass `gatewayUrl`, or set `AI_GATEWAY_URL` or `IMAGE_GATEWAY_URL`. To keep the previous host, set `IMAGE_GATEWAY_URL=https://image.workers.do`.
  - Videos: pass `gatewayUrl`, or set `VIDEO_GATEWAY_URL` or `VIDEO_WORKER_URL`. To keep the previous host, set `VIDEO_GATEWAY_URL=https://video.workers.do`.

  Without configuration, image calls reject and video calls return a `failed` result. Both name the settings to use and send no request. Callers that already set `AI_GATEWAY_URL` or `IMAGE_GATEWAY_URL` for images, or `VIDEO_WORKER_URL` for videos, are unaffected.

- 02b9c1c: Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
- f9a5c0c: Make the packages that depended on `org.ai` installable with npm again. `org.ai@0.0.1` on npm has `workspace:` ranges and no built files, so `npm install` failed for `ai-primitives`, `autonomous-agents`, `autonomous-startups`, `business-as-code`, `digital-tasks`, `digital-tools`, `digital-workers`, `human-in-the-loop` and `services-as-software`. No published package depends on `org.ai` now, and `human-in-the-loop` no longer lists it as a peer.

  `@org.ai/types` now has the types and functions that these packages used from `org.ai`: `Role`, `Team`, `Goal`, `KPI`, `OKR` and their related types, `createRole`, `createTeam`, `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`, `calculateProgress`, `calculateProgressPercent`, `isOnTrack` and `calculateGap`. If you import them from `org.ai`, import them from `@org.ai/types` instead. The exports of the other packages do not change.

- 169adcb: **Security fix:** a response at or after the deadline no longer decides a request.

  - `digital-workers`: `HumanRequestProcessor` checked deadlines only in a background task, and only with an `onTimeout` callback. Every response is now checked. A late one expires the request, calls `onTimeout` and returns `success: false`.
  - `human-in-the-loop`: `completeRequest()` and `rejectRequest()`, and both in-memory stores, throw when the timeout has passed or the request is already completed, rejected, cancelled or timed out. Every escalation starts the timeout again, recorded in the new `escalatedAt`. **Requests that were escalated before this release have no `escalatedAt`**, so their timeout runs from their creation and has usually passed. Escalate them again to reopen them.
  - `human-in-the-loop`: `personAsWorker()` throws when the answer comes at or after the `timeout` of the call. A `timeout` of 0 means no limit. Lifecycle items have a new optional `expiresAt`, after which they cannot be resolved. `slaDeadline` stays a target that does not refuse responses.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- aec31c2: **Breaking: hosts of the digital-workers service must change their configuration.** Until they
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

- b2f5dc3: **Security fix:** a Slack click now counts only when the person who clicked was asked. `HumanRequestProcessor` recorded a decision by anyone who could see the message.

  - Requests have a new `responders` list of Slack user IDs or email addresses. It defaults to the target when that is one Slack user or email address.
  - `submitRequest()` refuses to send an approval to a Slack channel without `responders`, because nobody could decide it. **Add `responders` to existing channel approvals.** Channel approvals that were stored without it can no longer be decided, so send them again.
  - An `approval_response` to a Slack request must name one of them in `respondedBy`. Any other response leaves the request pending and returns the reason.
  - The new `handleSlackWebhook()` verifies Slack's signature and records the click.
  - `responders` also lets named people answer a request that was emailed to a group address. `submitRequest()` refuses an email approval or question to several addresses without it.

  `SlackTransport.handleWebhook()` now reads the payload from the raw body that was signed, and refuses every request when the signing secret is empty or the timestamp is not a number.

- 0361450: **Action required if one process serves several customers.** Pass each customer's transports to
  every call: `notify(target, message, { transports })`. If you do not, nothing fails, but
  messages keep going out through the transport that was registered last, which can be the email
  or Slack account of another customer. Processes with a single tenant need no change.

  `notify`, `ask`, `approve` and their variants accept `transports`, a map of handlers. They then
  use nothing else, and throw if it is `undefined`. To fill one, pass a registry to
  `transport.register(registry)`, `registerSlackTransport(config, registry)` or
  `registerTransport(name, handler, registry)`. `getTransportHandler`, `hasTransport`,
  `listTransports`, `sendViaTransport` and `sendToMultipleTransports` take a registry as their
  last argument. If you leave it out, all of these use the registry shared by the process, as
  before. If you pass `undefined`, they throw.

- 92fd785: **Security fix, and hosts that receive email must change their code:** an email reply decides nothing unless the host says that it verified the sender. Anyone could approve a request by forging the From header.

  `WebhookPayload` and `InboundEmail` have a new `verifiedDomain`. **Set it to the domain in From, only when your mail provider or your own mail server reports that the message passed DMARC.**

  - Do not copy the result from an `Authentication-Results` header that the sender could have written. Such a header counts only if your own server added it, and removes any that arrive under its name.
  - An SPF or DKIM pass for another domain than the one in From proves nothing about the sender. The library therefore compares `verifiedDomain` with the domain in From.

  Until you set it, email replies stop working, and requests stay pending:

  - `HumanRequestProcessor.handleWebhook()` refuses an `email_reply`, for approvals, refusals and questions, and returns the reason.
  - `parseApprovalReply()` and `EmailTransport.parseReply()` return no decision, and `senderVerified: false`. Ask a person again only when `senderVerified` is true, because a forged From address may belong to somebody else.
  - `toApprovalResult()` throws, and `isApproved()` and `isRejected()` return false, also for a reply that an earlier release parsed.

  Pass the domain that DMARC checked, often called `header.from`, if your provider reports it, and the whole From header as `from`. Refuse messages with several From headers yourself, because the library sees only the value that you pass. Give a Unicode domain in the same form as in From.

  A From value that may name more than one person is refused. `eve@example.com, Ann <ann@example.com>` counted as Ann. The same rule applies to the `target` of an email approval or question without `responders`. Names that are not valid without quotes and hold a full domain, as in `Ann @ Acme.com <ann@example.com>`, are refused too, and so are names that combine quotes with a comment, as in `Ann "A" Lee (Legal) <ann@example.com>`. An unquoted `,`, `:`, `@`, `[` or `]` next to an encoded word, as in `=?utf-8?q?M=C3=BCller?=, Ann <ann@example.com>`, is refused as well. Put the whole name in quotes, or encode all of it.

  To let delegates or the members of a group address decide, name each person in `responders`. Slack is unchanged.

- 1db5b80: Let a worker be `code` or `generative` as well as `agent` or `human`. `WorkerType` in `digital-workers` and `digital-tasks` now derives from `FunctionKind` through the new `WorkerKind` in `@org.ai/types`, which also exports `WorkerKinds` and `isWorkerKind`.

  An exhaustive `switch` over `WorkerType` needs two more cases. `Team.aiMembers` now includes generative workers, `Team.codeMembers` is new, and startup validation accepts all four types.

- e90137e: **BREAKING:** `withWorkers` and `registerWorkerActions` are removed. Extend `$` with `workers` instead, which registers the `Worker.*` handlers and adds `notify`, `ask`, `approve` and `decide` in one call.

  Before:

  ```ts
  import { Workflow } from 'ai-workflows'
  import { registerWorkerActions, withWorkers } from 'digital-workers'

  Workflow(($) => {
    registerWorkerActions($)
    const worker$ = withWorkers($)

    $.on.Expense.submitted(async (expense) => {
      await worker$.notify(finance, `New expense: ${expense.amount}`)
    })
  })
  ```

  After, with `business-as-code` installed:

  ```ts
  import { Workflow } from 'ai-workflows'
  import { createDollar } from 'business-as-code'
  import { workers } from 'digital-workers'

  Workflow((workflow) => {
    const $ = createDollar({ workflow }).extend(workers)

    $.on.Expense.submitted<Expense>(async (expense, $) => {
      await $.notify(finance, `New expense: ${expense.amount}`)
    })
  })
  ```

### Patch Changes

- dac9384: `approve.any()` now does what its documentation says: any one approver can approve. It returned the first answer, so one quick refusal, or a request still waiting for an answer, overruled everybody else. Without an approval it waits for every approver and returns the first answer. It throws when every request fails, and for an empty list, which never settled.
- d9ea0f3: Acknowledging a message as `failed` now records it as `failed`. `AgentMessageBus.acknowledge` ignored the status and recorded every message as `acknowledged`. An acknowledgment made inside the message handler is also kept, where delivery used to overwrite it with `delivered`, and a failed message no longer turns into `expired`.

  The `acknowledge()` helper accepts `failed` and an optional error message for the sender.

- b8b2303: Type the step functions that `registerWorkflow` takes as `(...args: never[]) => unknown`. They were `Function`. Ordinary functions still fit, but a value typed as bare `Function` no longer compiles: give it a signature.

  `CascadeContext` from `ai-workflows/worker`, which `ai-workflows` exports as `DurableCascadeContext`, and `OrgRole` in `digital-workers` are now type aliases. You can still extend them, but declaration merging no longer works. Nothing changes at runtime.

- Updated dependencies [64af629]
- Updated dependencies [2a8ca34]
- Updated dependencies [cf1a6e4]
- Updated dependencies [d58d6a4]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [cc04d88]
- Updated dependencies [43fe789]
- Updated dependencies [b786a06]
- Updated dependencies [fae402b]
- Updated dependencies [eef4ee5]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [8c0eec4]
- Updated dependencies [eddba46]
- Updated dependencies [e587d24]
- Updated dependencies [f9a5c0c]
- Updated dependencies [5d8bdd8]
- Updated dependencies [044f464]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [c7961c6]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [acfb7a9]
- Updated dependencies [1db5b80]
- Updated dependencies [73d4872]
- Updated dependencies [13ca109]
- Updated dependencies [b8b2303]
- Updated dependencies [43bb4fc]
  - ai-functions@2.6.0
  - ai-workflows@2.6.0
  - digital-objects@1.2.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - ai-workflows@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - ai-workflows@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
  - ai-functions@2.3.0
  - ai-workflows@2.3.0

## 2.1.3

### Patch Changes

- Documentation and testing improvements

  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

- Updated dependencies
  - ai-functions@2.1.3
  - ai-workflows@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - ai-workflows@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3
  - ai-workflows@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - ai-workflows@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.1
  - ai-workflows@2.0.1
