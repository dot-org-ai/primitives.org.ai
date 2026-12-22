---
"services-as-software": minor
---

Require an independent decision before a service dispute closes.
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
