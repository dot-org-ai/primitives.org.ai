---
'digital-workers': minor
---

The `logger` of `HumanRequestProcessor` also hears when your own `onComplete` or `onTimeout` callback throws or rejects, with the error and the `requestId`. These errors used to disappear. Nothing else changes: the decision or the expiry still counts, and the callback does not run again.
