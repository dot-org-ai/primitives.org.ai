---
'ai-functions': minor
---

Items of a batch that have the same `customId` each get their own result, in order. Before, `withBatchQueue()` returned the last of these results for all of them, and only the first item in the queue was updated.
