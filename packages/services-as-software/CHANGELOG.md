# services-as-software

## 2.6.0

### Minor Changes

- ab656ef: Require an explicit model for `aggregate-single-call` evaluator panels. One
  call cannot follow several persona hints, and the panel used `sonnet` without
  saying so. Set the new panel-level `modelHint`, or `model`. In
  `parallel-multi-call` mode, `modelHint` applies to personas without their own.

  Compatibility: `EvaluatorPanel.define` now throws for an aggregate panel with
  neither field, including one that only received a model through `run()`. To
  keep the previous behavior, set `modelHint: 'sonnet'`.

- 0523b77: Require an independent decision before a service dispute closes.
  `handle.dispute()` now waits in `ESCALATED_TO_HUMAN_REVIEW`. It previously
  closed the dispute in the same call. `decideDispute` records the reviewer,
  evidence and remedy, and `completeDisputeRemedy` records proof of a refund. A
  party to the dispute cannot rule on it.

  Hosts must call `configureDisputeAuthority` before any ruling is accepted, and
  `configureDisputeRepo` to keep pending disputes across restarts.

  Compatibility: a dispute no longer emits a `failed` event. Consumers that
  treated that event as closure should wait for the `CLOSED` or `REFUNDED` state.
  An expired review adds the transition from `ESCALATED_TO_HUMAN_REVIEW` to
  `DISPUTED`.

- ab6242d: Find a service under every audience it serves. A listing for several audiences
  now records them all in `audiences`, and `Service.collection({ audience })`
  matches any of them. `Service.load` restores the full list, not only the first.

  Compatibility: `audience` still holds the primary audience, and listings with
  one audience are stored as before. Listings published earlier for several
  audiences recorded only the first, so publish them again to match the rest.
  `MarketplaceRepoSchema` gains an optional `audiences` column.

- 08f2dfe: Recover a service publication interrupted between its two repository writes.
  The runtime unit now carries the listing it was written for, and
  `Service.recoverPublication(serviceRef)` finishes the listing write from any
  process. Retrying a failed `service.publish()` replaces the same pair instead
  of leaving an orphaned unit.

  Compatibility: existing records load unchanged. A unit orphaned by an earlier
  version has no stored listing, so verify and publish that service again. Each
  new runtime unit is larger by one listing.

- 3c74438: Add nouns, products, tools, providers and verifiers to one `$` instead of the whole process: `$.extend(nouns([...]))`, `products([...])`, `tools([...])`, `providers([...])` and `verifiers([...])`. Each adds a read-only set of the same name to the new `$`. The existing `register*` functions and shared registries work as before.

  `createToolExecutor`, `executeTool` and `listMCPTools` accept a set of tools such as `$.tools`, and `service.verify()` accepts `verifiers`. Given a set, they use nothing else.

  Also new: `defineNoun` builds a noun schema without registering it, `builtinProviders` and the category arrays list the built-in providers, and `digital-products` exports `createRegistry`.

### Patch Changes

- cf1a6e4: Route expenses to the smallest inclusive approval limit that covers them.
  An omitted amount or one above every limit goes to the highest authority.

  Reject malformed JSON, including structured +json bodies, with HTTP 400
  after authorization and before payment.
  Keep the original request available to payment brokers that read the body.

  Require boolean `true` for a successful external verification, including
  cached results. Strings and numbers cannot satisfy the proof requirement.

  Use stored workflow deadlines when processing reads, decisions and alarms.
  An early wakeup re-arms the timer. A decision at or after the deadline
  cannot win while the alarm is delayed.

  Workflow runs now isolate step results. Concurrent calls to the same step
  share one execution and action record. Standalone calls execute independently.
  Scheduled workflows dispatch through the current registration.

  Service verification requires the service predicate on every fixture and
  real panel evidence for evaluator predicates. Publication checks the verified
  behavior and lifecycle before writing, and records passing fixture references.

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

- Updated dependencies [8d48d2b]
- Updated dependencies [64af629]
- Updated dependencies [2a8ca34]
- Updated dependencies [cf1a6e4]
- Updated dependencies [d58d6a4]
- Updated dependencies [dac9384]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [cc04d88]
- Updated dependencies [70363e7]
- Updated dependencies [4ad7d69]
- Updated dependencies [0b6cc3d]
- Updated dependencies [f447d4f]
- Updated dependencies [4651296]
- Updated dependencies [43fe789]
- Updated dependencies [3d6c270]
- Updated dependencies [e96dd43]
- Updated dependencies [b786a06]
- Updated dependencies [8038359]
- Updated dependencies [6324841]
- Updated dependencies [b60f4ce]
- Updated dependencies [a55f388]
- Updated dependencies [7eefb5c]
- Updated dependencies [1fc2f11]
- Updated dependencies [09ff18a]
- Updated dependencies [8dc5bf7]
- Updated dependencies [eef4ee5]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [d9ea0f3]
- Updated dependencies [a1f74bb]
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
- Updated dependencies [a22e2fc]
- Updated dependencies [d4fb951]
- Updated dependencies [a327795]
- Updated dependencies [f5a9460]
- Updated dependencies [8a9fd9c]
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
- Updated dependencies [ba4d60e]
- Updated dependencies [e90137e]
- Updated dependencies [b8b2303]
  - digital-tools@2.6.0
  - ai-functions@2.6.0
  - business-as-code@2.6.0
  - digital-workers@2.6.0
  - digital-objects@1.2.0
  - language-models@2.6.0
  - @org.ai/types@2.6.0
  - ai-database@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - ai-database@2.5.0
  - business-as-code@2.5.0
  - digital-tools@2.5.0
  - digital-workers@2.5.0
  - language-models@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
- Updated dependencies [d30c2e8]
  - ai-functions@2.4.0
  - business-as-code@2.4.0
  - ai-database@2.4.0
  - digital-tools@2.4.0
  - digital-workers@2.4.0
  - language-models@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [b7c7c57]
- Updated dependencies [2787830]
  - ai-functions@2.3.0
  - ai-database@2.3.0
  - language-models@2.3.0
  - digital-tools@2.3.0
  - digital-workers@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - ai-database@2.1.3
  - digital-workers@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - ai-database@2.1.1
  - digital-workers@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-database@2.0.3
  - ai-functions@2.0.3
  - digital-workers@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - ai-database@2.0.2
  - digital-workers@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-database@2.0.1
  - ai-functions@2.0.1
  - digital-workers@2.0.1
