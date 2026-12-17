---
"digital-tasks": minor
---

Apply the same eligibility rules to direct task claims and queue discovery.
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
