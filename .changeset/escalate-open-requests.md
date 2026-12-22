---
"human-in-the-loop": minor
---

**Security fix:** escalating a request no longer reopens one that is already decided.

- `HumanManager.escalateRequest()` and both in-memory stores throw when the request is completed, rejected or cancelled. A request that has only timed out can still be escalated. If a store from the host overwrites a decision made at the same moment, the manager restores the decision and throws. This needs `completedAt`, so **set it with every decision in your own `HumanStore`**, and check the status in the same transaction as the write.
- A request with a `timeout` that was rejected or cancelled was marked as timed out, or escalated with `autoEscalate`. It now keeps its status.
- `completeRequest()` and `rejectRequest()` accept `{ respondedBy }` as a third argument, and refuse anyone who is not the current assignee. The in-memory stores record it. **Pass it with every answer.** Without it, the person who was asked before an escalation can still answer.
- `approve()`, `ask()`, `do()`, `decide()` and `review()` look for an answer once more at the timeout, so one given in the last second is no longer reported as a timeout. They return an empty answer, such as `''` or `false`, instead of waiting for another. They stop polling after the timeout.
- When somebody escalates a request while its caller waits, the caller still gets the timeout error at the original time, but the request stays open for the new assignee.
