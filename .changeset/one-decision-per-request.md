---
'digital-workers': minor
---

`HumanRequestProcessor` records one decision when several arrive at the same moment. Before, two people could both get `success: true` for opposite answers, `onComplete` ran twice, and the last answer replaced the first. A cancellation, a timeout or a failed delivery could also overwrite a decision.

The later one now returns `success: false` with the status of the request, and `onComplete`, `onTimeout` and the notification run once.

**If several processors share your own `HumanRequestStore`, implement the new optional `updatePending(id, data)`**, for example as `UPDATE ... WHERE id = ? AND status = 'pending'`. It updates a request only while it is pending, in one step, and otherwise returns undefined. Without it, each processor still records one decision, but two processors can both record one. Such a store also gets one more `get()` for each decision. `InMemoryRequestStore` implements it.
