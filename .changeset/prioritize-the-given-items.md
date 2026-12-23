---
'digital-workers': minor
---

**Breaking:** `decide.prioritize()` throws when the AI does not rank every item exactly once. It returned what the AI wrote, also items that nobody had given. Each `choice` is now the item that you passed. Before, an object could come back as text.

It also throws for a rank that is no whole number between 1 and the number of items. Several items can have the same rank. When the AI gives no valid number as `confidence`, `decide()` and `decide.prioritize()` leave it out. It was `NaN`.
