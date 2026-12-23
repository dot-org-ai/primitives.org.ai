---
'human-in-the-loop': minor
'autonomous-agents': minor
'digital-workers': minor
---

**Breaking:** notifications no longer claim a delivery or an acknowledgement that did not happen.

- `notify()` to a worker of `personAsWorker()` returns `sent: false` when the worker has no `channelAdapter` and no `notifyHandler`, when its only handler throws, and when the adapter is the stub `slackAdapter` or `emailAdapter`, which only log. It returned `sent: true`.
- After a delivery, the lifecycle item has the verb `delivered`, and `claimedBy` and `resolvedBy` name the channel (the `kind` of the adapter, or `notifyHandler`). It had `acknowledged` with the name of the person, who had not reacted. If the message was not delivered, the item stays `pending`. A `notifyHandler` now gets the item while it is `pending`.
- `deliver()` of a channel adapter may return `{ delivered: false, notes }`. The two stubs do. An adapter that returns nothing counts as delivered, as before.
- `notify()` to a worker of `agentAsWorker()` without a `notifyHandler` returns `sent: false`. The message is still logged.
- `Human.notify()` and `notify()` of `human-in-the-loop` return a notification with `sent: false`, because they only make a record.
- The result of `notify()` of `digital-workers` has the new field `notes`, with what the worker's dispatcher says, such as why nothing was sent.
