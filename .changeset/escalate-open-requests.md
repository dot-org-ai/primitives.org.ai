---
"human-in-the-loop": minor
---

**Security fix:** escalating a request no longer reopens one that is already decided.

- `HumanManager.escalateRequest()` and both in-memory stores throw when the request is completed, rejected or cancelled. A request that has only timed out can still be escalated.
- Both in-memory stores check and write in one step, so only one of several decisions made at the same moment succeeds.
- A store from the host may let an escalation or a timeout overwrite a decision made at the same moment. The manager then restores the decision, if the store returned the updated record with a new `completedAt`. So **set `completedAt` with every decision in your own `HumanStore`**, and check the status in the same transaction as the write. It restores no decision whose `completedAt` is at or after the deadline, because your store may have timed the request out while somebody saved a draft. So your store must also refuse a decision after the deadline. Only the store can prevent every such race. When the manager can tell that a request was closed but not how, it marks it as cancelled.
- A request with a `timeout` that was rejected or cancelled while its caller waited was marked as timed out, or escalated with `autoEscalate`. It now keeps its status.
- `completeRequest()` and `rejectRequest()` accept `{ respondedBy }` as a third argument, and refuse anyone who is not the current assignee. The in-memory stores record it. **Pass it with every answer.** Without it, the person who was asked before an escalation can still answer.
- `approve()`, `ask()`, `do()`, `decide()` and `review()` look for an answer again after the timeout, and once more after they mark or escalate the request. An answer that was accepted before the timeout is returned instead of a timeout error, unless the store takes longer than a second to show it. A store that does not answer delays the error by at most that second for each read, and one second for the write that marks or escalates the request.
- They return an empty answer, such as `''` or `false`, instead of waiting for another, and stop polling after the timeout.
- When somebody escalates a request while its caller waits, the caller still gets the timeout error at the original time, unless the new assignee has answered by then. The request stays open for the new assignee.
