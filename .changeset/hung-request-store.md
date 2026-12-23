---
'digital-workers': minor
---

A store call that never returns no longer blocks every later response to that request. This concerns a `HumanRequestStore` without `updatePending()`.

`HumanRequestProcessor` now waits at most 30 seconds for such a store to record a decision, or `storeTimeoutMs`, and then `handleWebhook()` and `cancelRequest()` return `success: false`:

- When the write had not started, nothing is recorded and the person can answer again.
- When it had, it may still arrive, and the error says so. The processor accepts no other decision for that request until the store answers, so that two cannot count. If the decision is then recorded, `onComplete` and the notice follow. If the store never answers, restart the process and check the status of the request.

After a decision is recorded, the processor reads the request again for `onComplete`. That read now has the same limit, also for stores with `updatePending()`. If it fails, hangs or finds nothing, `handleWebhook()` still returns `success: true`, and `onComplete` gets the request as it was read before, with the decision added. Before, `handleWebhook()` threw or never returned, and `onComplete` did not run.

The timeout checker goes on with the other requests. **If your store can take longer than 30 seconds, set `storeTimeoutMs`.**
