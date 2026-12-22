---
"human-in-the-loop": minor
---

**Security fix** for the review worker (`HumanReviewServiceCore`, `HumanReviewStateDO`):

- `updateStatus()` no longer accepts `completed` or `rejected`. It could mark a review completed without a decision, and without a check of the reviewer. Reviews that it already marked completed without a decision cannot be told apart from approved ones by their status, and are not corrected: look for completed reviews without a decision. **Call `approve()` or `reject()` instead**, for tasks and questions too. Any other unknown status is also refused.
- `requestReview()`, `assign()` and `escalate()` refuse an empty reviewer. An empty list let anyone decide. A review that was stored with an empty list can be decided by nobody until it is assigned.
- A cancelled or timed out review can no longer be approved, rejected, assigned, escalated or reopened.
- `requestReview()` ignored `timeout`. It now sets `expiresAt`, and from that time the review reads as `timeout` and cannot be decided.
- `approve()` and `reject()` require a `decidedBy`.
