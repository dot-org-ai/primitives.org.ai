# business-as-code

## 2.6.0

### Minor Changes

- f2f48bf: Define applicable obligations, interchangeable agents and exact books. Run scoped orders from a SQLite journal with independent receipts, role handoffs, frozen terms, reconciliation and autonomy measures. Connect the workflow database provider, reject unsafe integer evidence and keep previous digests out of new journal entries.
- 83ab7a0: Declare a versioned operating model with `defineOperations`, propagate verification results through its prerequisites with `evaluateOperations`, and bind the model to one startup's offers and release with `bindStartupOperations`.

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

- Updated dependencies [55fa1ae]
- Updated dependencies [d4fb951]
  - ai-database@2.6.0
  - ai-functions@2.6.0
  - digital-workers@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - ai-database@2.5.0
  - digital-workers@2.5.0

## 2.4.0

### Minor Changes

- d30c2e8: Make `business-as-code` the source of truth for the outcome-contract economic
  substrate.

  The substrate (Money/Cost/Budget/SpendControl/CostModel value types,
  Account/Card/Ledger/Identity payment types, Pricing, OutcomeContract,
  ProofPredicate, SLAPolicy, RefundContract, AuthorityBoundary, and the
  FinanceProvider/Merchant ports) now lives in `business-as-code` and is exposed
  via the new `business-as-code/finance` subpath export. Finance is foundational
  here because it is the core of the default OKRs (Revenue/Growth/Profit).

  `autonomous-finance` becomes a thin re-export shim (`export * from
'business-as-code/finance'`) so every existing importer — including the 16
  `autonomous-*` catalog packages — keeps compiling unchanged. Its dependency
  flips from `zod` to `business-as-code`, and its stale package description
  (falsely advertising Stripe/Tempo/x402/Privy/Lightspark adapters and finance
  Services) is corrected.

  Core consumers are repointed off the shim onto `business-as-code/finance`:
  `services-as-software` (14 files) and `digital-tools` (2 files) now import the
  substrate directly and add `business-as-code` as a workspace dependency.

  This is part of the fixed-version group, so the minor bump cascades across the
  group (including the repointed `digital-tools` and `services-as-software`).

  LAYERING NOTE (awaiting owner sign-off): placing the substrate in
  `business-as-code` (Layer 5) means `digital-tools` (Layer 4) now imports a
  higher layer. The inversion is intentional — the economic substrate is
  conceptually foundational (Layer 0) — and is acyclic (`business-as-code`'s
  dependency closure contains neither `digital-tools` nor `services-as-software`).
  If the owner prefers, the substrate can instead move to a dedicated Layer 0
  foundation module.

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - ai-database@2.4.0
  - digital-workers@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [b7c7c57]
  - ai-functions@2.3.0
  - ai-database@2.3.0
  - digital-workers@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - ai-database@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - ai-database@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-database@2.0.3
  - ai-functions@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - ai-database@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-database@2.0.1
  - ai-functions@2.0.1
