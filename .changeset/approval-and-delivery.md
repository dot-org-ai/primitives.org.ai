---
"ai-workflows": patch
"business-as-code": patch
"digital-tools": patch
"services-as-software": patch
---

Route expenses to the smallest inclusive approval limit that covers them.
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
