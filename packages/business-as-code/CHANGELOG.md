# business-as-code

## 2.6.0

### Minor Changes

- 70363e7: Parse controlled English objectives and evaluate key results against supplied observations in `business-as-code/objectives`.
- fabf273: Add short names for the main entity types: `Business`, `Company`, `Org`, `Goals`, `Employee` and `Customer`. `Business` and `Goals` are still functions as well.
- 3d6c270: Add Change, Decision and Setting to `business-as-code`, and AgentSession to `autonomous-agents`.

  `business-as-code/changes` opens a Change against base Versions, then merges or refuses it with an immutable Decision. The existing Decision Noun gains the fields this needs. `business-as-code/settings` resolves a value that a namespace sets, inherits or has locked. `autonomous-agents/session` records one run of an agent.

- 62b7fd8: `digital-workers` now also exports the types `AgentType`, `HumanType`, `RoleType`, `TeamType` and `TaskType`, and `business-as-code` exports `EmployeeType`, `CustomerEntityType` and `GoalEntityType`. They come from `@org.ai/types`, whose README now lists their factories, guards and schemas.
- f9a5c0c: Make the packages that depended on `org.ai` installable with npm again. `org.ai@0.0.1` on npm has `workspace:` ranges and no built files, so `npm install` failed for `ai-primitives`, `autonomous-agents`, `autonomous-startups`, `business-as-code`, `digital-tasks`, `digital-tools`, `digital-workers`, `human-in-the-loop` and `services-as-software`. No published package depends on `org.ai` now, and `human-in-the-loop` no longer lists it as a peer.

  `@org.ai/types` now has the types and functions that these packages used from `org.ai`: `Role`, `Team`, `Goal`, `KPI`, `OKR` and their related types, `createRole`, `createTeam`, `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`, `calculateProgress`, `calculateProgressPercent`, `isOnTrack` and `calculateGap`. If you import them from `org.ai`, import them from `@org.ai/types` instead. The exports of the other packages do not change.

- 4b60871: Add `createDollar` and `$.extend()`, so one `$` carries the money members, the workflow members and typed extensions. `createDollar({ workflow })` binds a workflow and gives handlers the extended `$`. `createDollar({ remote })` uses an injected client such as an `rpc.do` proxy. The default `$` keeps its finance members and gains `extend`. Also available at `business-as-code/dollar`.
- f2f48bf: Define applicable obligations, interchangeable agents and exact books. Run scoped orders from a SQLite journal with independent receipts, role handoffs, frozen terms, reconciliation and autonomy measures. Connect the workflow database provider, reject unsafe integer evidence and keep previous digests out of new journal entries.
- 09f2686: Pin catalog selection and policy-based prices to the accepted terms on a purchase receipt. `selectCatalog` distinguishes a partial read from a withdrawal and preserves local prices. `decidePrice` applies a target margin, floor and rounding in exact minor units and holds when the cost basis is missing or expired. A later price or trial never changes an accepted order, and neither receipts nor refused acceptances disclose costs. Only a release can lower the margin floor of a price on sale.
- f5a9460: Bind a buyer's delegated authority, the quoted terms and delivery evidence to one receipt. `replayPurchases` refuses a changed price, a broader mandate, evidence for another input or provider, and results from an unexpected origin. Limits are cumulative for purchases, sales and resales, and one result never satisfies two requirements. Order IDs survive a lost reply or a change of operator. `offersUsing` traces offers through shared definitions without implying resale rights and refuses circular resale claims. A receipt lists every result with its position and a count. `compareReceipt` also checks it against `records` from an origin or a trusted journal, which is the only way to detect a result the seller hid.
- 65e9d93: Reconcile supplier bills, sponsor credits and authorized draws with `replaySettlement`. A bill is collected once despite retries or a competing invoice, and one order settles under one sale. A collector can collect only from proceeds it holds. The seller cannot be an observer, and no party confirms, cancels or returns its own movement. A supplier cannot cancel or return a payment of its own bill. Credits keep assigned, pending and funded amounts apart, and only an authorized advance permits a draw on gross revenue. `settlementBookEvents` projects confirmed movements into postings for `replayBooks`.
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

- 0b6cc3d: Mark 37 operations that have a newer replacement as `@deprecated`. Each note names the replacement. Nothing is removed and no behavior changes.

  `docs/business-api-inventory.md` lists every export, who calls it, how it is tested and whether it will stay.

- f447d4f: The README imports only names that the package exports. Entity definitions such as `Customer` and `Deal` come from `Entities`. The LTV example now calls `calculateLTVMetric` with named inputs.
- 4651296: Fix five operations that returned wrong results:

  - `aggregateTimeSeries` gives quarterly buckets a real timestamp, the first day of the quarter. It was an `Invalid Date`.
  - `calculateLTVMetric` accepts either `churnRate`, a monthly fraction (`0.05` is 5%), or `customerChurnRate`, the percentage that `calculateChurnMetrics` returns (`5` is 5%). `churnRate` already meant a fraction, so existing results do not change. Passing neither or both now throws a `TypeError`. The returned `churnRate` is always a fraction.
  - `findManager` also searches teams that belong to no department.
  - `findRoleForTask` checks a rule's `requiredLevel`, `requiredSkills` and `requiredPermissions` against the new `level` and `permissions` context fields and the existing `skills` field.
  - `Business` leaves `foundedAt` out when you do not give one. It used today's date.

  `CalculatedMetrics.ltv` now divides by the defined measure `customerChurnRate`. It named `churnRate`, which did not exist.

  Compatibility:

  - Code that reads `Business(...).foundedAt` without setting it now gets `undefined`.
  - Code that passes `skills` to `findRoleForTask` can now get a later rule, or `undefined` when no rule fits. Calls without `skills` are unchanged.
  - An executor that supplied its own `churnRate` for `CalculatedMetrics.ltv` must supply `customerChurnRate`, as a percentage.

- 586409b: Security fix: `evaluateCondition` no longer passes its input to `eval`. Before this release, anyone who could write a workflow condition could run code in the process that evaluated it. Upgrade if your conditions come from users, models or stored data.

  The function now parses a fixed grammar:

  - field paths, such as `customer.plan` or `{{customer.plan}}`. They read own properties only, and `__proto__`, `constructor` and `prototype` are rejected
  - numbers, quoted strings, `true`, `false`, `null` and `undefined`
  - `===`, `!==`, `==`, `!=`, `>`, `>=`, `<` and `<=`
  - `&&`, `||`, `!` and parentheses

  **Check your workflows before you upgrade: some that never fired may start to.** These conditions were always false before, whatever the data, and now evaluate correctly:

  - a condition that starts with a path into an object, such as `customer.plan === "enterprise"`
  - a condition that uses braces, such as `{{customer.plan}} == "enterprise"`

  A condition is also no longer upset by a context key whose name appears in a string or inside a path.

  Compatibility: anything else now throws a `SyntaxError`. Arithmetic, calls and brackets used to run, and a malformed or empty condition used to return `false`. A missing field still makes the condition false. An object is now compared by identity, so it is only equal to itself, and it is never greater or less than another value.

  `fillTemplate` also reads own properties only, so `{{user.constructor}}` is now empty.

- 4b19a21: Fix wrong results in operations that are due to be replaced or retired:

  - `calculateGrossMargin` and `calculateGrossProfit` treat a cost of 0 as known. A product that costs nothing now has a margin of 100, not 0. A missing or `null` cost still returns 0.
  - `parseWaitDuration` reads decimals (`1.5 hours`), amounts in a row (`1h30m`), weeks, and long unit names in any case. It read `1.5 hours` as 5 hours, `1h30m` as 1 hour, `1,500 ms` as 500 and `5 millis` as 5 minutes.
  - `parseWaitDuration` now throws a `RangeError` for an amount with no unit or an unknown one. `2 months` used to be 2 minutes, and `30`, `5M` and `3 business days` used to be 0, which skips the wait. A row that ends in an amount it cannot read, such as `1 hour 30`, also throws, and so does a phrase with another count first: `3 times every 5 minutes` used to be 5 minutes. Text without a number still returns 0.
  - `parseDeliveryTimeToDays` reads decimals, so `1.5 weeks` is 10.5 days.
  - `estimateCompletionDate` adds part of a day. A delivery time of `8 hours` used to add nothing.
  - `formatValue` shows `€` for EUR and `£` for GBP. It showed `$` for both.

- Updated dependencies [43abc75]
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
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [e5cb12d]
- Updated dependencies [7179ffd]
- Updated dependencies [e3d7b90]
- Updated dependencies [43fe789]
- Updated dependencies [8670aa5]
- Updated dependencies [69efbd9]
- Updated dependencies [4939dd5]
- Updated dependencies [7e2f778]
- Updated dependencies [e96dd43]
- Updated dependencies [b786a06]
- Updated dependencies [cf6dd82]
- Updated dependencies [38a1ab5]
- Updated dependencies [efcabe5]
- Updated dependencies [cfd423f]
- Updated dependencies [3067949]
- Updated dependencies [8038359]
- Updated dependencies [6324841]
- Updated dependencies [93c6b60]
- Updated dependencies [f1402ec]
- Updated dependencies [50d96b6]
- Updated dependencies [d86cddb]
- Updated dependencies [9d2843c]
- Updated dependencies [56f27f6]
- Updated dependencies [c468648]
- Updated dependencies [2d9b631]
- Updated dependencies [122909e]
- Updated dependencies [b60f4ce]
- Updated dependencies [a55f388]
- Updated dependencies [7eefb5c]
- Updated dependencies [2371dbb]
- Updated dependencies [9f17f52]
- Updated dependencies [4855345]
- Updated dependencies [4b52821]
- Updated dependencies [396463e]
- Updated dependencies [a22376f]
- Updated dependencies [1fc2f11]
- Updated dependencies [09ff18a]
- Updated dependencies [0a595ce]
- Updated dependencies [8dc5bf7]
- Updated dependencies [93efbfd]
- Updated dependencies [d0d8f38]
- Updated dependencies [69a223f]
- Updated dependencies [e160316]
- Updated dependencies [bd7cdcc]
- Updated dependencies [5c544f4]
- Updated dependencies [fae402b]
- Updated dependencies [9ad0290]
- Updated dependencies [5eb3335]
- Updated dependencies [2d75655]
- Updated dependencies [2f57498]
- Updated dependencies [55fa1ae]
- Updated dependencies [32380d5]
- Updated dependencies [e8becd7]
- Updated dependencies [62b7fd8]
- Updated dependencies [d9ea0f3]
- Updated dependencies [a1f74bb]
- Updated dependencies [79c87bd]
- Updated dependencies [eddba46]
- Updated dependencies [ec1095f]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [4e6c0f0]
- Updated dependencies [169adcb]
- Updated dependencies [c770190]
- Updated dependencies [5d7f8f7]
- Updated dependencies [6865a56]
- Updated dependencies [b99fb1d]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [9c24bfc]
- Updated dependencies [5d8bdd8]
- Updated dependencies [ce597e1]
- Updated dependencies [dd35066]
- Updated dependencies [dd7db83]
- Updated dependencies [7f1bc4b]
- Updated dependencies [0750552]
- Updated dependencies [044f464]
- Updated dependencies [5b72c9a]
- Updated dependencies [c624cae]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [defcde5]
- Updated dependencies [2e63b44]
- Updated dependencies [a22e2fc]
- Updated dependencies [d4fb951]
- Updated dependencies [42f1346]
- Updated dependencies [327938c]
- Updated dependencies [0668de3]
- Updated dependencies [a327795]
- Updated dependencies [a722f48]
- Updated dependencies [4c44614]
- Updated dependencies [c9b3c31]
- Updated dependencies [ef6d27f]
- Updated dependencies [2e1bd2b]
- Updated dependencies [c7961c6]
- Updated dependencies [a1febeb]
- Updated dependencies [8a9fd9c]
- Updated dependencies [34fd181]
- Updated dependencies [629ee70]
- Updated dependencies [6484890]
- Updated dependencies [732e446]
- Updated dependencies [aec31c2]
- Updated dependencies [acfb7a9]
- Updated dependencies [51f0773]
- Updated dependencies [98bfc10]
- Updated dependencies [7cd5b8d]
- Updated dependencies [8631222]
- Updated dependencies [7725d8b]
- Updated dependencies [5aacf5d]
- Updated dependencies [b2f5dc3]
- Updated dependencies [71608e3]
- Updated dependencies [e9bc1f9]
- Updated dependencies [9da2177]
- Updated dependencies [45cd3a0]
- Updated dependencies [07f4749]
- Updated dependencies [0361450]
- Updated dependencies [b05b7a2]
- Updated dependencies [92fd785]
- Updated dependencies [60c88dc]
- Updated dependencies [9b36d2c]
- Updated dependencies [c965add]
- Updated dependencies [1db5b80]
- Updated dependencies [ba4d60e]
- Updated dependencies [343849d]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
- Updated dependencies [e90137e]
- Updated dependencies [9fc474b]
- Updated dependencies [cb5064d]
- Updated dependencies [73d4872]
- Updated dependencies [284c968]
- Updated dependencies [13ca109]
- Updated dependencies [b8b2303]
- Updated dependencies [43bb4fc]
  - ai-workflows@2.6.0
  - digital-workers@2.6.0
  - ai-functions@2.6.0
  - @org.ai/types@2.6.0
  - ai-database@2.6.0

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
