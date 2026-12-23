---
'human-in-the-loop': minor
---

`notify()` to a worker of `personAsWorker()` now returns `sent: false` when the worker has no `channelAdapter` and no `notifyHandler`. It returned `sent: true`, though nothing could tell the person.
