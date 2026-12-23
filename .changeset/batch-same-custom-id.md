---
'ai-functions': minor
---

Items of a batch that have the same `customId` each get their own result. The provider now gets an ID for each of them that is unique within the batch, so it may answer in any order. You still see your own `customId`. Before, `withBatchQueue()` returned the last of these results for all of them, and only the first item in the queue was updated.

An item for which the provider returns nothing fails with "The batch returned no result", in the queue and in the results. It stayed `pending` before. The results of a `BatchQueue` come in the order of its items.
