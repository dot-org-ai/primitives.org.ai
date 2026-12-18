# ai-workflows

## 2.6.0

### Minor Changes

- f2f48bf: Define applicable obligations, interchangeable agents and exact books. Run scoped orders from a SQLite journal with independent receipts, role handoffs, frozen terms, reconciliation and autonomy measures. Connect the workflow database provider, reject unsafe integer evidence and keep previous digests out of new journal entries.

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
- Updated dependencies [f2f48bf]
  - digital-objects@1.2.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- @org.ai/types@2.5.0

## 2.4.0

### Patch Changes

- @org.ai/types@2.4.0

## 2.3.0

### Patch Changes

- @org.ai/types@2.3.0

## 2.1.3

### Patch Changes

- Documentation and testing improvements
  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

## 2.1.1

### Patch Changes

- 6beb531: Add TDD RED phase tests for type system unification

  - ai-functions: Add tests for AIFunction<Output, Input> generic order flip
  - ai-workflows: Add tests for EventHandler<TOutput, TInput> order and OnProxy/EveryProxy autocomplete
  - ai-database: Existing package - no changes in this release
  - @org.ai/types: New shared types package with failing tests for RED phase

  These tests document the expected behavior for the GREEN phase implementation where generic type parameters will be reordered to put Output first (matching Promise<T> convention).

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0

## 2.0.2

## 2.0.1
