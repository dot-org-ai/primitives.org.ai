---
"ai-functions": minor
---

`withBatchQueue()` returns the results of the items that your function returns, in that order, and with their type. It ignored them and always returned the result of every item. It still does so if your function returns no items.

The README named this helper `withBatch`, which is another function.
