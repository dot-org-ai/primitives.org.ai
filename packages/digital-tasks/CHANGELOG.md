# digital-tasks

## 2.6.0

### Minor Changes

- 2e55472: Apply the same eligibility rules to direct task claims and queue discovery.
  Concurrent claims on a task in one in-memory queue now have at most one winner.
  Starting assigned work requires the eligible owner. Repeated starts by that
  owner keep one start event.

  The task Durable Object now checks retry limits and consumes the failed
  attempt in one operation. A successful retry clears stale progress, timestamps,
  output and error while preserving the input. A zero limit disables retries.

  Worker execution now reserves the task in the Durable Object. Callers of
  `executeWithAI` must handle a failed result when a provider is unavailable
  or returns no text. Only a successful result releases dependent work.

  The Worker service and Durable Object must deploy together. Scheduling and
  enqueueing check the current task in the owner. Queue selection respects
  delays and dependencies. In-memory completion and failure each record one
  outcome event. Markdown task sections retain their headings and execution
  mode. Use a space after the low-priority marker for lowercase titles (`v verify`).

  Materialized IDs now address the stored tasks, including prerequisites
  across parallel groups. In-memory results preserve the first terminal outcome.
  The task owner commits outcomes, dependency changes and queue state together.
  Duplicate IDs and stale AI results are rejected. Retry clears the prior assignment.

### Patch Changes

- Updated dependencies [cf1a6e4]
- Updated dependencies [55fa1ae]
- Updated dependencies [f2f48bf]
  - digital-tools@2.6.0
  - digital-objects@1.2.0
  - ai-functions@2.6.0
  - digital-workers@2.6.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - digital-tools@2.5.0
  - digital-workers@2.5.0
  - @org.ai/types@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - digital-tools@2.4.0
  - digital-workers@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
  - ai-functions@2.3.0
  - digital-tools@2.3.0
  - digital-workers@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - digital-workers@2.1.3
  - digital-tools@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - digital-tools@2.1.1
  - digital-workers@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3
  - digital-tools@2.0.3
  - digital-workers@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - digital-tools@2.0.2
  - digital-workers@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.1
  - digital-tools@2.0.1
  - digital-workers@2.0.1
