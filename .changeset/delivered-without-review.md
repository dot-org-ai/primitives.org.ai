---
'services-as-software': minor
---

The `delivered` event of `service.invoke()` has `notReviewed: true` when the service has `evaluators`, because nothing asks them yet. Before, nothing showed that the panel had not looked at the result. Services without `evaluators` are the same as before.
