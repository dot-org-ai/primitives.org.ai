---
'digital-workers': minor
---

**Breaking:** `decide.prioritize()` throws when the AI does not rank every item exactly once. It returned what the AI wrote, also items that nobody had given. Each `choice` is now the item that you passed. Before, an object could come back as text.
