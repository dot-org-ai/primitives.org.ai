---
'digital-workers': minor
---

`ask()`, `approve()` and `notify()` pass `via` to a worker's own dispatcher, as a new optional field of `WorkerAskInput`, `WorkerApproveInput` and `WorkerNotifyInput`. They used to drop it. The dispatcher still chooses the channel, and `personAsWorker()` of human-in-the-loop always uses its own channel adapter, so there `via` still has no effect.
