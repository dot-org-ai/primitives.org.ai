---
"digital-workers": patch
---

`approve.any()` now does what its documentation says: any one approver can approve. It returned the first answer, so one quick refusal, or a request still waiting for an answer, overruled everybody else. Without an approval it waits for every approver and returns the first answer. It throws when every request fails, and for an empty list, which never settled.
